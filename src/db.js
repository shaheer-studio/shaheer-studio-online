/**
 * src/db.js — database layer for Shaheer Studio Online.
 *
 * CommonJS (the app's package.json sets "type": "commonjs"; server.js
 * loads this file with require('./src/db')).
 *
 * Two backends, one API:
 *  - Local dev (no DATABASE_URL): SQLite via the built-in `node:sqlite`
 *    module (needs Node 22.5+; Node 24 is installed here). The file comes
 *    from `DB_FILE` or defaults to `./data/studio.db` (folder created on
 *    first init). No extra dependency is needed for this mode.
 *  - Production (DATABASE_URL set): Postgres via the `pg` package, which
 *    is required lazily — only in Postgres mode — so SQLite dev works
 *    even when `pg` is not installed.
 *
 * Backend is picked by the presence of DATABASE_URL at init() time, so
 * DATABASE_URL must be set before init() runs. All timestamps are stored
 * as ISO strings (TEXT). All queries are parameterised — values are never
 * interpolated into SQL strings (only whitelisted column names are ever
 * composed into a statement, in updateCustomer/setCreation).
 *
 * Rows: every row is returned with BOTH its snake_case database columns
 * (customer_id, price_usd, created_at, ...) AND camelCase aliases
 * (customerId, priceUsd, createdAt, ...) so both call styles work.
 *
 * Server notes (for server.js):
 *  - Always `await init()` once at startup before any other call.
 *  - `createCustomer` leaves `email_verified` at 0 unless `emailVerified`
 *    is passed; the login flow marks it verified after the email-code step.
 *  - `getSessionByTokenHash` does NOT check expiry — the caller must
 *    compare `expiresAt`/`expires_at` with now and delete expired sessions.
 *  - `setOrderStatus(id, 'fulfilled')` only flips the status and stamps
 *    `fulfilled_at`; it does NOT credit the wallet — the caller credits
 *    the wallet with `addWalletTx` (separate step, so a failed credit
 *    cannot silently leave an order marked fulfilled).
 *  - `createSession` / `addWalletTx` accept either the documented object
 *    form or the positional form server.js uses; `createCreation` accepts
 *    `kind` as an alias for `type`, and `setCreation` also stores a chat
 *    `resultText` (column `result_text`) when the patch carries one.
 *  - Aliases at the bottom (deleteSessionByTokenHash, getOrdersByCustomer,
 *    getAllOrders, getCreationsByCustomer, updateCreation,
 *    getWalletTransactions, getAdminOverview) exist because server.js
 *    calls those names; they delegate to the canonical functions.
 */

const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

// `pg` is required lazily inside init() (Postgres mode only).
let sqliteDb = null; // DatabaseSync instance (SQLite mode)
let pgPool = null; // pg Pool instance (Postgres mode)
let ready = false;

/** True when Postgres mode is selected (DATABASE_URL is set). */
function isPostgres() {
  return Boolean(process.env.DATABASE_URL);
}

/** Current time as an ISO string, the timestamp format used everywhere. */
function nowIso() {
  return new Date().toISOString();
}

/**
 * Convert `?` placeholders to Postgres `$1, $2, ...` style.
 * Our SQL never contains a literal `?` inside a string, so a plain
 * replace is safe. SQLite keeps the `?` form unchanged.
 */
function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

function ensureReady() {
  if (!ready) {
    throw new Error('Database not initialised: call await init() first.');
  }
}

/** Run a statement, discarding any returned rows (INSERT / UPDATE / DELETE). */
async function run(sql, params = []) {
  ensureReady();
  if (isPostgres()) {
    await pgPool.query(toPg(sql), params);
    return;
  }
  sqliteDb.prepare(sql).run(...params);
}

/** Run a statement and return how many rows it changed (for guarded updates). */
async function runCount(sql, params = []) {
  ensureReady();
  if (isPostgres()) {
    const res = await pgPool.query(toPg(sql), params);
    return Number(res.rowCount ?? 0);
  }
  return Number(sqliteDb.prepare(sql).run(...params).changes ?? 0);
}

/** Fetch a single row, or null when nothing matches. */
async function get(sql, params = []) {
  ensureReady();
  if (isPostgres()) {
    const res = await pgPool.query(toPg(sql), params);
    return res.rows[0] ?? null;
  }
  return sqliteDb.prepare(sql).get(...params) ?? null;
}

/** Fetch all matching rows (empty array when none match). */
async function all(sql, params = []) {
  ensureReady();
  if (isPostgres()) {
    const res = await pgPool.query(toPg(sql), params);
    return res.rows;
  }
  return sqliteDb.prepare(sql).all(...params);
}

/** Run a statement with no parameters (used for DDL in init()). */
async function exec(sql) {
  if (isPostgres()) {
    await pgPool.query(sql);
    return;
  }
  sqliteDb.exec(sql);
}

