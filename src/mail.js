// src/mail.js — verification-code email via nodemailer (SMTP from env).
// If SMTP is not configured, the code is printed to the server console in a
// clearly-marked DEV line and NOTHING is sent. The code is NEVER returned to
// any API caller — only ever emailed (or dev-logged) from here.

const config = require('./config');

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  // Lazy require so the server can boot (and run in dev mode) without
  // nodemailer installed when SMTP is not configured.
  const nodemailer = require('nodemailer');
  transporter = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    auth: { user: config.SMTP_USER, pass: config.SMTP_PASS },
  });
  return transporter;
}

async function sendCode(email, code) {
  if (!config.hasSmtp()) {
    console.log(
      `[DEV-ONLY] Verification code for ${email}: ${code} ` +
        '(SMTP not configured — this line appears in server logs only, never in API responses.)'
    );
    return { sent: false, devMode: true };
  }
  await getTransporter().sendMail({
    from: config.SMTP_FROM || config.SMTP_USER,
    to: email,
    subject: 'Your Studio verification code',
    text: `Your Studio verification code is ${code}. It expires in 10 minutes.`,
  });
  return { sent: true };
}

// Wallet/credit notification email. Uses the same transporter as sendCode.
// When SMTP is not configured it dev-logs (never the code — there is no
// code here) and returns { sent: false }. Never throws: a failed email
// must never break a wallet credit or a generation refund.
async function sendNotification(email, message) {
  if (!email || !message) return { sent: false };
  if (!config.hasSmtp()) {
    console.log(`[DEV-ONLY] Notification for ${email}: ${message}`);
    return { sent: false, devMode: true };
  }
  try {
    await getTransporter().sendMail({
      from: config.SMTP_FROM || config.SMTP_USER,
      to: email,
      subject: 'Studio notification',
      text: String(message),
    });
    return { sent: true };
  } catch (err) {
    console.error('sendNotification failed:', err && err.message ? err.message : err);
    return { sent: false, error: err && err.message ? err.message : 'send failed' };
  }
}

module.exports = { sendCode, sendNotification };
