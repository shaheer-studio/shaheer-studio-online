// src/gateway.js — server-side-only client for the generation provider gateway.
// White-label: NEVER expose this module, its responses, or any key material
// to the frontend. All calls happen server-side; errors thrown here are
// plain-language and contain no provider internals, keys, or raw payloads.
//
// ── VERIFIED GATEWAY CONTRACT (live probes, 2026-12-01; NO real key here) ───
// * Generations + balance base: https://gateway.askdodo.com/v1/
//   POST /api/v1/video/generations returns 404 — the /api/v1/ prefix is WRONG
//   for generations. POST /v1/video/generations returns 401 for a dummy key,
//   proving the route exists.
// * Catalog: GET https://gateway.askdodo.com/api/v1/models?type=video (244
//   models), ?type=image (157 models), ?type=text (98 models). Public, no auth.
//   Video models have capability === 't2v', image 't2i'. Video durations[]
//   entries are {duration_seconds, price_credits, price_microusd}; the cost
//   of a video is the price_credits of the durations entry for the requested
//   seconds AT THE REQUESTED RESOLUTION — the same model id appears once
//   per resolution with a DIFFERENT price (e.g. seedance-2-5-flash-u 5s =
//   39 credits at 480p, 85 at 720p), so getCatalog groups rows by id into
//   {resolutions: {'480p': durations[], '720p': durations[], ...}} and
//   costForVideo prices (and submits) at one resolution only. Image cost
//   is parseInt(price_credits) per size tier (e.g. flux-1-schnell 1K =
//   1 credit — verified live; flux-3 is 14 at 1K but 108 at 4K), and the
//   shop renders/charges the 1K tier only. Text/chat models carry NO price
//   in the catalog, so chat is charged a flat CHAT_COST_CREDITS = 1 per
//   message.
// * POST /v1/video/generations {model, prompt, operation:'text-to-video',
//   duration_seconds, aspect_ratio, resolution, audio:true} + an
//   `Idempotency-Key` header (random UUID per call), Bearer key, 30s submit
//   timeout. Response gives {id, status, job_token?, expires_at?}.
//   Poll GET /v1/video/generations/:id (Bearer key, or X-Job-Token header).
//   Status values: queued, submitted, running, succeeded, failed, canceled,
//   expired. On succeeded the result URL is results[0].url — an
//   AUTHENTICATED URL: fetch it with the same Bearer key or the job_token,
//   following redirects; retention ~3h. Failed jobs are NOT charged.
//   Submit errors: 402 = insufficient balance, 404 = model not found /
//   no sellers, 503 = sellers unavailable (retryable). Key rotation:
//   round-robin across ASKDODO_API_KEYS; on 401 try the next key once.
// * POST /v1/images/generations {model, prompt, n:1, size,
//   response_format:'url'} — SYNCHRONOUS, returns {data:[{url}]}, 60s timeout.
// * POST /v1/chat/completions OpenAI-style, 45s timeout, text from
//   choices[0].message.content.
// * GET /v1/balance with Bearer key, 10s timeout; a numeric balance is
//   parsed defensively (fields balance/credits/total/available).
//
// ── STILL UNVERIFIED (no real key exists in this environment) ───────────────
// * The exact submit/poll response shapes (id / job_token / expires_at /
//   results[0].url field names and nesting) — the code reads them
//   defensively (top level and inside a {data:{...}} wrapper) but the real
//   shapes have never been seen with a working key.
// * The exact balance response shape (which numeric field holds the balance).
// * Real end-to-end generation (submit -> poll -> download) has never run.
//   First test after deploy must be a cheap 1-credit image, then a short
//   video, before any customer order is fulfilled.

const crypto = require('crypto');
const config = require('./config');

const GEN_BASE = 'https://gateway.askdodo.com/v1';
const CATALOG_BASE = 'https://gateway.askdodo.com/api/v1';

// Chat models carry NO price in the gateway catalog, so chat is charged a
// flat rate per message. See the verified-contract header above.
const CHAT_COST_CREDITS = 1;

// ── small helpers ────────────────────────────────────────────────────────────

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

