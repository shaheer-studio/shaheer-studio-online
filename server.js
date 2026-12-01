// server.js — Shaheer Studio Online (customer-facing Studio).
// Customers use welcome-bonus credits and owner-added credits; there is
// no buying flow on this site. White-label "Studio" only: NO API key,
// account name, or provider name is ever sent to the frontend. All
// generation calls happen server-side in src/gateway.js. Keys live only
// in the ASKDODO_API_KEYS env var.
//
// ── GATEWAY CONTRACT — VERIFIED BY LIVE PROBES 2026-12-01 ──────────────────
// Generations/balance base is https://gateway.askdodo.com/v1/ (NOT /api/v1/:
// POST /api/v1/video/generations returns 404; POST /v1/video/generations
// returns 401 for a dummy key, proving the route exists). Catalog is
// GET https://gateway.askdodo.com/api/v1/models?type=video|image|text
// (public; video t2v ~87, image t2i ~90, chat ~98 models). Video submit is
// POST /v1/video/generations (async job, polled every 10s by the background
// poller below); image is a synchronous POST /v1/images/generations; chat
// is POST /v1/chat/completions. Chat has NO price in the catalog, so it is
// charged a flat 1 credit per message (gateway.CHAT_COST_CREDITS). See the
// full contract at the top of src/gateway.js.
// STILL UNVERIFIED (no real key exists here): the exact submit/poll response
// shapes and the balance response shape, and real end-to-end generation.
// First test after deploy must be a cheap 1-credit image, then a short
// video, before any customer order is fulfilled.
//
// ── DB INTERFACE ASSUMED (src/db.js is owned by another agent) ──────────────
// db.init()
// db.createChallenge({email, codeHash, expiresAt}) -> {id, ...}
// db.getChallengeById(id) -> challenge {id, email, codeHash, expiresAt, attempts, used}
// db.markChallengeUsed(id); db.incrementChallengeAttempts(id)
// db.getCustomerByEmail(email); db.createCustomer({email, name, googleId, emailVerified})
// db.getCustomerById(id)
// db.createSession({customerId, tokenHash, expiresAt})
// db.getSessionByTokenHash(tokenHash) -> {customerId, tokenHash, expiresAt, customer?}
// db.deleteSessionByTokenHash(tokenHash)
// db.getWalletBalance(customerId) -> number; db.getWalletTransactions(customerId) -> []
// db.addWalletTx(customerId, amount, reason) -> tx
// db.createOrder({customerId, credits, priceUsd, status}) -> order
// db.getOrdersByCustomer(customerId); db.getAllOrders() (each with customer email)
// db.getOrderById(id); db.setOrderStatus(id, status) -> order
// db.createCreation({customerId, kind, model, prompt, status}) -> creation
// db.updateCreation(id, patch) -> creation; db.getCreationsByCustomer(customerId)
// db.getAdminOverview() -> {customers, orders, fulfilledOrders, revenueUsd, creditsSold}
// db.getCustomerByReferralCode(code); db.ensureReferralCode(customerId)
// db.createReferral(referrerId, referredId); db.getReferralByReferredId(referredId)
// db.countReferralsByReferrer(referrerId); db.getReferralBonusEarned(customerId)
// db.createPromoCode({code, bonusCredits, expiresAt, maxUses}); db.getPromoByCode(code)
// db.listPromos(); db.deletePromo(id); db.redeemPromo(code, customerId) -> {ok, promo|error}
// db.hasCreation(customerId); db.upsertReview(customerId, rating, text); db.listReviews()
// db.createNotification(customerId, kind, message); db.listNotifications(customerId)
// db.markNotificationRead(id, customerId); db.getUnreadCount(customerId)

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Readable } = require('stream');
const express = require('express');
const cookieParser = require('cookie-parser');

const config = require('./src/config');
const db = require('./src/db');
const gateway = require('./src/gateway');
const mail = require('./src/mail');
const sms = require('./src/sms');
const auth = require('./src/auth');