// ---------------------------------------------------------------------------
// Row shaping: snake_case columns + camelCase aliases on every returned row.
// ---------------------------------------------------------------------------
const CAMEL_MAP = {
  customer_id: 'customerId',
  token_hash: 'tokenHash',
  created_at: 'createdAt',
  expires_at: 'expiresAt',
  code_hash: 'codeHash',
  google_id: 'googleId',
  email_verified: 'emailVerified',
  price_usd: 'priceUsd',
  fulfilled_at: 'fulfilledAt',
  order_id: 'orderId',
  creation_id: 'creationId',
  cost_credits: 'costCredits',
  result_url: 'resultUrl',
  result_text: 'resultText',
  gateway_job_id: 'gatewayJobId',
  job_token: 'jobToken',
  customer_email: 'customerEmail',
  customer_name: 'customerName',
  welcome_bonus_given: 'welcomeBonusGiven',
  referral_code: 'referralCode',
  referrer_id: 'referrerId',
  referred_id: 'referredId',
  bonus_credits: 'bonusCredits',
  max_uses: 'maxUses',
  uses_count: 'usesCount',
  promo_code_id: 'promoCodeId',
};

/** Copy a raw DB row and add camelCase aliases for its snake_case keys. */
function withCamel(row) {
  if (!row) return row;
  const out = { ...row };
  for (const [snake, camel] of Object.entries(CAMEL_MAP)) {
    if (row[snake] !== undefined && out[camel] === undefined) {
      out[camel] = row[snake];
    }
  }
  return out;
}

function withCamelAll(rows) {
  return rows.map(withCamel);
}

// ---------------------------------------------------------------------------
// Schema (identical DDL for both backends: TEXT / INTEGER / REAL exist in
// SQLite and Postgres, and CREATE TABLE IF NOT EXISTS works in both).
// One extra column beyond the base spec: creations.result_text — server.js
// sends a chat `resultText` in its updateCreation patch, so it is stored
// instead of silently dropped. Everything else matches the spec exactly.
// ---------------------------------------------------------------------------
const DDL = `
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  google_id TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0,
  welcome_bonus_given INTEGER NOT NULL DEFAULT 0,
  referral_code TEXT UNIQUE,
  phone TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  customer_id TEXT,
  token_hash TEXT UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS login_challenges (
  id TEXT PRIMARY KEY,
  email TEXT,
  code_hash TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customer_id TEXT,
  credits INTEGER,
  price_usd REAL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  fulfilled_at TEXT
);

CREATE TABLE IF NOT EXISTS wallet_transactions (
  id TEXT PRIMARY KEY,
  customer_id TEXT,
  amount INTEGER,
  reason TEXT,
  order_id TEXT,
  creation_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS creations (
  id TEXT PRIMARY KEY,
  customer_id TEXT,
  type TEXT,
  prompt TEXT,
  model TEXT,
  status TEXT,
  cost_credits INTEGER,
  result_url TEXT,
  result_text TEXT,
  gateway_job_id TEXT,
  job_token TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wallet_customer ON wallet_transactions (customer_id);
CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders (customer_id);
CREATE INDEX IF NOT EXISTS idx_creations_customer ON creations (customer_id);
CREATE INDEX IF NOT EXISTS idx_challenges_email ON login_challenges (email);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  referrer_id TEXT NOT NULL,
  referred_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS promo_codes (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  bonus_credits INTEGER NOT NULL,
  expires_at TEXT,
  max_uses INTEGER,
  uses_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS promo_redemptions (
  id TEXT PRIMARY KEY,
  promo_code_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(promo_code_id, customer_id)
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  customer_id TEXT UNIQUE NOT NULL,
  rating INTEGER NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  kind TEXT,
  message TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_customer ON notifications (customer_id);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals (referrer_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_referral_code ON customers (referral_code);
`;

/**
 * Open the database (SQLite file or Postgres pool) and create every table
 * if it does not exist yet. Safe to call more than once. Creates empty
 * tables only — never any demo or seed data.
 */
