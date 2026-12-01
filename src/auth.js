// src/auth.js — auth helpers used by server.js: temp-mail blocking, code
// hashing, tokens, reCAPTCHA verification, and Google OAuth (code exchange +
// userinfo). No secrets are ever logged or returned by these helpers.

const crypto = require('crypto');
const config = require('./config');

// ── disposable / temporary email domains ─────────────────────────────────────
// Any subdomain of a listed domain is blocked too (mail.example.com is
// blocked when example.com is listed).

const TEMP_EMAIL_DOMAINS = [
  'mailinator.com',
  'guerrillamail.com',
  'yopmail.com',
  'temp-mail.org',
  '10minutemail.com',
  'sharklasers.com',
  'getnada.com',
  'maildrop.cc',
  'tempmail.com',
  'dispostable.com',
  'mailnesia.com',
  'trashmail.com',
];

function isTempEmail(email) {
  if (typeof email !== 'string') return true;
  const parts = email.trim().toLowerCase().split('@');
  if (parts.length !== 2 || !parts[1]) return true;
  const domain = parts[1];
  return TEMP_EMAIL_DOMAINS.some(
    (blocked) => domain === blocked || domain.endsWith(`.${blocked}`)
  );
}

// ── verification codes ───────────────────────────────────────────────────────
// NOTE: the scrypt salt is a fixed string. That is acceptable here because
// codes are 6 digits, single-use, and expire after 10 minutes — the hash only
// needs to survive that short window, not to resist offline cracking forever.

function hashCode(code) {
  return crypto.scryptSync(String(code), 'studio-code', 32).toString('hex');
}

function verifyCode(code, hash) {
  try {
    const a = Buffer.from(hashCode(code), 'hex');
    const b = Buffer.from(String(hash), 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch (_) {
    return false;
  }
}

function randomCode() {
  // 6 digits, first digit non-zero.
  return String(crypto.randomInt(100000, 1000000));
}

// ── session / state tokens ───────────────────────────────────────────────────

function newToken() {
  return crypto.randomBytes(32).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

// ── reCAPTCHA ───────────────────────────────────────────────────────────────

async function verifyRecaptcha(token, remoteIp) {
  if (!config.RECAPTCHA_SECRET_KEY) {
    return { ok: true, skipped: true };
  }
  try {
    const params = new URLSearchParams({
      secret: config.RECAPTCHA_SECRET_KEY,
      response: token || '',
    });
    if (remoteIp) params.set('remoteip', remoteIp);
    const res = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: AbortSignal.timeout(10000),
    });
    const json = await res.json();
    return { ok: json.success === true };
  } catch (_) {
    return { ok: false };
  }
}

// ── Google OAuth ─────────────────────────────────────────────────────────────

function googleAuthUrl(state) {
  const params = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID,
    redirect_uri: config.GOOGLE_REDIRECT_URI,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    access_type: 'online',
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function exchangeGoogleCode(code) {
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.GOOGLE_CLIENT_ID,
      client_secret: config.GOOGLE_CLIENT_SECRET,
      redirect_uri: config.GOOGLE_REDIRECT_URI,
      grant_type: 'authorization_code',
    }).toString(),
    signal: AbortSignal.timeout(15000),
  });
  const tokenJson = await tokenRes.json();
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error('Google login fail ho gaya. Dobara try karein.');
  }
  const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
    signal: AbortSignal.timeout(15000),
  });
  const user = await userRes.json();
  if (!userRes.ok || !user.email) {
    throw new Error('Google se email nahi mili. Dobara try karein.');
  }
  return {
    email: user.email,
    name: user.name || user.email.split('@')[0],
    googleId: user.sub || user.id || null,
  };
}

module.exports = {
  TEMP_EMAIL_DOMAINS,
  isTempEmail,
  hashCode,
  verifyCode,
  randomCode,
  newToken,
  hashToken,
  verifyRecaptcha,
  googleAuthUrl,
  exchangeGoogleCode,
};