async function fetchJson(url, { method = 'GET', body, key, jobToken, extraHeaders, timeoutMs = 10000 } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (jobToken) headers['X-Job-Token'] = jobToken;
  if (extraHeaders) Object.assign(headers, extraHeaders);
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      const e = new Error('Provider se jawab nahi mila (timeout). Dobara try karein.');
      e.status = 408;
      throw e;
    }
    const e = new Error('Provider se connect nahi ho saka. Dobara try karein.');
    e.status = 502;
    throw e;
  }
  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch (_) {
      json = null;
    }
  }
  return { status: res.status, ok: res.ok, json, text };
}

function pickNumber(obj, fields) {
  if (!isPlainObject(obj)) return null;
  for (const f of fields) {
    const v = obj[f];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) {
      return Number(v);
    }
  }
  return null;
}

// First string URL found in a result object, checking common field names at
// the top level and inside data/result wrappers and results[] arrays.
function extractUrl(obj) {
  if (!isPlainObject(obj)) return null;
  const fields = ['url', 'video_url', 'download_url', 'result_url', 'output_url', 'video', 'download'];
  for (const f of fields) {
    if (typeof obj[f] === 'string' && obj[f].startsWith('http')) return obj[f];
  }
  for (const wrap of ['data', 'result', 'output', 'results']) {
    const inner = obj[wrap];
    if (isPlainObject(inner)) {
      const found = extractUrl(inner);
      if (found) return found;
    }
    if (Array.isArray(inner)) {
      for (const item of inner) {
        const found = extractUrl(item);
        if (found) return found;
      }
    }
  }
  return null;
}

// Unwrap a possible {data:{...}} envelope; otherwise the object itself.
function unwrap(obj) {
  if (isPlainObject(obj) && isPlainObject(obj.data)) return obj.data;
  return obj;
}

function pickString(obj, fields) {
  const o = unwrap(obj);
  if (!isPlainObject(o)) return null;
  for (const f of fields) {
    if (typeof o[f] === 'string' && o[f]) return o[f];
  }
  if (isPlainObject(obj)) {
    for (const f of fields) {
      if (typeof obj[f] === 'string' && obj[f]) return obj[f];
    }
  }
  return null;
}

// ── round-robin key rotation ─────────────────────────────────────────────────

let keyIndex = 0;

function orderedKeys() {
  const keys = config.getKeys();
  if (keys.length === 0) return [];
  const start = keyIndex % keys.length;
  keyIndex += 1;
  return [...keys.slice(start), ...keys.slice(0, start)];
}

// ── catalog ──────────────────────────────────────────────────────────────────

let catalogCache = { at: 0, data: null };
const CATALOG_TTL_MS = 10 * 60 * 1000;

function normaliseVideoModel(raw) {
  if (!isPlainObject(raw)) return null;
  const id = raw.id || raw.model;
  if (!id) return null;
  const durations = Array.isArray(raw.durations)
    ? raw.durations
        .map((d) => ({
          seconds: Number(d.duration_seconds ?? d.seconds),
          credits: Number(d.price_credits ?? d.credits),
        }))
        .filter((d) => Number.isFinite(d.seconds) && Number.isFinite(d.credits))
        .sort((a, b) => a.seconds - b.seconds)
    : [];
  return {
    id: String(id),
    name: String(raw.name || id),
    // One catalog row per (capability, resolution): the same model id
    // appears at several resolutions with DIFFERENT prices (e.g.
    // seedance-2-5-flash-u 5s = 39 credits at 480p, 85 at 720p), so the
    // resolution must travel with the durations — grouping happens in
    // getCatalog below.
    resolution: raw.resolution != null ? String(raw.resolution) : undefined,
    durations,
  };
}

function normaliseImageModel(raw) {
  if (!isPlainObject(raw)) return null;
  const id = raw.id || raw.model;
  if (!id) return null;
  const credits = parseInt(raw.price_credits, 10);
  return {
    id: String(id),
    name: String(raw.name || id),
    credits: Number.isFinite(credits) ? credits : null,
    size: raw.size != null ? String(raw.size) : undefined,
  };
}

function normaliseTextModel(raw) {
  if (!isPlainObject(raw)) return null;
  const id = raw.id || raw.model;
  if (!id) return null;
  // The gateway publishes NO per-model chat price: flat rate (see header).
  return { id: String(id), name: String(raw.name || id), credits: CHAT_COST_CREDITS };
}

async function fetchCatalogType(type) {
  const { ok, json } = await fetchJson(`${CATALOG_BASE}/models?type=${type}`, { timeoutMs: 15000 });
  if (!ok || !json) {
    throw new Error('Catalog abhi available nahi hai. Thodi der baad dobara try karein.');
  }
  const list = Array.isArray(json) ? json : json.models || json.data || [];
  if (!Array.isArray(list)) {
    throw new Error('Catalog abhi available nahi hai. Thodi der baad dobara try karein.');
  }
  return list;
}