async function init() {
  if (ready) return;

  if (isPostgres()) {
    // Lazy require: SQLite mode never needs the `pg` package installed.
    const { Pool } = require('pg');
    const connectionString = process.env.DATABASE_URL;
    // TLS for hosted Postgres: Render and Neon both need it (Neon's
    // connection strings carry sslmode=require and a *.neon.tech host).
    // Honour an explicit PGSSL flag too. Anything else connects without ssl.
    const pgssl = process.env.PGSSL;
    const useSsl =
      connectionString.includes('render.com') ||
      connectionString.includes('neon.tech') ||
      connectionString.includes('sslmode=require') ||
      (pgssl !== undefined && pgssl !== '' && pgssl !== '0' && pgssl !== 'false');
    if (!pgPool) {
      pgPool = new Pool({
        connectionString,
        ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
      });
    }
  } else {
    if (!sqliteDb) {
      const dbFile = process.env.DB_FILE || './data/studio.db';
      const dbPath = path.resolve(dbFile);
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
      sqliteDb = new DatabaseSync(dbPath);
    }
  }

  await exec(DDL);
  // Migration: creations.gateway_job_id / job_token (async video jobs).
  // Safe on both backends and on databases created before these columns
  // existed. Postgres: ADD COLUMN IF NOT EXISTS. SQLite: check
  // pragma table_info first, then ADD COLUMN.
  if (isPostgres()) {
    await exec(`ALTER TABLE creations ADD COLUMN IF NOT EXISTS gateway_job_id TEXT`);
    await exec(`ALTER TABLE creations ADD COLUMN IF NOT EXISTS job_token TEXT`);
    await exec(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS welcome_bonus_given INTEGER NOT NULL DEFAULT 0`);
    // No UNIQUE on ADD COLUMN: uniqueness comes from the index below.
    await exec(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS referral_code TEXT`);
    await exec(`ALTER TABLE customers ADD COLUMN IF NOT EXISTS phone TEXT`);
    await exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_referral_code ON customers (referral_code)`);
  } else {
    const cols = sqliteDb.prepare(`PRAGMA table_info(creations)`).all();
    const names = new Set(cols.map((c) => c.name));
    if (!names.has('gateway_job_id')) {
      sqliteDb.exec(`ALTER TABLE creations ADD COLUMN gateway_job_id TEXT`);
    }
    if (!names.has('job_token')) {
      sqliteDb.exec(`ALTER TABLE creations ADD COLUMN job_token TEXT`);
    }
    const custCols = sqliteDb.prepare(`PRAGMA table_info(customers)`).all();
    const custNames = new Set(custCols.map((c) => c.name));
    if (!custNames.has('welcome_bonus_given')) {
      sqliteDb.exec(`ALTER TABLE customers ADD COLUMN welcome_bonus_given INTEGER NOT NULL DEFAULT 0`);
    }
    if (!custNames.has('referral_code')) {
      // SQLite forbids UNIQUE on ADD COLUMN; the unique index below enforces it.
      sqliteDb.exec(`ALTER TABLE customers ADD COLUMN referral_code TEXT`);
    }
    if (!custNames.has('phone')) {
      sqliteDb.exec(`ALTER TABLE customers ADD COLUMN phone TEXT`);
    }
    sqliteDb.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_referral_code ON customers (referral_code)`);
  }
  ready = true;
}

/**
 * Close the database (ends the pg pool / closes the SQLite file).
 * Optional helper for graceful shutdown; not required for normal use.
 */
