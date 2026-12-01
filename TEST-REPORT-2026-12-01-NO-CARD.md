# Test report — no-card deploy adaptation (EthioDeploy)

Date: 2026-12-01 ~22:05 PKT. Tester: local run on this machine (Node v24.22.1).
Commit tested: 385a7d8 (on top of a5ab06d). Server started with
`NODE_ENV=production`, a random `SESSION_SECRET`, `OWNER_PIN` set,
`BASE_URL=http://localhost:3104`, `DB_FILE=/tmp/test-studio.db`
(SQLite mode), `NODE_OPTIONS=--max-old-space-size=192`.

## Results — all passed

| # | Check | Result |
|---|-------|--------|
| 1 | Landing page `GET /` | 200 |
| 2 | `GET /healthz` (new) | 200 `{"ok":true}` |
| 3 | `GET /api/config` | 200; plans exactly 1000/$3, 2500/$5, 4000/$7; monthly plans same; `paymentEnabled: false`; `whatsappNumber: null`; `googleEnabled: false`; `recaptchaConfigured: false` |
| 4 | Login gate: `GET /api/wallet` without cookie | 401 "Login zaroori hai. Pehle login karein." |
| 5 | `POST /api/orders` | 410 `coming_soon` (payment still disabled) |
| 6 | `POST /api/subscribe` | 410 `coming_soon` |
| 7 | Signup: `POST /api/auth/start` → challenge; code from server dev-log → `POST /api/auth/verify` | Session created, `walletBalance: 10` |
| 8 | `GET /api/wallet` with session | balance 10, one transaction "welcome bonus" +10 |
| 9 | `GET /api/auth/me` | customer + `walletBalance: 10` |
| 10 | `GET /api/gallery` | `{"creations":[]}` |
| 11 | `GET /api/referral` | code `SS-WDBXAB`, 0 referred, 0 earned |
| 12 | `GET /api/demo/talking-baby.mp4/download` | 200, `video/mp4`, attachment `studio-demo-talking-baby.mp4` |
| 13 | `GET /api/reviews` | `{"reviews":[]}` (starts empty) |
| 14 | `GET /api/pool` (no keys) | `{"total":0,"status":"empty"}` |
| 15 | Admin login with `OWNER_PIN` → `GET /api/admin/overview` | `{"ok":true}`; customers 1, orders 0, revenue 0, poolTotal 0 |
| 16 | Live catalog `GET /api/catalog` | 200 — video 29, image 36, chat 98 models (gateway reachable) |
| 17 | Landing page prices | $3, $5, $7 present; 0 "PKR" matches |
| 18 | Memory | Node RSS ~91 MB after boot + requests — fits the 256 MB free tier with the 192 MB heap cap |
| 19 | Syntax | `node --check` passes for `server.js` and `src/db.js` |
| 20 | Secrets | No secret, key, token or PIN value in the diff or the commit |

## Not testable locally (unchanged from before)

- Postgres mode (`DATABASE_URL`): no Postgres on this machine, so the
  Neon TLS change in `src/db.js` is code-only (same pattern as the
  already-working Render TLS branch). Verify on first deploy: the app
  must boot and create tables against the hosted Postgres.
- Real generation / OAuth / SMTP / reCAPTCHA: still need real keys and
  the public URL (unchanged).
- `Dockerfile`: no Docker on this machine, so the image was not
  build-tested — it is a minimal standard Node image (`node:24-slim`,
  `npm ci`, `CMD ["node", "server.js"]`). If the Docker build fails on
  the host, EthioDeploy falls back to auto-detecting Node from
  `package.json` when the Dockerfile is removed.

## Host decision (verified 2026-12-01)

Chosen: **EthioDeploy Free** — no card, long-lived container, free
512 MB Postgres addon, GitHub deploy on push, free
`<slug>.ethiodeploy.app` subdomain. Sleeps after 30 min idle
(poller pauses, resumes on wake; Gallery polls on demand).
Ruled out: Koyeb (free tier closed for new users — own pricing page
lists only Pro $29+), Render (card demanded — proven by the owner's
own attempt), Hugging Face Docker Spaces (PRO $9/mo required —
`402 Payment Required`), Northflank Sandbox (payment method
required — own pricing page), Fly.io (card), Back4app Containers
(free URL lives exactly 60 min per deploy, then destroyed —
Back4app's own blog, measured Sep 2026), Zeabur Free (manages a
server you own; no free server), Qoddi (card required to verify,
own pricing), Sevalla (only static hosting is free; apps from
$5/mo after a one-time $20 credit), Railway ($5 one-time trial,
then $1/mo credit — not enough to run 24/7), Vercel/Netlify Hobby
(serverless, 10 s hard function cap — would kill the 45–60 s
generation calls mid-flight and the refund code with them; also
Hobby is personal non-commercial), Glitch (shut down Jul 2025).
