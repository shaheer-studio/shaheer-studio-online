// src/config.js — environment configuration for Shaheer Studio Online.
// Everything secret comes from environment variables. NEVER hard-code a real
// API key, secret or credential value in this file or anywhere in the repo.

// Load .env FIRST, before any process.env read below. server.js requires
// this file first, so a local .env (SESSION_SECRET, OWNER_PIN, ...) is
// honoured. Never commit a real .env — it is in .gitignore.
require('dotenv').config();

const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);

const config = {
  PORT,
  BASE_URL: process.env.BASE_URL || `http://localhost:${PORT}`,
  DATABASE_URL: process.env.DATABASE_URL || '',
  DB_FILE: process.env.DB_FILE || './data/studio.db',

  // Required in production; in dev we fall back to a random secret so the
  // server still boots, with a loud warning. Sessions signed with a random
  // fallback secret become invalid on restart — that is expected in dev.
  SESSION_SECRET: (() => {
    if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SESSION_SECRET is required in production');
    }
    console.warn(
      '[config] WARNING: SESSION_SECRET not set — using a random dev secret. ' +
      'Sessions will not survive a restart. Set SESSION_SECRET in production.'
    );
    return crypto.randomBytes(32).toString('hex');
  })(),

  ASKDODO_API_KEYS: process.env.ASKDODO_API_KEYS || '',

  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  GOOGLE_REDIRECT_URI:
    process.env.GOOGLE_REDIRECT_URI ||
    `${process.env.BASE_URL || `http://localhost:${PORT}`}/auth/google/callback`,

  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: Number(process.env.SMTP_PORT || 587),
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  SMTP_FROM: process.env.SMTP_FROM || process.env.SMTP_USER || '',

  RECAPTCHA_SITE_KEY: process.env.RECAPTCHA_SITE_KEY || '',
  RECAPTCHA_SECRET_KEY: process.env.RECAPTCHA_SECRET_KEY || '',

  // Empty string = owner area disabled (server returns a clear 503).
  OWNER_PIN: process.env.OWNER_PIN || '',

  WHATSAPP_NUMBER: process.env.WHATSAPP_NUMBER || '',
  TWILIO_ACCOUNT_SID: process.env.TWILIO_ACCOUNT_SID || '',
  TWILIO_AUTH_TOKEN: process.env.TWILIO_AUTH_TOKEN || '',
  TWILIO_FROM: process.env.TWILIO_FROM || '',
};

function hasGoogle() {
  return Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET);
}

function hasRecaptcha() {
  return Boolean(config.RECAPTCHA_SECRET_KEY);
}

function hasSmtp() {
  return Boolean(config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASS);
}

function getKeys() {
  if (!config.ASKDODO_API_KEYS) return [];
  return config.ASKDODO_API_KEYS.split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

function hasKeys() {
  return getKeys().length > 0;
}

module.exports = {
  ...config,
  hasGoogle,
  hasRecaptcha,
  hasSmtp,
  hasKeys,
  getKeys,
};