const app = express();
app.set('trust proxy', 1); // the host terminates TLS in front of us

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Request logging: method + path + status only. Never log bodies, cookies,
// headers, codes, tokens, or keys.
app.use((req, res, next) => {
  const started = Date.now();
  res.on('finish', () => {
    console.log(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - started}ms`);
  });
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

const isHttps = config.BASE_URL.startsWith('https://');
const SESSION_COOKIE = 'session';
const SESSION_DAYS = 30;
const ADMIN_COOKIE = 'admin';
const ADMIN_HOURS = 12;

// Plans are EXACT — never change them.
const PLANS = [
  { credits: 1000, price: 3 },
  { credits: 2500, price: 5 },
  { credits: 4000, price: 7 },
];

function planFor(credits) {
  return PLANS.find((p) => p.credits === credits) || null;
}

// Monthly plans are the SAME three bundles as the one-time plans,
// each billed per month. No new prices are invented here.
const MONTHLY_PLANS = PLANS.map((p) => ({ ...p, period: 'monthly' }));

// notify(customerId, kind, message): store a notification row for the
// customer AND email it via mail.sendNotification. SMS is sent only when
// the customer has a phone number on file (and stays dormant until the
// TWILIO_* env vars are set — see src/sms.js). Never throws: a failed
// email/SMS must never break a wallet credit or a refund.
async function notify(customerId, kind, message) {
  if (!customerId || !message) return;
  try {
    try { await db.createNotification(customerId, kind, message); } catch (_) {}
    let customer = null;
    try { customer = await db.getCustomerById(customerId); } catch (_) {}
    if (!customer) return;
    const email = customer.email;
    if (email) {
      try { await mail.sendNotification(email, message); } catch (_) {}
    }
    const phone = customer.phone;
    if (phone) {
      try { await sms.sendSms(phone, message); } catch (_) {}
    }
  } catch (_) {}
}

function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
  };
}

function isValidEmail(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

// ── public: config / pool / catalog ──────────────────────────────────────────

app.get('/api/config', (req, res) => {
  res.json({
    plans: PLANS,
    monthlyPlans: MONTHLY_PLANS,
    paymentEnabled: false,
    whatsappNumber: config.WHATSAPP_NUMBER || null,
    googleEnabled: config.hasGoogle(),
    recaptchaSiteKey: config.RECAPTCHA_SITE_KEY || null,
    recaptchaConfigured: config.hasRecaptcha(),
  });
});

// Health check for the host (EthioDeploy waits for this before marking
// the deploy live). Cheap and stateless — no DB, no gateway call.
app.get('/healthz', (req, res) => {
  res.json({ ok: true });
});

app.get('/api/pool', async (req, res) => {
  try {
    res.json(await gateway.getPoolTotal());
  } catch (_) {
    res.json({ total: null, status: 'error' });
  }
});

app.get('/api/catalog', async (req, res) => {
  try {
    res.json(await gateway.getCatalog());
  } catch (err) {
    res.status(502).json({
      error: 'Catalog abhi available nahi hai, thodi der baad dobara try karein.',
    });
  }
});

// ── auth middleware ──────────────────────────────────────────────────────────

async function requireAuth(req, res, next) {
  try {
    const token = req.cookies && req.cookies[SESSION_COOKIE];
    if (!token) {
      return res.status(401).json({ error: 'Login zaroori hai. Pehle login karein.' });
    }
    const session = await db.getSessionByTokenHash(auth.hashToken(token));
    if (!session || new Date(session.expiresAt) <= new Date()) {
      if (session) {
        try { await db.deleteSessionByTokenHash(auth.hashToken(token)); } catch (_) {}
      }
      return res.status(401).json({ error: 'Session khatam ho gayi hai. Dobara login karein.' });
    }
    let customer = session.customer || null;
    if (!customer && session.customerId) {
      customer = await db.getCustomerById(session.customerId);
    }
    if (!customer) {
      return res.status(401).json({ error: 'Login zaroori hai. Pehle login karein.' });
    }
    req.customer = { id: customer.id, email: customer.email, name: customer.name };
    return next();
  } catch (err) {
    return next(err);
  }
}

// ── auth: email code ─────────────────────────────────────────────────────────

// Rate limit: max 5 code requests per email per hour (in-memory).
const startAttempts = new Map(); // email -> [timestamps]

function startRateLimited(email) {
  const now = Date.now();
  const hourAgo = now - 60 * 60 * 1000;
  const list = (startAttempts.get(email) || []).filter((t) => t > hourAgo);
  if (list.length >= 5) return true;
  list.push(now);
  startAttempts.set(email, list);
  return false;
}

app.post('/api/auth/start', async (req, res, next) => {
  try {
    const email = String((req.body && req.body.email) || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Sahi email address likhein.' });
    }
    if (auth.isTempEmail(email)) {
      return res.status(400).json({
        error: 'Temporary email allowed nahi hai. Apni asal Gmail se login karein.',
      });
    }
    if (startRateLimited(email)) {
      return res.status(429).json({
        error: 'Bohat zyada koshishein ho gayin. Ek ghante baad dobara try karein.',
      });
    }
    const code = auth.randomCode();
    const challenge = await db.createChallenge({
      email,
      codeHash: auth.hashCode(code),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    await mail.sendCode(email, code);
    // NEVER return the code itself.
    return res.json({ challengeId: challenge.id, expiresInSec: 600 });
  } catch (err) {
    return next(err);
  }
});

// ── auth: Google ─────────────────────────────────────────────────────────────

app.get('/api/auth/google/start', (req, res) => {
  if (!config.hasGoogle()) {
    return res.status(503).json({ error: 'Google login abhi configure nahi hai.' });
  }
  const state = auth.newToken();
  res.cookie('oauth_state', state, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: 10 * 60 * 1000,
  });
  return res.json({ url: auth.googleAuthUrl(state) });
});

app.get('/auth/google/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    const savedState = req.cookies && req.cookies.oauth_state;
    res.clearCookie('oauth_state', { path: '/' });
    if (!code || !state || !savedState || state !== savedState) {
      return res.redirect('/#login?error=google_failed');
    }
    if (!config.hasGoogle()) {
      return res.redirect('/#login?error=google_failed');
    }
    const profile = await auth.exchangeGoogleCode(String(code));
    const email = String(profile.email).trim().toLowerCase();
    if (auth.isTempEmail(email)) {
      return res.redirect('/#login?error=temp_email');
    }
    // Google identity is verified; the email code step still follows, so we
    // create + send a fresh challenge and hand the frontend its id.
    const emailCode = auth.randomCode();
    const challenge = await db.createChallenge({
      email,
      codeHash: auth.hashCode(emailCode),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    await mail.sendCode(email, emailCode);
    return res.redirect(`/#login?challengeId=${encodeURIComponent(challenge.id)}&google=1`);
  } catch (err) {
    console.error('Google callback error:', err.message);
    return res.redirect('/#login?error=google_failed');
  }
});

// ── auth: verify code -> session ─────────────────────────────────────────────

app.post('/api/auth/verify', async (req, res, next) => {
  try {
    const { challengeId, code, recaptchaToken, referralCode } = req.body || {};
    if (!challengeId || !code) {
      return res.status(400).json({ error: 'Code aur challenge zaroori hain.' });
    }
    const challenge = await db.getChallengeById(String(challengeId));
    if (!challenge) {
      return res.status(404).json({ error: 'Ye verification request nahi mili. Dobara code mangwayein.' });
    }
    if (challenge.used) {
      return res.status(400).json({ error: 'Ye code pehle hi use ho chuka hai. Naya code mangwayein.' });
    }
    if (new Date(challenge.expiresAt) <= new Date()) {
      return res.status(400).json({ error: 'Code ki muddat khatam ho gayi. Naya code mangwayein.' });
    }
    if ((challenge.attempts || 0) >= 5) {
      return res.status(400).json({ error: 'Bohat zyada ghalat koshishein. Naya code mangwayein.' });
    }
    if (!auth.verifyCode(String(code), challenge.codeHash)) {
      await db.incrementChallengeAttempts(challenge.id);
      return res.status(400).json({ error: 'Ghalat code. Dobara try karein.' });
    }
    const captcha = await auth.verifyRecaptcha(recaptchaToken, req.ip);
    if (captcha.skipped) {
      console.warn('[auth] WARNING: reCAPTCHA not configured — human check skipped for this login.');
    } else if (!captcha.ok) {
      return res.status(400).json({ error: 'Human verification fail ho gayi. Dobara try karein.' });
    }
    await db.markChallengeUsed(challenge.id);

    const email = String(challenge.email).trim().toLowerCase();
    let customer = await db.getCustomerByEmail(email);
    let isNewCustomer = false;
    if (!customer) {
      isNewCustomer = true;
      customer = await db.createCustomer({
        email,
        name: email.split('@')[0],
        googleId: null,
        emailVerified: 1,
      });
    }
    if (isNewCustomer) {
      // Welcome bonus: 10 credits, once only (flagged on the customer row).
      try {
        await db.addWalletTx(customer.id, 10, 'welcome bonus');
        await db.updateCustomer(customer.id, { welcomeBonusGiven: 1 });
        await notify(customer.id, 'welcome_bonus', 'Welcome! Aapko 10 free credits mil gaye hain.');
      } catch (_) {}
      // Referral: a valid code from a DIFFERENT customer earns 10 credits
      // for the referrer AND 10 for the new customer (separate from the
      // welcome bonus). One referral per referred customer, ever.
      const refCode = typeof referralCode === 'string' ? referralCode.trim() : '';
      if (refCode) {
        try {
          const referrer = await db.getCustomerByReferralCode(refCode);
          const alreadyReferred = await db.getReferralByReferredId(customer.id);
          if (referrer && referrer.id !== customer.id && !alreadyReferred) {
            await db.addWalletTx(referrer.id, 10, 'referral bonus');
            await db.addWalletTx(customer.id, 10, 'referral bonus');
            await db.createReferral(referrer.id, customer.id);
            await notify(referrer.id, 'referral_bonus', `Aapke referral se ek naya customer aaya — aapko 10 bonus credits mil gaye hain.`);
            await notify(customer.id, 'referral_bonus', 'Referral bonus: aapko 10 extra credits mil gaye hain.');
          }
        } catch (_) {}
      }
    }
    const token = auth.newToken();
    await db.createSession({
      customerId: customer.id,
      tokenHash: auth.hashToken(token),
      expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    });
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions());
    const walletBalance = await db.getWalletBalance(customer.id);
    return res.json({
      customer: { id: customer.id, email: customer.email, name: customer.name },
      walletBalance,
    });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/auth/logout', async (req, res, next) => {
  try {
    const token = req.cookies && req.cookies[SESSION_COOKIE];
    if (token) {
      try { await db.deleteSessionByTokenHash(auth.hashToken(token)); } catch (_) {}
    }
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/auth/me', requireAuth, async (req, res, next) => {
  try {
    const walletBalance = await db.getWalletBalance(req.customer.id);
    let full = null;
    try { full = await db.getCustomerById(req.customer.id); } catch (_) {}
    const customer = full
      ? { id: full.id, email: full.email, name: full.name, phone: full.phone || null }
      : req.customer;
    return res.json({ customer, walletBalance });
  } catch (err) {
    return next(err);
  }
});

// ── profile (phone number for SMS notifications) ─────────────────────────────

app.post('/api/profile', requireAuth, async (req, res, next) => {
  try {
    const raw = req.body && req.body.phone;
    const phone = raw == null ? '' : String(raw).trim();
    if (phone !== '' && !/^\+?[0-9\s\-()]{7,20}$/.test(phone)) {
      return res.status(400).json({ error: 'Sahi phone number likhein (e.g. +92 300 1234567).' });
    }
    const updated = await db.updateCustomer(req.customer.id, { phone: phone === '' ? null : phone });
    return res.json({
      ok: true,
      customer: updated
        ? { id: updated.id, email: updated.email, name: updated.name, phone: updated.phone || null }
        : req.customer,
    });
  } catch (err) {
    return next(err);
  }
});

// ── orders / wallet ──────────────────────────────────────────────────────────

// NOTE: buying was removed 2026-12-01 — customers now use welcome-bonus
// and owner-added credits, so order creation is gone (410, coming soon).
// Order history below is records only, no buying step.
app.post('/api/orders', (req, res) => {
  return res.status(410).json({
    error: 'coming_soon',
    message: 'Buying / payment abhi available nahi hai — jald aa raha hai.',
  });
});

// Monthly subscriptions are not live yet either (same 410, coming soon).
app.post('/api/subscribe', (req, res) => {
  return res.status(410).json({
    error: 'coming_soon',
    message: 'Monthly subscriptions jald aa rahi hain — payment abhi available nahi hai.',
  });
});

app.get('/api/orders', requireAuth, async (req, res, next) => {
  try {
    const orders = await db.getOrdersByCustomer(req.customer.id);
    return res.json({
      orders: (orders || []).map((o) => ({
        id: o.id,
        credits: o.credits,
        priceUsd: o.priceUsd != null ? o.priceUsd : o.price_usd,
        status: o.status,
        createdAt: o.createdAt || o.created_at,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// ── referral ─────────────────────────────────────────────────────────────────

app.get('/api/referral', requireAuth, async (req, res, next) => {
  try {
    const code = await db.ensureReferralCode(req.customer.id);
    const referredCount = await db.countReferralsByReferrer(req.customer.id);
    const bonusEarned = await db.getReferralBonusEarned(req.customer.id);
    return res.json({ code, referredCount, bonusEarned });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/wallet', requireAuth, async (req, res, next) => {
  try {
    const balance = await db.getWalletBalance(req.customer.id);
    const transactions = await db.getWalletTransactions(req.customer.id);
    return res.json({ balance, transactions: transactions || [] });
  } catch (err) {
    return next(err);
  }
});

// ── studio: charge only on acceptance, auto-refund on failure ────────────────

// Cost of one generation, from the live catalog. Video cost depends on
// the requested seconds AND resolution (the same model costs different
// credits at 480p vs 720p — gateway.costForVideo returns the resolution
// the price was computed for, and the job is submitted at that
// resolution). Image cost is the 1K-tier price (the shop renders images
// at 1K only). Chat is a flat 1 credit per message — the gateway
// publishes no per-model chat price.
async function getModelCost(kind, modelId, opts = {}) {
  const catalog = await gateway.getCatalog();
  const list = (catalog && catalog[kind]) || [];
  const model = list.find((m) => m.id === modelId);
  if (!model) return { found: false };
  let credits = null;
  let resolution = null;
  if (kind === 'video') {
    const vc = gateway.costForVideo(model, opts.seconds, opts.resolution);
    if (vc) { credits = vc.credits; resolution = vc.resolution; }
  } else if (kind === 'image') credits = gateway.costForImage(model, '1K');
  else if (kind === 'chat') credits = gateway.CHAT_COST_CREDITS;
  else if (typeof model.credits === 'number') credits = model.credits;
  return { found: true, credits, resolution };
}

// Shared charge -> generate -> refund-on-failure flow for the SYNCHRONOUS
// kinds (image, chat). `generate` is the gateway call; `resultField` is
// where the result goes on the creation. Video does NOT use this — it is
// async (see the /api/studio/video route + the background poller below).
async function runPaidGeneration(req, res, next, { kind, model, prompt, generate, seconds }) {
  try {
    if (!model || !prompt) {
      return res.status(400).json({ error: 'Model aur prompt dono zaroori hain.' });
    }
    let costInfo;
    try {
      costInfo = await getModelCost(kind, model, { seconds });
    } catch (_) {
      return res.status(502).json({
        error: 'Catalog abhi available nahi hai, is liye cost maloom nahi ho saki. Thodi der baad dobara try karein.',
      });
    }
    if (!costInfo.found) {
      return res.status(400).json({ error: 'Ye model abhi available nahi hai.' });
    }
    if (costInfo.credits === null) {
      return res.status(502).json({
        error: 'Is model ki cost abhi maloom nahi ho saki. Thodi der baad dobara try karein.',
      });
    }
    const cost = costInfo.credits;
    const balance = await db.getWalletBalance(req.customer.id);
    if (balance < cost) {
      return res.status(402).json({
        error: `Credits kam hain. Is ke liye ${cost} credits chahiye, aapke paas ${balance} hain.`,
      });
    }
    const creation = await db.createCreation({
      customerId: req.customer.id,
      kind,
      model,
      prompt,
      status: 'processing',
      costCredits: cost,
    });
    await db.addWalletTx(req.customer.id, -cost, `${kind} generation: ${model}`, null, creation.id);
    try {
      const result = await generate();
      const patch = { status: 'completed' };
      if (result.url) patch.resultUrl = result.url;
      if (result.text) patch.resultText = result.text;
      const updated = await db.updateCreation(creation.id, patch);
      const done = updated || { ...creation, ...patch };
      return res.json({ creation: withDownloadUrl(done), cost, ...(result.text ? { text: result.text } : {}) });
    } catch (genErr) {
      // Auto-refund: never charge on failure.
      try { await db.addWalletTx(req.customer.id, cost, `refund: ${kind} generation fail`, null, creation.id); } catch (_) {}
      try { await db.updateCreation(creation.id, { status: 'failed' }); } catch (_) {}
      try { await notify(req.customer.id, 'refund', `${kind} generation fail ho gayi — ${cost} credits wapas kar diye gaye hain.`); } catch (_) {}
      return res.status(502).json({
        error: genErr.message || 'Generation fail ho gayi.',
        refunded: true,
        note: `${cost} credits wapas kar diye gaye hain.`,
      });
    }
  } catch (err) {
    return next(err);
  }
}

// ── async video jobs: creation helpers + background poller ──────────────────

// Add a `downloadUrl` (our own proxy route) to a creation that has a stored
// result URL. The raw gateway URL is NEVER sent to the client.
function withDownloadUrl(creation) {
  if (!creation) return creation;
  const url = creation.resultUrl || creation.result_url;
  if (!url) return creation;
  return { ...creation, downloadUrl: `/api/creations/${creation.id}/download` };
}

function creationCost(creation) {
  return Number(creation.costCredits ?? creation.cost_credits ?? 0);
}

// Refund one creation's cost and mark it failed. Only ever called after
// re-checking that the creation is still 'processing', so a job is never
// refunded twice.
async function refundCreation(creation) {
  const cost = creationCost(creation);
  if (cost > 0) {
    try {
      await db.addWalletTx(
        creation.customerId || creation.customer_id,
        cost,
        `refund: ${creation.type || creation.kind} generation fail`,
        null,
        creation.id,
      );
      try { await notify(creation.customerId || creation.customer_id, 'refund', `${creation.type || creation.kind} generation fail ho gayi — ${cost} credits wapas kar diye gaye hain.`); } catch (_) {}
    } catch (_) {}
  }
  try { await db.setCreation(creation.id, { status: 'failed' }); } catch (_) {}
}

// Guard against two pollers / requests polling the same job at once.
const refreshingCreations = new Set();

// Poll one 'processing' creation's gateway job and apply the outcome.
// Returns the (possibly updated) creation. Transient poll errors leave the
// creation 'processing' so the next poll retries.
async function refreshCreation(creation) {
  if (!creation || creation.status !== 'processing') return creation;
  const jobId = creation.gatewayJobId || creation.gateway_job_id;
  if (!jobId) return creation;
  if (refreshingCreations.has(creation.id)) return creation;
  refreshingCreations.add(creation.id);
  try {
    const fresh = await db.getCreationById(creation.id);
    if (!fresh || fresh.status !== 'processing') return fresh || creation;
    const poll = await gateway.pollVideoJob(jobId, {
      jobToken: fresh.jobToken || fresh.job_token,
    });
    if (poll.status === 'succeeded') {
      if (poll.resultUrl) {
        return await db.setCreation(fresh.id, { status: 'completed', resultUrl: poll.resultUrl });
      }
      // Succeeded but no result URL (yet) — stay processing; next poll
      // retries instead of wrongly marking it failed.
      return fresh;
    }
    if (poll.status === 'failed' || poll.status === 'canceled' || poll.status === 'expired') {
      await refundCreation(fresh);
      return await db.getCreationById(fresh.id);
    }
    return fresh; // queued / submitted / running — still in progress
  } catch (_) {
    return creation;
  } finally {
    refreshingCreations.delete(creation.id);
  }
}

// Background poller: every 10s, poll every 'processing' creation. The video
// submit route returns immediately after submit, so this is what completes
// (or refunds) video jobs.
const POLL_INTERVAL_MS = 10 * 1000;
let pollerStarted = false;
function startVideoPoller() {
  if (pollerStarted) return;
  pollerStarted = true;
  const timer = setInterval(async () => {
    try {
      const processing = await db.listProcessingCreations();
      for (const c of processing || []) {
        try { await refreshCreation(c); } catch (_) {}
      }
    } catch (_) {}
  }, POLL_INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();
}

// ── studio: video (async) ────────────────────────────────────────────────────

app.post('/api/studio/video', requireAuth, async (req, res, next) => {
  try {
    const { model, prompt, seconds, aspectRatio, resolution } = req.body || {};
    if (!model || !prompt) {
      return res.status(400).json({ error: 'Model aur prompt dono zaroori hain.' });
    }
    const secs = Number(seconds) || 5;
    let costInfo;
    try {
      costInfo = await getModelCost('video', model, { seconds: secs, resolution: resolution || '480p' });
    } catch (_) {
      return res.status(502).json({
        error: 'Catalog abhi available nahi hai, is liye cost maloom nahi ho saki. Thodi der baad dobara try karein.',
      });
    }
    if (!costInfo.found) {
      return res.status(400).json({ error: 'Ye model abhi available nahi hai.' });
    }
    if (costInfo.credits === null) {
      return res.status(502).json({
        error: 'Is model ki cost abhi maloom nahi ho saki. Thodi der baad dobara try karein.',
      });
    }
    const cost = costInfo.credits;
    // Submit at the resolution the price was computed for, so the charge
    // and the render always match.
    const submitResolution = costInfo.resolution || resolution || '480p';
    const balance = await db.getWalletBalance(req.customer.id);
    if (balance < cost) {
      return res.status(402).json({
        error: `Credits kam hain. Is ke liye ${cost} credits chahiye, aapke paas ${balance} hain.`,
      });
    }
    const creation = await db.createCreation({
      customerId: req.customer.id,
      kind: 'video',
      model,
      prompt,
      status: 'processing',
      costCredits: cost,
    });
    await db.addWalletTx(req.customer.id, -cost, `video generation: ${model}`, null, creation.id);
    let job;
    try {
      job = await gateway.submitVideoJob({
        model,
        prompt,
        seconds: secs,
        aspectRatio: aspectRatio || '9:16',
        resolution: submitResolution,
      });
    } catch (submitErr) {
      // Fast failure (400/402/404/503, no keys, timeout): the job was never
      // accepted, so refund immediately and say so honestly.
      try { await db.addWalletTx(req.customer.id, cost, 'refund: video generation fail', null, creation.id); } catch (_) {}
      try { await db.updateCreation(creation.id, { status: 'failed' }); } catch (_) {}
      try { await notify(req.customer.id, 'refund', `Video generation fail ho gayi — ${cost} credits wapas kar diye gaye hain.`); } catch (_) {}
      return res.status(502).json({
        error: submitErr.message || 'Video submit nahi ho saka.',
        refunded: true,
        note: `${cost} credits wapas kar diye gaye hain.`,
        creation: { ...creation, status: 'failed' },
      });
    }
    // Submit accepted — store the gateway job id/token, then return
    // immediately. The background poller finishes the job; the frontend
    // polls GET /api/creations/:id until it is done.
    const updated = await db.setCreation(creation.id, {
      gatewayJobId: job.jobId,
      jobToken: job.jobToken || null,
    });
    return res.json({ creation: updated || creation, cost, resolution: submitResolution });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/studio/image', requireAuth, (req, res, next) => {
  const { model, prompt, size } = req.body || {};
  return runPaidGeneration(req, res, next, {
    kind: 'image',
    model,
    prompt,
    generate: () => gateway.generateImage({
      model,
      prompt,
      size: size || '1024x1024',
      resolution: '1K', // charged at the 1K tier — render must match
    }),
  });
});

app.post('/api/studio/chat', requireAuth, (req, res, next) => {
  const { model, messages } = req.body || {};
  const promptText = Array.isArray(messages)
    ? messages.map((m) => (m && m.content) || '').join(' ')
    : '';
  return runPaidGeneration(req, res, next, {
    kind: 'chat',
    model,
    prompt: promptText || 'chat',
    generate: () => gateway.chatCompletion({ model, messages: messages || [] }),
  });
});

app.get('/api/gallery', requireAuth, async (req, res, next) => {
  try {
    const creations = await db.getCreationsByCustomer(req.customer.id);
    const sorted = (creations || []).slice().sort((a, b) => {
      const da = new Date(a.createdAt || a.created_at || 0).getTime();
      const dbb = new Date(b.createdAt || b.created_at || 0).getTime();
      return dbb - da;
    });
    // Refresh on demand: poll any still-processing job first, then return.
    const refreshed = [];
    for (const c of sorted) {
      if (c.status === 'processing') {
        try { refreshed.push((await refreshCreation(c)) || c); } catch (_) { refreshed.push(c); }
      } else {
        refreshed.push(c);
      }
    }
    return res.json({ creations: refreshed.map(withDownloadUrl) });
  } catch (err) {
    return next(err);
  }
});

// ── single creation + proxied download (own creation only) ───────────────────

app.get('/api/creations/:id', requireAuth, async (req, res, next) => {
  try {
    let creation = await db.getCreationById(req.params.id);
    if (!creation || (creation.customerId || creation.customer_id) !== req.customer.id) {
      return res.status(404).json({ error: 'Creation nahi mili.' });
    }
    // Refresh on demand: poll the job first, then return the fresh state.
    creation = (await refreshCreation(creation)) || creation;
    return res.json({ creation: withDownloadUrl(creation) });
  } catch (err) {
    return next(err);
  }
});

// Download the stored result server-side and stream it to the customer.
// The raw gateway URL is NEVER exposed. The result URL is authenticated
// (Bearer key or job token) and expires after ~3h, so a missing/expired
// result is an honest 404, not a broken link.
app.get('/api/creations/:id/download', requireAuth, async (req, res, next) => {
  try {
    let creation = await db.getCreationById(req.params.id);
    if (!creation || (creation.customerId || creation.customer_id) !== req.customer.id) {
      return res.status(404).json({ error: 'File nahi mili.' });
    }
    creation = (await refreshCreation(creation)) || creation;
    const url = creation.resultUrl || creation.result_url;
    if (!url) {
      return res.status(404).json({
        error: 'File abhi available nahi hai — video/image tayyar hone ke baad download kar sakte hain.',
      });
    }
    const upstream = await gateway.fetchResult(url, creation.jobToken || creation.job_token);
    if (!upstream) {
      return res.status(404).json({
        error: 'Download link ki muddat khatam ho gayi hai. Dobara generate karein.',
      });
    }
    const kind = String(creation.type || creation.kind || 'video').toLowerCase();
    const isImage = kind === 'image';
    const filename = isImage
      ? `studio-image-${creation.id}.png`
      : `studio-video-${creation.id}.mp4`;
    res.setHeader(
      'Content-Type',
      upstream.headers.get('content-type') || (isImage ? 'image/png' : 'video/mp4'),
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    const len = upstream.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);
    Readable.fromWeb(upstream.body).pipe(res);
  } catch (err) {
    return next(err);
  }
});

// ── promo codes ────────────────────────────────────────────────────────────

app.post('/api/promo/redeem', requireAuth, async (req, res, next) => {
  try {
    const code = String((req.body && req.body.code) || '').trim();
    if (!code) {
      return res.status(400).json({ error: 'Promo code likhein.' });
    }
    const result = await db.redeemPromo(code, req.customer.id);
    if (!result.ok) {
      return res.status(400).json({ error: result.error || 'Promo code redeem nahi ho saka.' });
    }
    const promo = result.promo;
    const bonusCredits = Number(promo.bonusCredits ?? promo.bonus_credits ?? 0);
    const promoCode = String(promo.code || code).toUpperCase();
    await db.addWalletTx(req.customer.id, bonusCredits, `promo code: ${promoCode}`);
    try { await notify(req.customer.id, 'promo', `Promo code ${promoCode} redeem ho gaya — aapko ${bonusCredits} bonus credits mil gaye hain.`); } catch (_) {}
    const balance = await db.getWalletBalance(req.customer.id);
    return res.json({ ok: true, bonusCredits, balance });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/admin/promos', requireAdmin, async (req, res, next) => {
  try {
    const promos = await db.listPromos();
    return res.json({ promos: promos || [] });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/admin/promos', requireAdmin, async (req, res, next) => {
  try {
    const code = String((req.body && req.body.code) || '').trim();
    const bonusCredits = Number((req.body && (req.body.bonusCredits ?? req.body.bonus_credits)) || 0);
    const expiresAt = (req.body && (req.body.expiresAt || req.body.expires_at)) || null;
    const maxUses = (req.body && (req.body.maxUses ?? req.body.max_uses)) ?? null;
    if (!code) {
      return res.status(400).json({ error: 'Promo code likhein.' });
    }
    if (!Number.isInteger(bonusCredits) || bonusCredits <= 0) {
      return res.status(400).json({ error: 'Bonus credits ek positive number hona chahiye.' });
    }
    try {
      const promo = await db.createPromoCode({ code, bonusCredits, expiresAt, maxUses });
      return res.json({ promo });
    } catch (err) {
      if (/UNIQUE/i.test(String(err.message || '')) || err.code === '23505') {
        return res.status(400).json({ error: 'Ye promo code pehle se maujood hai.' });
      }
      throw err;
    }
  } catch (err) {
    return next(err);
  }
});

app.delete('/api/admin/promos/:id', requireAdmin, async (req, res, next) => {
  try {
    const deleted = await db.deletePromo(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Promo code nahi mila.' });
    }
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// ── reviews ──────────────────────────────────────────────────────────────────

app.get('/api/reviews', async (req, res, next) => {
  try {
    const reviews = await db.listReviews();
    return res.json({
      reviews: (reviews || []).map((r) => ({
        id: r.id,
        name: r.name || r.customerName || null,
        rating: r.rating,
        text: r.text,
        createdAt: r.createdAt || r.created_at,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/reviews', requireAuth, async (req, res, next) => {
  try {
    const rating = Number((req.body && req.body.rating) || 0);
    const text = String((req.body && req.body.text) || '').trim();
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Rating 1 se 5 ke darmiyan honi chahiye.' });
    }
    if (text.length < 1 || text.length > 500) {
      return res.status(400).json({ error: 'Review 1 se 500 characters ki honi chahiye.' });
    }
    const has = await db.hasCreation(req.customer.id);
    if (!has) {
      return res.status(400).json({ error: 'Review likhne ke liye pehle koi video, image ya chat banayein.' });
    }
    const review = await db.upsertReview(req.customer.id, rating, text);
    return res.json({ review });
  } catch (err) {
    return next(err);
  }
});

// ── notifications ────────────────────────────────────────────────────────────

app.get('/api/notifications', requireAuth, async (req, res, next) => {
  try {
    const notifications = await db.listNotifications(req.customer.id);
    return res.json({ notifications: notifications || [] });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/notifications/unread-count', requireAuth, async (req, res, next) => {
  try {
    const count = await db.getUnreadCount(req.customer.id);
    return res.json({ count });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/notifications/:id/read', requireAuth, async (req, res, next) => {
  try {
    const updated = await db.markNotificationRead(req.params.id, req.customer.id);
    if (!updated) {
      return res.status(404).json({ error: 'Notification nahi mili.' });
    }
    return res.json({ notification: updated });
  } catch (err) {
    return next(err);
  }
});

// ── demo downloads (public) ──────────────────────────────────────────────────

// Only these four demo files may be downloaded here — no other path is
// ever exposed ('..' and slashes are rejected outright).
const DEMO_FILES = {
  'talking-baby.mp4': { file: 'demo/studio-video-1-talking-baby.mp4', downloadName: 'studio-demo-talking-baby.mp4' },
  'military-baby.mp4': { file: 'demo/studio-video-2-military-baby.mp4', downloadName: 'studio-demo-military-baby.mp4' },
  'cars-city.mp4': { file: 'themes/cars-city.mp4', downloadName: 'studio-theme-cars-city.mp4' },
  'montage.mp4': { file: 'themes/montage.mp4', downloadName: 'studio-theme-montage.mp4' },
};

app.get('/api/demo/:file/download', (req, res) => {
  const key = String(req.params.file || '');
  if (!key || key.includes('/') || key.includes('\\') || key.includes('..')) {
    return res.status(404).json({ error: 'File nahi mili.' });
  }
  const entry = DEMO_FILES[key];
  if (!entry) {
    return res.status(404).json({ error: 'File nahi mili.' });
  }
  const fullPath = path.join(__dirname, 'public', entry.file);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'File abhi available nahi hai.' });
  }
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Content-Disposition', `attachment; filename="${entry.downloadName}"`);
  return fs.createReadStream(fullPath).pipe(res);
});

// ── owner / admin ────────────────────────────────────────────────────────────

// In-memory admin tokens: token -> expiry timestamp.
const adminTokens = new Map();

function hashPin(pin) {
  return crypto.createHash('sha256').update(String(pin)).digest();
}

app.post('/api/admin/login', (req, res) => {
  if (!config.OWNER_PIN) {
    return res.status(503).json({
      error: 'Owner PIN configure nahi hai. OWNER_PIN environment variable set karein.',
    });
  }
  const pin = String((req.body && req.body.pin) || '');
  const expected = hashPin(config.OWNER_PIN);
  const given = hashPin(pin);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(401).json({ error: 'Ghalat PIN.' });
  }
  const token = auth.newToken();
  adminTokens.set(token, Date.now() + ADMIN_HOURS * 60 * 60 * 1000);
  res.cookie(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: ADMIN_HOURS * 60 * 60 * 1000,
  });
  return res.json({ ok: true });
});

function requireAdmin(req, res, next) {
  const token = req.cookies && req.cookies[ADMIN_COOKIE];
  const expiry = token && adminTokens.get(token);
  if (!token || !expiry || expiry <= Date.now()) {
    if (token) adminTokens.delete(token);
    return res.status(401).json({ error: 'Owner login zaroori hai.' });
  }
  return next();
}

app.get('/api/admin/overview', requireAdmin, async (req, res, next) => {
  try {
    const overview = await db.getAdminOverview();
    let poolTotal = null;
    try {
      const pool = await gateway.getPoolTotal();
      poolTotal = pool.total;
    } catch (_) {
      poolTotal = null;
    }
    return res.json({ ...overview, poolTotal });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/admin/orders', requireAdmin, async (req, res, next) => {
  try {
    const orders = await db.getAllOrders();
    return res.json({ orders: orders || [] });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/admin/orders/:id/fulfil', requireAdmin, async (req, res, next) => {
  try {
    const order = await db.getOrderById(req.params.id);
    if (!order) {
      return res.status(404).json({ error: 'Order nahi mila.' });
    }
    // Idempotent: already fulfilled -> return it, NO double credit.
    if (order.status === 'fulfilled') {
      return res.json({ order });
    }
    if (order.status === 'rejected') {
      return res.status(400).json({ error: 'Ye order reject ho chuka hai.' });
    }
    const updated = await db.setOrderStatus(order.id, 'fulfilled');
    await db.addWalletTx(order.customerId || order.customer_id, order.credits, 'order fulfilled');
    try { await notify(order.customerId || order.customer_id, 'order', `Aapka order fulfill ho gaya — ${order.credits} credits aapke account mein add ho gaye hain.`); } catch (_) {}
    return res.json({ order: updated || { ...order, status: 'fulfilled' } });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/admin/orders/:id/reject', requireAdmin, async (req, res, next) => {
  try {
    const order = await db.getOrderById(req.params.id);
    if (!order) {
      return res.status(404).json({ error: 'Order nahi mila.' });
    }
    if (order.status === 'fulfilled') {
      return res.status(400).json({ error: 'Fulfilled order reject nahi ho sakta.' });
    }
    const updated = await db.setOrderStatus(order.id, 'rejected');
    return res.json({ order: updated || { ...order, status: 'rejected' } });
  } catch (err) {
    return next(err);
  }
});

// ── 404 + error handler (no stack traces to clients) ─────────────────────────

app.use((req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

app.use((err, req, res, next) => {
  console.error('Server error:', err && err.message ? err.message : err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Server mein masla ho gaya. Dobara try karein.' });
});

// ── start ────────────────────────────────────────────────────────────────────

async function main() {
  await db.init();
  startVideoPoller();
  app.listen(config.PORT, () => {
    console.log(`Shaheer Studio Online running at ${config.BASE_URL}`);
  });
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
}

module.exports = app;