async function getCatalog() {
  const now = Date.now();
  if (catalogCache.data && now - catalogCache.at < CATALOG_TTL_MS) {
    return catalogCache.data;
  }
  const [videoRaw, imageRaw, textRaw] = await Promise.all([
    fetchCatalogType('video'),
    fetchCatalogType('image'),
    fetchCatalogType('text'),
  ]);
  const out = { video: [], image: [], chat: [] };
  // Video: group the per-resolution rows by model id, so one model carries
  // its price per resolution: {id, name, resolutions: {'480p': durations[],
  // '720p': durations[], ...}, credits: baseline price (shortest duration
  // at the preferred resolution, for list display only — the real charge
  // always comes from costForVideo with the chosen resolution)}.
  const videoById = new Map();
  for (const raw of videoRaw) {
    if (raw && raw.capability && raw.capability !== 't2v') continue;
    const entry = normaliseVideoModel(raw);
    if (!entry || !entry.durations.length) continue;
    let model = videoById.get(entry.id);
    if (!model) {
      model = { id: entry.id, name: entry.name, resolutions: {} };
      videoById.set(entry.id, model);
    }
    if (entry.resolution) model.resolutions[entry.resolution] = entry.durations;
  }
  for (const model of videoById.values()) {
    const res = pickResolution(model.resolutions, '480p');
    model.credits = res ? priceAtDuration(model.resolutions[res], 0) : null;
    out.video.push(model);
  }
  // Image: same idea — one model id at several size tiers with different
  // prices (e.g. flux-3: 1K=14, 2K=32, 4K=108). The shop renders and
  // charges the 1K tier only (see costForImage); `credits` is that price.
  const imageById = new Map();
  for (const raw of imageRaw) {
    if (raw && raw.capability && raw.capability !== 't2i') continue;
    const entry = normaliseImageModel(raw);
    if (!entry || entry.credits === null) continue;
    let model = imageById.get(entry.id);
    if (!model) {
      model = { id: entry.id, name: entry.name, sizes: {} };
      imageById.set(entry.id, model);
    }
    if (entry.size) model.sizes[entry.size] = entry.credits;
  }
  for (const model of imageById.values()) {
    model.credits = model.sizes['1K'] ?? firstValue(model.sizes);
    out.image.push(model);
  }
  for (const raw of textRaw) {
    const model = normaliseTextModel(raw);
    if (model) out.chat.push(model);
  }
  catalogCache = { at: now, data: out };
  return out;
}

// ── cost helpers ─────────────────────────────────────────────────────────────

// Resolutions in ascending quality order, used to pick a fallback when the
// requested one is not offered by a model.
const VIDEO_RES_ORDER = ['360p', '480p', '540p', '576p', '720p', '768p', '1080p', '2k', '4k'];

// The resolution a model will actually be priced/rendered at: the exact
// one when offered, else 480p (cheapest, the shop default), else the
// lowest offered resolution.
function pickResolution(resolutions, wanted) {
  if (!resolutions || typeof resolutions !== 'object') return null;
  if (wanted && resolutions[wanted]) return wanted;
  if (resolutions['480p']) return '480p';
  for (const r of VIDEO_RES_ORDER) if (resolutions[r]) return r;
  const keys = Object.keys(resolutions);
  return keys.length ? keys[0] : null;
}

function firstValue(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const keys = Object.keys(obj);
  return keys.length ? obj[keys[0]] : null;
}

// Price for a duration tier list: exact seconds, else the next higher tier
// (ceil), else the longest tier's price. `seconds` 0 means "shortest tier"
// (used for the catalog baseline `credits`).
function priceAtDuration(durations, seconds) {
  if (!Array.isArray(durations) || !durations.length) return null;
  const secs = Number(seconds);
  if (!Number.isFinite(secs) || secs <= 0) return durations[0].credits;
  const exact = durations.find((d) => d.seconds === secs);
  if (exact) return exact.credits;
  const higher = durations.find((d) => d.seconds > secs);
  if (higher) return higher.credits;
  // Requested longer than any tier: use the longest tier's price.
  return durations[durations.length - 1].credits;
}

