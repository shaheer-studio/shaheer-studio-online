// src/sms.js — SMS via the Twilio Messages API, raw fetch, no new dependency.
//
// SMS stays dormant until TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and
// TWILIO_FROM are all set AND the customer saved a phone number (see
// notify() in server.js, which only calls sendSms when a phone is on
// file). When any credential is unset this no-ops safely: it logs once
// and returns { sent: false }. It never throws.
const config = require('./config');

let warnedOnce = false;

async function sendSms(to, body) {
  if (!to || !body) return { sent: false };
  const sid = config.TWILIO_ACCOUNT_SID;
  const token = config.TWILIO_AUTH_TOKEN;
  const from = config.TWILIO_FROM;
  if (!sid || !token || !from) {
    if (!warnedOnce) {
      warnedOnce = true;
      console.log('[sms] Twilio not configured — SMS skipped (set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM to enable).');
    }
    return { sent: false, disabled: true };
  }
  try {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const params = new URLSearchParams({ To: String(to), From: from, Body: String(body) });
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    if (!res.ok) {
      console.error('[sms] Twilio send failed:', res.status);
      return { sent: false, status: res.status };
    }
    return { sent: true };
  } catch (err) {
    console.error('[sms] Twilio send failed:', err && err.message ? err.message : err);
    return { sent: false };
  }
}

module.exports = { sendSms };