async function close() {
  if (pgPool) {
    const pool = pgPool;
    pgPool = null;
    await pool.end();
  }
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
  ready = false;
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

/**
 * Create a customer. `email_verified` starts at 0 unless `emailVerified`
 * (or `email_verified`) is passed — the login flow passes 1 after the
 * email-code step. Throws on a duplicate email (email is UNIQUE); check
 * getCustomerByEmail first when doing find-or-create. Every customer gets
 * a unique referral code ('SS-' + 6 uppercase letters/digits); on a
 * collision a fresh code is generated and the insert retried.
 */
const REFERRAL_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function randomReferralCode() {
  const { randomBytes } = require('node:crypto');
  const bytes = randomBytes(6);
  let code = 'SS-';
  for (let i = 0; i < 6; i++) code += REFERRAL_CHARS[bytes[i] % REFERRAL_CHARS.length];
  return code;
}

async function createCustomer({ email, name, googleId, google_id, emailVerified, email_verified }) {
  // Normalise: one customer per email regardless of case/whitespace.
  // server.js already lowercases, this just makes the UNIQUE constraint
  // airtight even for direct callers.
  const cleanEmail = String(email).trim().toLowerCase();
  const verified =
    emailVerified !== undefined ? emailVerified : email_verified !== undefined ? email_verified : 0;
  for (let attempt = 0; attempt < 10; attempt++) {
    const id = randomUUID();
    const referralCode = randomReferralCode();
    try {
      await run(
        `INSERT INTO customers (id, email, name, google_id, email_verified, referral_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, cleanEmail, name ?? null, googleId ?? google_id ?? null, verified ? 1 : 0, referralCode, nowIso()],
      );
      return getCustomerById(id);
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      // Referral-code collision: retry with a fresh code. Any other
      // error (e.g. duplicate email) is real — rethrow it.
      const isReferralCollision =
        /referral_code/i.test(msg) && (/UNIQUE/i.test(msg) || err.code === '23505');
      if (isReferralCollision && attempt < 9) continue;
      throw err;
    }
  }
  throw new Error('Could not generate a unique referral code.');
}

/** Find a customer by their referral code (case-insensitive), or null. */
async function getCustomerByReferralCode(code) {
  if (!code) return null;
  const clean = String(code).trim().toUpperCase();
  return withCamel(await get(`SELECT * FROM customers WHERE UPPER(referral_code) = ?`, [clean]));
}

/**
 * Return a customer's referral code, generating + storing one first when
 * an older customer row has none (backfill on read).
 */
async function ensureReferralCode(customerId) {
  const customer = await getCustomerById(customerId);
  if (!customer) return null;
  const existing = customer.referralCode || customer.referral_code;
  if (existing) return existing;
  for (let attempt = 0; attempt < 10; attempt++) {
    const code = randomReferralCode();
    try {
      await run(`UPDATE customers SET referral_code = ? WHERE id = ? AND referral_code IS NULL`, [code, customerId]);
      const fresh = await getCustomerById(customerId);
      if (fresh && (fresh.referralCode || fresh.referral_code)) {
        return fresh.referralCode || fresh.referral_code;
      }
      return code;
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      if (/referral_code/i.test(msg) && (/UNIQUE/i.test(msg) || err.code === '23505')) continue;
      throw err;
    }
  }
  return null;
}

/** Find a customer by email (case-insensitive), or null. */
async function getCustomerByEmail(email) {
  return withCamel(await get(`SELECT * FROM customers WHERE LOWER(email) = LOWER(?)`, [email]));
}

/** Find a customer by id, or null. */
async function getCustomerById(id) {
  return withCamel(await get(`SELECT * FROM customers WHERE id = ?`, [id]));
}

// Columns updateCustomer may touch. Both snake_case and camelCase keys
// are accepted; anything else is ignored (never interpolated into SQL).
const CUSTOMER_COLUMNS = {
  name: 'name',
  google_id: 'google_id',
  googleId: 'google_id',
  email_verified: 'email_verified',
  emailVerified: 'email_verified',
  welcome_bonus_given: 'welcome_bonus_given',
  welcomeBonusGiven: 'welcome_bonus_given',
  referral_code: 'referral_code',
  referralCode: 'referral_code',
  phone: 'phone',
};

/**
 * Update a customer. `fields` is a subset of
 * { name, google_id, email_verified, welcome_bonus_given, referral_code, phone }
 * (camelCase aliases accepted).
 * Returns the updated row (or null when the id does not exist).
 */
async function updateCustomer(id, fields = {}) {
  const sets = [];
  const params = [];
  for (const [key, value] of Object.entries(fields)) {
    const col = CUSTOMER_COLUMNS[key];
    if (!col || value === undefined) continue;
    sets.push(`${col} = ?`);
    params.push(value);
  }
  if (sets.length === 0) return getCustomerById(id);
  params.push(id);
  await run(`UPDATE customers SET ${sets.join(', ')} WHERE id = ?`, params);
  return getCustomerById(id);
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

/**
 * Create a login session. Accepts either the object form
 * createSession({ customerId, tokenHash, expiresAt }) or the positional
 * form createSession(customerId, tokenHash, expiresAt). Returns the row.
 */
async function createSession(customerIdOrObj, tokenHash, expiresAt) {
  const args =
    customerIdOrObj && typeof customerIdOrObj === 'object'
      ? customerIdOrObj
      : { customerId: customerIdOrObj, tokenHash, expiresAt };
  const id = randomUUID();
  await run(
    `INSERT INTO sessions (id, customer_id, token_hash, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
    [id, args.customerId ?? args.customer_id, args.tokenHash ?? args.token_hash, nowIso(), args.expiresAt ?? args.expires_at],
  );
  return withCamel(await get(`SELECT * FROM sessions WHERE id = ?`, [id]));
}

/**
 * Find a session by its (hashed) token, with the owner's email/name
 * joined in as `customer_email`/`customer_name` (camelCase aliases
 * included) and the owner as a nested `customer` object when found.
 * Returns null when there is no such session. Does NOT check
 * `expires_at` — the caller must reject expired sessions itself.
 */
async function getSessionByTokenHash(tokenHash) {
  const row = await get(
    `SELECT s.id, s.customer_id, s.token_hash, s.created_at, s.expires_at,
            c.email AS customer_email, c.name AS customer_name
     FROM sessions s
     LEFT JOIN customers c ON c.id = s.customer_id
     WHERE s.token_hash = ?`,
    [tokenHash],
  );
  if (!row) return null;
  const out = withCamel(row);
  out.customer =
    row.customer_email != null
      ? { id: row.customer_id, email: row.customer_email, name: row.customer_name }
      : null;
  return out;
}

/** Delete a session by its (hashed) token (logout). No-op when absent. */
async function deleteSession(tokenHash) {
  await run(`DELETE FROM sessions WHERE token_hash = ?`, [tokenHash]);
}

// ---------------------------------------------------------------------------
// Login challenges (email verification codes)
// ---------------------------------------------------------------------------

/**
 * Create an email-code challenge. Only the code hash is stored, never
 * the code itself. Returns { id, email, expires_at } (plus camelCase
 * `expiresAt` alias).
 */
async function createChallenge({ email, codeHash, expiresAt }) {
  const id = randomUUID();
  const cleanEmail = String(email).trim().toLowerCase();
  await run(
    `INSERT INTO login_challenges (id, email, code_hash, attempts, expires_at, used, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, cleanEmail, codeHash, 0, expiresAt, 0, nowIso()],
  );
  return { id, email: cleanEmail, expires_at: expiresAt, expiresAt };
}

/** Find a challenge by id, or null. */
async function getChallengeById(id) {
  return withCamel(await get(`SELECT * FROM login_challenges WHERE id = ?`, [id]));
}

/** Mark a challenge as used (single-use codes). */
async function markChallengeUsed(id) {
  await run(`UPDATE login_challenges SET used = 1 WHERE id = ?`, [id]);
}

/**
 * Bump a challenge's failed-attempt counter. Returns the new count
 * (0 when the challenge does not exist).
 */
async function incrementChallengeAttempts(id) {
  await run(`UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ?`, [id]);
  const row = await get(`SELECT attempts FROM login_challenges WHERE id = ?`, [id]);
  return row ? Number(row.attempts) : 0;
}

// ---------------------------------------------------------------------------
// Wallet
// ---------------------------------------------------------------------------

/** Current wallet balance = SUM(amount) of all transactions (0 when none). */
async function getWalletBalance(customerId) {
  const row = await get(
    `SELECT COALESCE(SUM(amount), 0) AS balance
     FROM wallet_transactions WHERE customer_id = ?`,
    [customerId],
  );
  return Number(row?.balance ?? 0);
}

/**
 * Append a wallet transaction. Positive `amount` credits, negative debits.
 * `reason` e.g. 'order fulfilled' / 'video generation: <model>' /
 * 'refund: video generation fail'. Accepts either the object form
 * addWalletTx({ customerId, amount, reason, orderId, creationId }) or the
 * positional form addWalletTx(customerId, amount, reason[, orderId, creationId]).
 * Returns the inserted transaction row.
 */
async function addWalletTx(customerIdOrObj, amount, reason, orderId, creationId) {
  const args =
    customerIdOrObj && typeof customerIdOrObj === 'object'
      ? customerIdOrObj
      : { customerId: customerIdOrObj, amount, reason, orderId, creationId };
  const id = randomUUID();
  await run(
    `INSERT INTO wallet_transactions (id, customer_id, amount, reason, order_id, creation_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      args.customerId ?? args.customer_id,
      args.amount,
      args.reason ?? null,
      args.orderId ?? args.order_id ?? null,
      args.creationId ?? args.creation_id ?? null,
      nowIso(),
    ],
  );
  return withCamel(await get(`SELECT * FROM wallet_transactions WHERE id = ?`, [id]));
}

/** All wallet transactions of one customer, newest first. */
async function getWalletTransactions(customerId) {
  return withCamelAll(
    await all(
      `SELECT * FROM wallet_transactions WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`,
      [customerId],
    ),
  );
}

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

/**
 * Create an order in 'pending' status (a `status` may be passed, but
 * 'pending' is the only sensible initial value). Returns the order row.
 */
async function createOrder({ customerId, customer_id, credits, priceUsd, price_usd, status }) {
  const id = randomUUID();
  await run(
    `INSERT INTO orders (id, customer_id, credits, price_usd, status, created_at, fulfilled_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      customerId ?? customer_id,
      credits,
      priceUsd ?? price_usd,
      status || 'pending',
      nowIso(),
      null,
    ],
  );
  return getOrderById(id);
}

/** Find an order by id, or null. */
async function getOrderById(id) {
  return withCamel(await get(`SELECT * FROM orders WHERE id = ?`, [id]));
}

/** All orders of one customer, newest first. */
async function listOrdersByCustomer(customerId) {
  return withCamelAll(
    await all(
      `SELECT * FROM orders WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`,
      [customerId],
    ),
  );
}

/** All orders, newest first, with each customer's email as `customer_email`. */
async function listOrdersAll() {
  return withCamelAll(
    await all(
      `SELECT o.*, c.email AS customer_email
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       ORDER BY o.created_at DESC, o.id DESC`,
    ),
  );
}

/**
 * Set an order's status ('fulfilled' | 'rejected'; anything else throws).
 * Fulfilling also stamps fulfilled_at. This does NOT credit the wallet —
 * the caller does that with addWalletTx. Returns the updated order row.
 */
async function setOrderStatus(id, status) {
  if (status !== 'fulfilled' && status !== 'rejected') {
    throw new Error(`Invalid order status: ${status}`);
  }
  if (status === 'fulfilled') {
    await run(`UPDATE orders SET status = ?, fulfilled_at = ? WHERE id = ?`, [
      status,
      nowIso(),
      id,
    ]);
  } else {
    await run(`UPDATE orders SET status = ? WHERE id = ?`, [status, id]);
  }
  return getOrderById(id);
}

// ---------------------------------------------------------------------------
// Creations (generated videos / images / chats)
// ---------------------------------------------------------------------------

/**
 * Record a generation. `kind` is accepted as an alias for `type`
 * (server.js passes kind: 'video' | 'image' | 'chat'); `costCredits`
 * is optional and defaults to null when not given. Returns the row.
 */
async function createCreation({ customerId, customer_id, type, kind, prompt, model, costCredits, cost_credits, status, gatewayJobId, gateway_job_id, jobToken, job_token }) {
  const id = randomUUID();
  await run(
    `INSERT INTO creations (id, customer_id, type, prompt, model, status, cost_credits, result_url, result_text, gateway_job_id, job_token, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      customerId ?? customer_id,
      type ?? kind ?? null,
      prompt ?? null,
      model ?? null,
      status,
      costCredits ?? cost_credits ?? null,
      null,
      null,
      gatewayJobId ?? gateway_job_id ?? null,
      jobToken ?? job_token ?? null,
      nowIso(),
    ],
  );
  return getCreationById(id);
}

/** Find a creation by id, or null. */
async function getCreationById(id) {
  return withCamel(await get(`SELECT * FROM creations WHERE id = ?`, [id]));
}

/** All creations of one customer, newest first. */
async function listCreationsByCustomer(customerId) {
  return withCamelAll(
    await all(
      `SELECT * FROM creations WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`,
      [customerId],
    ),
  );
}

/** All creations still 'processing' (async video jobs awaiting a poll). */
async function listProcessingCreations() {
  return withCamelAll(
    await all(
      `SELECT * FROM creations WHERE status = 'processing'
       ORDER BY created_at ASC, id ASC`,
    ),
  );
}

// Columns setCreation may touch (whitelist — never raw caller input).
const CREATION_COLUMNS = {
  status: 'status',
  resultUrl: 'result_url',
  result_url: 'result_url',
  resultText: 'result_text',
  result_text: 'result_text',
  gatewayJobId: 'gateway_job_id',
  gateway_job_id: 'gateway_job_id',
  jobToken: 'job_token',
  job_token: 'job_token',
};

/**
 * Update a creation's status and/or result URL/text. `fields` is a subset
 * of { status, resultUrl, resultText } (snake_case aliases accepted).
 * Unknown fields are ignored. Returns the updated row (or null when the
 * id does not exist).
 */
async function setCreation(id, fields = {}) {
  const sets = [];
  const params = [];
  for (const [key, value] of Object.entries(fields)) {
    const col = CREATION_COLUMNS[key];
    if (!col || value === undefined) continue;
    sets.push(`${col} = ?`);
    params.push(value);
  }
  if (sets.length === 0) return getCreationById(id);
  params.push(id);
  await run(`UPDATE creations SET ${sets.join(', ')} WHERE id = ?`, params);
  return getCreationById(id);
}

// ---------------------------------------------------------------------------
// Referrals
// ---------------------------------------------------------------------------

/** Record that `referredId` signed up via `referrerId`'s code. */
async function createReferral(referrerId, referredId) {
  const id = randomUUID();
  await run(
    `INSERT INTO referrals (id, referrer_id, referred_id, created_at) VALUES (?, ?, ?, ?)`,
    [id, referrerId, referredId, nowIso()],
  );
  return withCamel(await get(`SELECT * FROM referrals WHERE id = ?`, [id]));
}

/** The referral row for a referred customer, or null (never credited twice). */
async function getReferralByReferredId(referredId) {
  return withCamel(await get(`SELECT * FROM referrals WHERE referred_id = ?`, [referredId]));
}

/** How many customers signed up with this customer's code. */
async function countReferralsByReferrer(referrerId) {
  const row = await get(`SELECT COUNT(*) AS n FROM referrals WHERE referrer_id = ?`, [referrerId]);
  return Number(row?.n ?? 0);
}

/** Total referral-bonus credits earned by a customer (from wallet txs). */
async function getReferralBonusEarned(customerId) {
  const row = await get(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM wallet_transactions
     WHERE customer_id = ? AND reason = 'referral bonus'`,
    [customerId],
  );
  return Number(row?.total ?? 0);
}

// ---------------------------------------------------------------------------
// Promo codes
// ---------------------------------------------------------------------------

/** Create a promo code (code stored upper-case). Throws on a duplicate code. */
async function createPromoCode({ code, bonusCredits, bonus_credits, expiresAt, expires_at, maxUses, max_uses }) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) throw new Error('Promo code zaroori hai.');
  const bonus = Number(bonusCredits ?? bonus_credits);
  if (!Number.isInteger(bonus) || bonus <= 0) throw new Error('Bonus credits ek positive number hona chahiye.');
  const id = randomUUID();
  await run(
    `INSERT INTO promo_codes (id, code, bonus_credits, expires_at, max_uses, uses_count, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, cleanCode, bonus, expiresAt ?? expires_at ?? null, maxUses ?? max_uses ?? null, 0, nowIso()],
  );
  return withCamel(await get(`SELECT * FROM promo_codes WHERE id = ?`, [id]));
}

/** Find a promo by code (case-insensitive), or null. */
async function getPromoByCode(code) {
  if (!code) return null;
  return withCamel(await get(`SELECT * FROM promo_codes WHERE UPPER(code) = ?`, [String(code).trim().toUpperCase()]));
}

/** All promo codes, newest first. */
async function listPromos() {
  return withCamelAll(await all(`SELECT * FROM promo_codes ORDER BY created_at DESC, id DESC`));
}

/** Delete a promo code. Returns true when a row was deleted. */
async function deletePromo(id) {
  const changed = await runCount(`DELETE FROM promo_codes WHERE id = ?`, [id]);
  return changed > 0;
}

function isUniqueViolation(err) {
  if (!err) return false;
  if (err.code === '23505') return true;
  return /UNIQUE constraint failed/i.test(String(err.message || ''));
}

/**
 * Redeem a promo code for a customer. Checks: code exists, not expired,
 * uses_count < max_uses (or max_uses null), and this customer has not
 * redeemed it before. On success increments uses_count and inserts the
 * redemption. The UNIQUE(promo_code_id, customer_id) constraint plus the
 * guarded increment (which only succeeds while uses remain) mean a
 * double-redeem — even a concurrent one — cannot slip through: a
 * duplicate insert fails, and a failed increment rolls the redemption
 * back. Returns { ok: true, promo } or { ok: false, error }.
 * NOTE: this records the redemption only — the caller credits the wallet
 * with addWalletTx (reason 'promo code: <CODE>').
 */
async function redeemPromo(code, customerId) {
  const promo = await getPromoByCode(code);
  if (!promo) return { ok: false, error: 'Ye promo code nahi mila.' };
  if (promo.expiresAt && new Date(promo.expiresAt) <= new Date()) {
    return { ok: false, error: 'Is promo code ki muddat khatam ho gayi hai.' };
  }
  const maxUses = promo.maxUses ?? promo.max_uses;
  const usesCount = Number(promo.usesCount ?? promo.uses_count ?? 0);
  if (maxUses != null && usesCount >= Number(maxUses)) {
    return { ok: false, error: 'Is promo code ki limit poori ho gayi hai.' };
  }
  const existing = await get(
    `SELECT id FROM promo_redemptions WHERE promo_code_id = ? AND customer_id = ?`,
    [promo.id, customerId],
  );
  if (existing) return { ok: false, error: 'Aap ye promo code pehle hi use kar chuke hain.' };
  const redemptionId = randomUUID();
  try {
    await run(
      `INSERT INTO promo_redemptions (id, promo_code_id, customer_id, created_at) VALUES (?, ?, ?, ?)`,
      [redemptionId, promo.id, customerId, nowIso()],
    );
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { ok: false, error: 'Aap ye promo code pehle hi use kar chuke hain.' };
    }
    throw err;
  }
  const incremented = await runCount(
    `UPDATE promo_codes SET uses_count = uses_count + 1
     WHERE id = ? AND (max_uses IS NULL OR uses_count < max_uses)`,
    [promo.id],
  );
  if (incremented === 0) {
    // Limit was reached concurrently — roll the redemption back.
    try { await run(`DELETE FROM promo_redemptions WHERE id = ?`, [redemptionId]); } catch (_) {}
    return { ok: false, error: 'Is promo code ki limit poori ho gayi hai.' };
  }
  const fresh = await getPromoByCode(code);
  return { ok: true, promo: fresh || promo };
}

// ---------------------------------------------------------------------------
// Reviews (one per customer)
// ---------------------------------------------------------------------------

/** True when the customer has at least one creation row. */
async function hasCreation(customerId) {
  const row = await get(`SELECT id FROM creations WHERE customer_id = ? LIMIT 1`, [customerId]);
  return Boolean(row);
}

/**
 * Create or update a customer's single review. Returns the review row.
 * Rating must be an integer 1..5 and text 1..500 chars (validated here
 * too, so direct callers cannot bypass the route checks).
 */
async function upsertReview(customerId, rating, text) {
  const r = Number(rating);
  if (!Number.isInteger(r) || r < 1 || r > 5) throw new Error('Rating 1 se 5 ke darmiyan honi chahiye.');
  const cleanText = String(text || '').trim();
  if (cleanText.length < 1 || cleanText.length > 500) throw new Error('Review 1 se 500 characters ki honi chahiye.');
  const existing = await get(`SELECT * FROM reviews WHERE customer_id = ?`, [customerId]);
  if (existing) {
    await run(`UPDATE reviews SET rating = ?, text = ?, created_at = ? WHERE customer_id = ?`, [r, cleanText, nowIso(), customerId]);
    return withCamel(await get(`SELECT * FROM reviews WHERE customer_id = ?`, [customerId]));
  }
  const id = randomUUID();
  await run(
    `INSERT INTO reviews (id, customer_id, rating, text, created_at) VALUES (?, ?, ?, ?, ?)`,
    [id, customerId, r, cleanText, nowIso()],
  );
  return withCamel(await get(`SELECT * FROM reviews WHERE id = ?`, [id]));
}

/** All reviews, newest first, with the reviewer's stored name. */
async function listReviews() {
  const rows = await all(
    `SELECT r.id, r.customer_id, r.rating, r.text, r.created_at,
            c.name AS customer_name
     FROM reviews r
     LEFT JOIN customers c ON c.id = r.customer_id
     ORDER BY r.created_at DESC, r.id DESC`,
  );
  return rows.map((row) => {
    const out = withCamel(row);
    out.name = row.customer_name || null;
    return out;
  });
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

/** Insert a notification row for a customer. */
async function createNotification(customerId, kind, message) {
  const id = randomUUID();
  await run(
    `INSERT INTO notifications (id, customer_id, kind, message, read, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, customerId, kind ?? null, String(message), 0, nowIso()],
  );
  return withCamel(await get(`SELECT * FROM notifications WHERE id = ?`, [id]));
}

/** A customer's notifications, newest first. */
async function listNotifications(customerId) {
  return withCamelAll(
    await all(
      `SELECT * FROM notifications WHERE customer_id = ?
       ORDER BY created_at DESC, id DESC`,
      [customerId],
    ),
  );
}

/** Mark one notification read — only when it belongs to this customer. */
async function markNotificationRead(id, customerId) {
  const changed = await runCount(
    `UPDATE notifications SET read = 1 WHERE id = ? AND customer_id = ?`,
    [id, customerId],
  );
  if (changed === 0) return null;
  return withCamel(await get(`SELECT * FROM notifications WHERE id = ?`, [id]));
}

/** How many unread notifications a customer has. */
async function getUnreadCount(customerId) {
  const row = await get(
    `SELECT COUNT(*) AS n FROM notifications WHERE customer_id = ? AND read = 0`,
    [customerId],
  );
  return Number(row?.n ?? 0);
}

// ---------------------------------------------------------------------------
// Admin / reporting
// ---------------------------------------------------------------------------

/**
 * All customers (id, email, name, created_at) with each wallet balance
 * as `balance`, newest first.
 */
async function listCustomersAll() {
  const rows = await all(
    `SELECT c.id, c.email, c.name, c.created_at,
            COALESCE(SUM(w.amount), 0) AS balance
     FROM customers c
     LEFT JOIN wallet_transactions w ON w.customer_id = c.id
     GROUP BY c.id, c.email, c.name, c.created_at
     ORDER BY c.created_at DESC, c.id DESC`,
  );
  // pg returns SUM/COUNT as strings; normalise to numbers on both backends.
  return rows.map((row) => withCamel({ ...row, balance: Number(row.balance ?? 0) }));
}

/**
 * Sales totals across all orders. Revenue and credits sold count only
 * fulfilled orders; pending/rejected orders are not revenue.
 */
async function getSalesTotals() {
  const row = await get(
    `SELECT COUNT(*) AS total_orders,
            COALESCE(SUM(CASE WHEN status = 'fulfilled' THEN 1 ELSE 0 END), 0) AS fulfilled_orders,
            COALESCE(SUM(CASE WHEN status = 'fulfilled' THEN price_usd ELSE 0 END), 0) AS total_revenue_usd,
            COALESCE(SUM(CASE WHEN status = 'fulfilled' THEN credits ELSE 0 END), 0) AS total_credits_sold
     FROM orders`,
  );
  return {
    totalOrders: Number(row?.total_orders ?? 0),
    fulfilledOrders: Number(row?.fulfilled_orders ?? 0),
    totalRevenueUsd: Number(row?.total_revenue_usd ?? 0),
    totalCreditsSold: Number(row?.total_credits_sold ?? 0),
  };
}

/**
 * Admin overview for server.js: customer count plus the sales totals,
 * with the field names the admin endpoint spreads into its response.
 */
async function getAdminOverview() {
  const totals = await getSalesTotals();
  const row = await get(`SELECT COUNT(*) AS n FROM customers`);
  return {
    customers: Number(row?.n ?? 0),
    orders: totals.totalOrders,
    fulfilledOrders: totals.fulfilledOrders,
    revenueUsd: totals.totalRevenueUsd,
    creditsSold: totals.totalCreditsSold,
  };
}

module.exports = {
  // Canonical API (per spec).
  init,
  close,
  isPostgres,
  createCustomer,
  getCustomerByEmail,
  getCustomerById,
  getCustomerByReferralCode,
  ensureReferralCode,
  updateCustomer,
  createReferral,
  getReferralByReferredId,
  countReferralsByReferrer,
  getReferralBonusEarned,
  createPromoCode,
  getPromoByCode,
  listPromos,
  deletePromo,
  redeemPromo,
  hasCreation,
  upsertReview,
  listReviews,
  createNotification,
  listNotifications,
  markNotificationRead,
  getUnreadCount,
  createSession,
  getSessionByTokenHash,
  deleteSession,
  createChallenge,
  getChallengeById,
  markChallengeUsed,
  incrementChallengeAttempts,
  getWalletBalance,
  addWalletTx,
  createOrder,
  getOrderById,
  listOrdersByCustomer,
  listOrdersAll,
  setOrderStatus,
  createCreation,
  getCreationById,
  listCreationsByCustomer,
  listProcessingCreations,
  setCreation,
  listCustomersAll,
  getSalesTotals,
  // Aliases / extras used by server.js (same behaviour, other names).
  deleteSessionByTokenHash: deleteSession,
  getOrdersByCustomer: listOrdersByCustomer,
  getAllOrders: listOrdersAll,
  getCreationsByCustomer: listCreationsByCustomer,
  updateCreation: setCreation,
  getWalletTransactions,
  getAdminOverview,
};