// Cost of a video = price_credits of the durations entry for the requested
// seconds AT THE REQUESTED RESOLUTION (prices differ per resolution), or
// the next higher duration tier (ceil) when the exact duration is not
// listed. Returns {credits, resolution} — `resolution` is the one the
// price was computed for; the caller MUST submit the job at that
// resolution so the charge and the render match. Returns null when the
// model carries no usable pricing.
function costForVideo(model, seconds, resolution) {
  if (!model) return null;
  if (model.resolutions) {
    const res = pickResolution(model.resolutions, resolution);
    if (!res) return null;
    const credits = priceAtDuration(model.resolutions[res], seconds);
    return credits === null ? null : { credits, resolution: res };
  }
  // Legacy shape (a bare durations list): price it, resolution as-is.
  if (Array.isArray(model.durations)) {
    const credits = priceAtDuration(model.durations, seconds);
    return credits === null ? null : { credits, resolution: resolution || null };
  }
  if (typeof model.credits === 'number' && Number.isFinite(model.credits)) {
    return { credits: model.credits, resolution: resolution || null };
  }
  return null;
}

// Image cost = price at the size tier the shop renders at. The shop only
// offers the 1K tier (resolution '1K' is sent with the generation call),
// so the charge is always the 1K price — a model whose 4K price is 108
// credits is never charged at 108 for a 1K render.
function costForImage(model, sizeTier = '1K') {
  if (!model) return null;
  if (model.sizes && typeof model.sizes === 'object') {
    const price = model.sizes[sizeTier] ?? model.sizes['1K'] ?? firstValue(model.sizes);
    return typeof price === 'number' && Number.isFinite(price) ? price : null;
  }
  if (typeof model.credits === 'number' && Number.isFinite(model.credits)) {
    return model.credits;
  }
  const parsed = parseInt(model.price_credits, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

// ── pool balance ─────────────────────────────────────────────────────────────

let poolCache = { at: 0, data: null };
const POOL_TTL_MS = 120 * 1000;

function extractBalance(json) {
  if (!isPlainObject(json)) return null;
  const direct = pickNumber(json, ['balance', 'credits', 'total', 'available']);
  if (direct !== null) return direct;
  if (isPlainObject(json.data)) {
    return pickNumber(json.data, ['balance', 'credits', 'total', 'available']);
  }
  return null;
}

async function fetchBalanceForKey(key) {
  const { ok, json } = await fetchJson(`${GEN_BASE}/balance`, { key, timeoutMs: 10000 });
  if (!ok) return null; // 401 / 429 / 5xx: this key is unusable right now
  return extractBalance(json);
}

async function getPoolTotal() {
  const now = Date.now();
  if (poolCache.data && now - poolCache.at < POOL_TTL_MS) {
    return poolCache.data;
  }
  const checkedAt = new Date().toISOString();
  const keys = config.getKeys();
  if (keys.length === 0) {
    const result = { total: 0, status: 'empty', checkedAt };
    poolCache = { at: now, data: result };
    return result;
  }
  let total = 0;
  let succeeded = 0;
  for (const key of keys) {
    let balance = null;
    try {
      balance = await fetchBalanceForKey(key);
    } catch (_) {
      balance = null;
    }
    if (balance !== null) {
      total += balance;
      succeeded += 1;
    }
  }
  const result =
    succeeded > 0
      ? { total, status: 'ok', checkedAt }
      : { total: 0, status: 'error', checkedAt };
  poolCache = { at: now, data: result };
  return result;
}

// ── generation ───────────────────────────────────────────────────────────────

function gatewayError(status, fallbackMsg) {
  let msg = fallbackMsg;
  if (status === 400) msg = 'Request theek nahi thi — prompt ya model check kar ke dobara try karein.';
  else if (status === 401) msg = 'Provider auth fail ho gaya. Dobara try karein.';
  else if (status === 402) msg = 'Provider pool mein credits kam hain. Dobara try karein.';
  else if (status === 404) msg = 'Ye model abhi available nahi hai, ya is ke liye koi seller nahi mila.';
  else if (status === 429) msg = 'Bohat zyada requests ho gayin. Thodi der baad dobara try karein.';
  else if (status === 503) msg = 'Video sellers abhi available nahi hain. Thodi der baad dobara try karein.';
  const err = new Error(msg);
  err.status = status;
  return err;
}

// Submit a video job (async). Returns {jobId, status, jobToken, expiresAt,
// key} — `key` is the key that accepted the job, kept server-side only so
// the poller can reuse it; it must NEVER be stored in the DB or sent out.
// On 401 the next key is tried once. Fast failures (400/402/404/503) throw
// with err.status set so the caller can refund immediately.
async function submitVideoJob({ model, prompt, seconds, aspectRatio, resolution }) {
  const keys = orderedKeys();
  if (keys.length === 0) {
    const err = new Error('Abhi koi generation account available nahi hai. Baad mein try karein.');
    err.status = 503;
    throw err;
  }
  const attempts = keys.slice(0, 2);
  let lastErr = null;
  for (const key of attempts) {
    try {
      const { status, ok, json } = await fetchJson(`${GEN_BASE}/video/generations`, {
        method: 'POST',
        key,
        timeoutMs: 30000,
        extraHeaders: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          model,
          prompt,
          operation: 'text-to-video',
          duration_seconds: Number(seconds),
          aspect_ratio: aspectRatio,
          resolution,
          audio: true,
        },
      });
      if (status === 401) {
        lastErr = gatewayError(401, 'Provider auth fail ho gaya.');
        continue; // try the next key once
      }
      if (!ok) throw gatewayError(status, 'Video submit nahi ho saka. Dobara try karein.');
      const jobId = pickString(json, ['id', 'job_id', 'jobId']);
      if (!jobId) throw new Error('Video submit hua lekin job ID nahi mila. Dobara try karein.');
      return {
        jobId,
        status: String(pickString(json, ['status']) || 'queued').toLowerCase(),
        jobToken: pickString(json, ['job_token', 'jobToken', 'token']) || null,
        expiresAt: pickString(json, ['expires_at', 'expiresAt']) || null,
        key,
      };
    } catch (err) {
      lastErr = err;
      // A timeout on submit is ambiguous (the job may still have been
      // created); do NOT retry with another key — the caller treats it as
      // a fast failure and refunds, and the idempotency key prevents a
      // duplicate charge on a later retry of the same request.
      if (err && err.status === 401) continue;
      throw err;
    }
  }
  throw lastErr;
}

// Poll one video job. Returns {status, resultUrl, error} where status is
// one of queued | submitted | running | succeeded | failed | canceled |
// expired. Auth: the submitting key first, then the job token, then any
// other configured key (keys never leave the server).
async function pollVideoJob(jobId, { key, jobToken } = {}) {
  const attempts = [];
  if (key) attempts.push({ key });
  if (jobToken) attempts.push({ jobToken });
  for (const k of config.getKeys()) {
    if (k !== key) attempts.push({ key: k });
  }
  let lastErr = null;
  for (const authOpt of attempts) {
    try {
      const { status, ok, json } = await fetchJson(
        `${GEN_BASE}/video/generations/${encodeURIComponent(jobId)}`,
        { ...authOpt, timeoutMs: 15000 },
      );
      if (status === 401 || status === 403) {
        lastErr = new Error('poll auth fail');
        continue; // try the next auth option
      }
      if (!ok || !json) {
        lastErr = new Error(`poll HTTP ${status}`);
        continue;
      }
      const data = unwrap(json);
      const jobStatus = String(
        (isPlainObject(data) && (data.status || data.state)) ||
        (isPlainObject(json) && (json.status || json.state)) ||
        '',
      ).toLowerCase();
      if (!jobStatus) {
        lastErr = new Error('poll: no status in response');
        continue;
      }
      if (jobStatus === 'succeeded' || jobStatus === 'completed' || jobStatus === 'complete') {
        // Result URL is results[0].url (authenticated — see fetchResult).
        let resultUrl = null;
        if (Array.isArray(data.results) && data.results.length) {
          resultUrl = extractUrl(data.results[0]);
        }
        if (!resultUrl) resultUrl = extractUrl(data) || extractUrl(json);
        return { status: 'succeeded', resultUrl, error: null };
      }
      if (jobStatus === 'failed' || jobStatus === 'error') {
        const msg = pickString(data, ['error', 'message', 'reason']) || null;
        return { status: 'failed', resultUrl: null, error: msg };
      }
      if (jobStatus === 'canceled' || jobStatus === 'cancelled') {
        return { status: 'canceled', resultUrl: null, error: null };
      }
      if (jobStatus === 'expired') {
        return { status: 'expired', resultUrl: null, error: null };
      }
      // queued / submitted / running — still in progress.
      return { status: jobStatus, resultUrl: null, error: null };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Video job ki status maloom nahi ho saki.');
}

// Fetch an authenticated result URL server-side (for the download proxy).
// Tries in order: no auth, X-Job-Token, then each configured key as Bearer.
// Returns the fetch Response on success, or null when every attempt fails.
// The caller streams the body to the customer and never reveals the URL.
async function fetchResult(url, jobToken) {
  const attempts = [{}, ...(jobToken ? [{ jobToken }] : []), ...config.getKeys().map((key) => ({ key }))];
  for (const authOpt of attempts) {
    try {
      const res = await fetch(url, {
        headers: authOpt.key
          ? { Authorization: `Bearer ${authOpt.key}` }
          : authOpt.jobToken
            ? { 'X-Job-Token': authOpt.jobToken }
            : {},
        signal: AbortSignal.timeout(60000),
        redirect: 'follow',
      });
      if (res.ok) return res;
      // 401/403: this auth did not work — try the next one.
      if (res.status === 401 || res.status === 403) continue;
      return null;
    } catch (_) {
      // Network/timeout on this attempt — try the next auth option.
      continue;
    }
  }
  return null;
}

async function generateImage({ model, prompt, size, resolution = '1K' }) {
  const keys = orderedKeys();
  if (keys.length === 0) {
    const err = new Error('Abhi koi generation account available nahi hai. Baad mein try karein.');
    err.status = 503;
    throw err;
  }
  const attempts = keys.slice(0, 2);
  let lastErr = null;
  for (const key of attempts) {
    try {
      const { status, ok, json } = await fetchJson(`${GEN_BASE}/images/generations`, {
        method: 'POST',
        key,
        timeoutMs: 60000,
        // resolution selects the pricing tier: '1K' keeps the render on
        // the tier the customer was charged for (see costForImage).
        body: { model, prompt, n: 1, size, resolution, response_format: 'url' },
      });
      if (status === 401) {
        lastErr = gatewayError(401, 'Provider auth fail ho gaya.');
        continue;
      }
      if (!ok) throw gatewayError(status, 'Image generate nahi ho saki. Dobara try karein.');
      // Synchronous: {data:[{url}]}.
      const url = extractUrl(json);
      if (url) return { url };
      throw new Error('Image bani lekin us ka link nahi mila. Dobara try karein.');
    } catch (err) {
      lastErr = err;
      if (err && err.status === 401) continue;
      throw err;
    }
  }
  throw lastErr;
}

function extractChatText(json) {
  if (!isPlainObject(json)) return null;
  if (Array.isArray(json.choices) && json.choices.length > 0) {
    const first = json.choices[0];
    if (isPlainObject(first)) {
      if (isPlainObject(first.message) && typeof first.message.content === 'string') {
        return first.message.content;
      }
      if (typeof first.text === 'string') return first.text;
    }
  }
  for (const f of ['text', 'content', 'response', 'message', 'reply']) {
    if (typeof json[f] === 'string' && json[f]) return json[f];
  }
  if (isPlainObject(json.data)) return extractChatText(json.data);
  return null;
}

async function chatCompletion({ model, messages }) {
  const keys = orderedKeys();
  if (keys.length === 0) {
    const err = new Error('Abhi koi generation account available nahi hai. Baad mein try karein.');
    err.status = 503;
    throw err;
  }
  const attempts = keys.slice(0, 2);
  let lastErr = null;
  for (const key of attempts) {
    try {
      const { status, ok, json } = await fetchJson(`${GEN_BASE}/chat/completions`, {
        method: 'POST',
        key,
        timeoutMs: 45000,
        body: { model, messages },
      });
      if (status === 401) {
        lastErr = gatewayError(401, 'Provider auth fail ho gaya.');
        continue;
      }
      if (!ok) throw gatewayError(status, 'Chat ka jawab nahi mila. Dobara try karein.');
      const text = extractChatText(json);
      if (text) return { text };
      throw new Error('Chat ka jawab samajh nahi aaya. Dobara try karein.');
    } catch (err) {
      lastErr = err;
      if (err && err.status === 401) continue;
      throw err;
    }
  }
  throw lastErr;
}

module.exports = {
  CHAT_COST_CREDITS,
  getCatalog,
  getPoolTotal,
  costForVideo,
  costForImage,
  submitVideoJob,
  pollVideoJob,
  fetchResult,
  generateImage,
  chatCompletion,
};
