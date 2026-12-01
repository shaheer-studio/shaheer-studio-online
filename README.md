# Shaheer Studio Online

## What this is

Shaheer Studio Online is the customer-facing Studio for Shaheer Studio. Customers log in, get **10 free welcome credits**, and use the white-label Studio — video generation, image generation, and chat/agent — without ever seeing the provider name, any API key, or any account name. The owner connects his own API keys on the server, their credits pool together, and the owner adds credits to customers' wallets. Credit plans are fixed: **1000 Credits = $3**, **2500 Credits = $5**, **4000 Credits = $7**.

## Payment — intentionally NOT included yet

**There is no payment in this version, on purpose.** No JazzCash / Easypaisa, no order form, no checkout, no payment gateway, no payment instructions anywhere in the site or the code. The three credit plans are shown with a clear "buying / payment coming soon" note, and monthly subscriptions are shown the same way (subscribing is disabled).

For now customers use the Studio with their **10 free welcome-bonus credits**, plus any bonus credits (promo codes, referrals) and any credits the owner adds to their wallet. Payment/buying will be added later, when the owner provides payment details. The order history and the owner fulfil/reject buttons are kept only as records — no new paid order can be created while payment is disabled.

## Features

- **Login gate — nothing opens before login.** Customers sign in with Google OAuth, then receive a 6-digit verification code by email, then pass a reCAPTCHA ("I'm not a robot") human check. Temporary/disposable email addresses are blocked. Credits, Video/Image/Chat studios, Gallery, and Wallet stay hidden until all three steps are complete.
- **Welcome bonus.** Every new customer gets **10 free credits** on their first completed signup (once only, recorded in the database, shown in the wallet as a bonus transaction).
- **Wallet that charges fairly.** A customer's wallet is charged only when a generation is accepted by the provider. If a generation fails or is not accepted, the credits are refunded automatically — a customer never pays for a video or image that was not made.
- **Credit plans.** 1000 Credits ($3), 2500 Credits ($5), 4000 Credits ($7). Plans are shown; buying is coming soon (see "Payment" above).
- **Monthly plans.** The same three bundles as monthly subscriptions at the same prices (1000/$3, 2500/$5, 4000/$7 per month, renewing monthly). Subscribing is disabled with a "coming soon" note until payment exists.
- **Promo codes + referral.** The owner creates promo codes in the owner area (code, bonus credits, expiry, max uses); customers redeem a code in the wallet for bonus credits. Every customer gets a unique referral code — when a new customer signs up with it, **both get 10 bonus credits** (once per referred signup).
- **Reviews.** A reviews section on the landing page plus a form for logged-in customers who have used the Studio (rating + text). It starts empty with an honest "be the first to review" message — **no fake reviews are ever shown**.
- **Notifications.** In-app + email notifications for wallet/credit events (welcome bonus, referral bonus, promo redeem, refunds, order fulfilment). SMS/WhatsApp notifications are supported via optional Twilio env vars (`TWILIO_*`); when they are not configured the system works fully without them. SMS also needs the customer to have saved a phone number (optional field in the wallet).
- **WhatsApp support button.** A floating WhatsApp button, shown only when `WHATSAPP_NUMBER` is set in the environment. It is hidden until the owner sets the number.
- **Demo gallery.** The landing page shows the two real demo videos made with the Studio (Talking Baby, 4 sec; Military Baby, 10 sec) plus the Cars City and Montage theme videos, all playable with a download button (downloads go through the site's own download proxy).
- **Terms, Refund Policy, Privacy Policy.** Linked in the footer and at signup, in both English and Urdu. The Terms include the rule that if anyone tries to tamper with the website or bypass it by any wrong/fraudulent means, their account will be frozen — and that customers should make their videos here and download them safely. The refund policy: a failed generation is refunded automatically in full; unused purchased credits can be refunded on request within 7 days of purchase.
- **Urdu/English toggle.** Every UI string is available in both languages; the choice is saved in the browser.
- **The "S" logo.** A colorful gradient "S" (violet, pink, cyan, orange) with animated water waves flowing inside the letter. No name or text anywhere in the logo. Used in the header and as the favicon.
- **Owner area.** The owner (protected by `OWNER_PIN`) sees customers, orders (records), sales, the pooled credit total, and promo codes, and fulfils/rejects orders and adds credits.
- **Background themes with sound.** Animated background videos (Cars City, Montage) with a theme switcher, sound on/off, and a volume slider. Sound starts on the customer's first tap, as browsers require.
- **White-label by design.** No provider name, no API keys, and no account names anywhere in the customer-facing site. Keys live server-side only, in environment variables.
- **Free domain.** The site runs on EthioDeploy's free tier, and its free subdomain (e.g. `https://shaheer-studio-online.ethiodeploy.app`) is the free domain — no domain purchase is needed, and no card is needed either.

## Run locally

Requirements: **Node.js 22 or newer** (`node --version`).

```bash
git clone <your-repo-url>
cd shaheer-studio-online-deploy
npm install
cp .env.example .env
npm start
```

Then open http://localhost:3000.

Fill in the minimum in `.env` to try it: a `SESSION_SECRET` (any long random string) and an `OWNER_PIN` (any PIN you choose). **No API keys are needed for the landing page and login demo** — the site runs without them and shows clear "not configured" messages where a real service is missing. The app uses a local SQLite database file when `DATABASE_URL` is empty, so there is nothing else to install.

## Deploy without a card (EthioDeploy — recommended)

**No credit/debit card is needed for this path.** EthioDeploy's Free plan needs no card: one project, live at `<project-slug>.ethiodeploy.app` with HTTPS, 256 MB RAM / 0.5 CPU, a managed Postgres addon (512 MB, does not expire) whose `DATABASE_URL` is injected automatically, and a redeploy on every push to the repo. The app runs as a long-lived container there, so the background video poller (every 10 s) and the 45–60 s generation calls work as designed.

Exact steps:

1. **Push this folder to GitHub** (repo `shaheer-studio/shaheer-studio-online`, branch `main`) — the code is already there.
2. **Create an EthioDeploy account** at https://ethiodeploy.com — sign in with GitHub (no card, no payment). Install the EthioDeploy GitHub App on the `shaheer-studio-online` repo when asked.
3. Click **New Project**, pick the repo. EthioDeploy detects Node.js from `package.json` and runs `npm start` (`node server.js`). If the repo's `Dockerfile` is present it builds that instead — either path works.
4. **Add the Postgres addon** (Postgres, 512 MB, Free) to the project. It injects `DATABASE_URL` automatically — do not set it by hand. (Alternative: a free Neon Postgres project — no card either — and paste its connection string as `DATABASE_URL` by hand. The app enables TLS automatically for Neon.)
5. In the project's **Environment** tab, set:
   - `NODE_ENV=production`
   - `SESSION_SECRET=<a long random hex string>` — generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. The server refuses to start in production without it.
   - `BASE_URL=https://<your-project-slug>.ethiodeploy.app` (your project's live URL)
   - `OWNER_PIN=<your owner PIN>` — the PIN you were given in chat (keep it private; it can be changed later in the same tab)
   - `NIXPACKS_NODE_VERSION=24` (runs the app on Node 24; the default build is Node 22, which also works)
   - Leave `ASKDODO_API_KEYS`, `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, `SMTP_*`, `RECAPTCHA_*`, `WHATSAPP_NUMBER`, `TWILIO_*` **empty for now** — the site still runs and shows clear "not configured" messages instead of crashing.
6. Click **Deploy**, wait for the build and the health check (`/healthz`) to pass, then **open the URL** and try the login flow. The first visit after the app has slept can take up to ~30 seconds to wake up — EthioDeploy holds the request while the app boots.

The EthioDeploy URL (e.g. `https://shaheer-studio-online.ethiodeploy.app`) is the site's free domain — share that link with anyone; no domain purchase is needed. A custom domain can be attached later (paid plan) without rebuilding.

Free-plan limits to know: the app **sleeps after 30 minutes without traffic** and wakes on the next request (first visitor waits a little); the container has **256 MB of RAM**, so the app caps its own Node heap at 192 MB (`NODE_OPTIONS=--max-old-space-size=192`, set in the `Dockerfile` and in the env list below); while asleep the video poller pauses, but it resumes within 10 s of waking and the Gallery also polls any unfinished job on demand, so no job is lost — only delayed. EthioDeploy also documents a monthly quota of 50 GB-hours of memory / 20 CPU-hours for background workers; whether the free web service counts against it is not stated on their pages, so watch the dashboard usage in the first month.

## Deploy on Render (free tier) — BLOCKED: needs a card

> **Do not use this path unless a card is added.** Render now demands a credit/debit card for identity verification before it creates any service or Blueprint, even on the free tier (confirmed 2026-12-01: the "Add Card" dialog appears before any repo can be chosen; the $1 temporary authorisation is not a charge, but no card was added and nothing was deployed). The `render.yaml` Blueprint is kept in the repo for later, if a card is ever added. The steps below are left as-is for that case.

1. **Create a Render account** at https://render.com — it needs an email address.
2. **Push this folder to a GitHub repo** (or connect Render to your repo — Render can deploy straight from GitHub).
3. In Render, click **New + → Blueprint** and point it at this repo's `render.yaml`.
4. When prompted, **create the free Postgres database** (`shaheer-studio-db`) — the Blueprint defines it, and Render wires `DATABASE_URL` up automatically.
5. In the web service's **Environment tab**, add the secrets (see "Environment variables" below): `ASKDODO_API_KEYS`, `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, `SMTP_*`, `RECAPTCHA_*`. **Leave any of them empty until you have them** — the site still runs and shows clear "not configured" messages instead of crashing.
6. **Set `BASE_URL`** to your Render URL, e.g. `https://shaheer-studio-online.onrender.com`.
7. Click **Deploy**, wait for the build to finish, then **open the URL** and try the login flow.

The Render URL (e.g. `https://shaheer-studio-online.onrender.com`) is the site's free domain — share that link with anyone; no domain purchase is needed. A custom domain can be attached later without rebuilding.

Note: on Render's free tier the web service sleeps after inactivity, so the first visit after a while can take ~30–60 seconds to wake up. That is normal for the free plan.

## Environment variables

| Name | Required? | What it does |
| --- | --- | --- |
| `PORT` | No (the host sets it) | Port the server listens on. Locally: 3000. |
| `BASE_URL` | Yes, on deploy | Public URL of the site, e.g. `https://shaheer-studio-online.ethiodeploy.app`. Used for links and the Google OAuth redirect URI. |
| `DATABASE_URL` | No locally / injected by the host | Postgres connection string. When set, the app uses Postgres; when empty, it uses local SQLite. On EthioDeploy the Postgres addon injects it; on Neon, paste the connection string by hand. |
| `DB_FILE` | No | Path to the local SQLite database file. Only used when `DATABASE_URL` is empty. |
| `SESSION_SECRET` | Yes | Long random secret that signs session cookies. Set it in the host's Environment tab (the server refuses to start in production without it). Render generates one from `render.yaml`. |
| `ASKDODO_API_KEYS` | Yes, for real generation | Comma-separated API keys, server-side only. These feed the pooled credits customers use. Add them **only** as an env var on your host — never in chat, never in code. |
| `GOOGLE_CLIENT_ID` | Yes, for real Google login | OAuth client ID from Google Cloud Console (APIs & Services → Credentials → OAuth client ID, Web). |
| `GOOGLE_CLIENT_SECRET` | Yes, for real Google login | OAuth client secret from the same Google Cloud OAuth client. |
| `GOOGLE_REDIRECT_URI` | Yes, for real Google login | Full redirect URI registered in the Google Cloud OAuth client, e.g. `https://shaheer-studio-online.ethiodeploy.app/auth/google/callback`. Must match exactly. |
| `SMTP_HOST` | Yes, for real email codes | SMTP server host, e.g. `smtp.gmail.com`. |
| `SMTP_PORT` | Yes, for real email codes | SMTP port, usually 587 (TLS) or 465 (SSL). |
| `SMTP_USER` | Yes, for real email codes | SMTP login username — usually the email address that sends the codes. |
| `SMTP_PASS` | Yes, for real email codes | SMTP login password. For Gmail this is an App Password, not your normal Google password. |
| `SMTP_FROM` | Yes, for real email codes | The "From" address on verification emails, e.g. `Shaheer Studio <noreply@example.com>`. |
| `RECAPTCHA_SITE_KEY` | Yes, for the human check | reCAPTCHA v2 site key from the Google reCAPTCHA Admin Console. |
| `RECAPTCHA_SECRET_KEY` | Yes, for the human check | reCAPTCHA v2 secret key from the same site registration. |
| `OWNER_PIN` | Yes | PIN for the owner area (customers, orders, pool, promo codes). Pick a strong PIN only the owner knows. |
| `WHATSAPP_NUMBER` | No (button hidden until set) | WhatsApp number for the floating support button, digits only with country code, e.g. `923001234567`. Until it is set, no WhatsApp button is shown. |
| `TWILIO_ACCOUNT_SID` | No (SMS off until set) | Twilio account SID, for optional SMS notifications. |
| `TWILIO_AUTH_TOKEN` | No (SMS off until set) | Twilio auth token, for optional SMS notifications. |
| `TWILIO_FROM` | No (SMS off until set) | Twilio sender number for SMS notifications, e.g. `+1234567890`. SMS is sent only when all three `TWILIO_*` vars are set AND the customer has saved a phone number. |
| `NODE_OPTIONS` | No (set on 256 MB hosts) | `--max-old-space-size=192` — caps the Node heap so the app fits in a 256 MB container (EthioDeploy Free). The `Dockerfile` sets this already; set it by hand when the host builds without the Dockerfile. |
| `NIXPACKS_NODE_VERSION` | No (EthioDeploy only) | `24` — runs the app on Node 24 instead of the host's default Node 22. Ignored when the host builds the `Dockerfile`. |

## What the owner still has to provide

1. **EthioDeploy account** — sign in with GitHub at https://ethiodeploy.com (no card). If you use Neon's Postgres instead of EthioDeploy's own addon, a Neon account too (https://neon.tech — also no card).
2. **Google Cloud OAuth client** — a Web OAuth client ID + secret, with the deployed URL registered as the authorised redirect URI (`<BASE_URL>/auth/google/callback`). This can only be finished once the site has its real public URL.
3. **An SMTP / email service** — so verification codes really reach customers' inboxes. A Gmail App Password works (Google Account → Security → 2-Step Verification → App passwords).
4. **reCAPTCHA v2 keys** — site key + secret key from the Google reCAPTCHA Admin Console.
5. **AskDodo API keys** — added **only** as the `ASKDODO_API_KEYS` environment variable on your host, never in chat and never in code.
6. **WhatsApp number** — the number customers reach support on (the floating WhatsApp button stays hidden until `WHATSAPP_NUMBER` is set).

Payment details (JazzCash / Easypaisa numbers, or a payment gateway) are **not** needed yet — payment is intentionally not included in this version and will be added later.

## Known limits — stated plainly

- **Payment/buying is disabled in this version.** Plans are shown with a "coming soon" note. Customers use welcome-bonus credits, promo/referral bonuses, and owner-added credits until payment is added.
- **Real Google OAuth, real email delivery, and real reCAPTCHA need the deployed public URL plus real credentials.** They cannot be tested locally without them. Until they are set up, the login flow runs in a clearly-labelled demo/test mode and the site shows "not configured" messages where a service is missing.
- **The gateway calls are implemented from the verified contract (live probes, 2026-12-01):** generations/balance base is `https://gateway.askdodo.com/v1/`, catalog is `GET /api/v1/models?type=video|image|text`. Video is async (submit → poll every 10s → download via our own proxy route, so the raw result URL is never shown to customers). Image is synchronous. **Prices are per tier, not per model:** the same video model costs different credits at 480p vs 720p (e.g. Seedance 2.5 Flash 5s = 39 credits at 480p, 85 at 720p), so the shop prices and submits each video at one resolution, and only offers resolutions the model provides; images are rendered and charged at the 1K tier only (a model's 4K price can be several times its 1K price). **Chat is charged a flat 1 credit per message because the gateway publishes no per-model chat price in its catalog** — that flat rate was chosen deliberately, not measured from the provider. The exact submit/poll response shapes and the balance response shape are still unverified (no real key exists here), so the first real generation after deploy should be a cheap test (for example a 1-credit image) before any customer order is fulfilled.
- **The owner's current keys were recently returning `INVALID_KEY` on balance checks**, so pool totals may show an error until that is resolved with the provider. This does not silently take anyone's money: if generation is not accepted, the shop fails honestly and never charges the customer.
- **Prices lose money at the provider's rate.** At the provider's published rate ($1 = 100 credits), a 1000-credit plan costs the owner $10 to supply but sells for $3, 2500 costs $25 but sells for $5, and 4000 costs $40 but sells for $7. The owner has been told this and has kept the $3 / $5 / $7 prices for now; revisit them before taking real orders at volume.
- **EthioDeploy free tier sleeps.** After ~30 minutes without traffic the app stops and the next visit takes up to ~30 seconds to wake it. While asleep the video poller pauses; it resumes within 10 s of waking, and the Gallery polls unfinished jobs on demand, so jobs are delayed, not lost. Paid plans remove this. (Render's free tier also sleeps and, since 2026-12-01, needs a card before any service can be created at all.)

## Demo gallery + theme videos

`public/demo/` holds the two real demo videos made with the Studio: `studio-video-1-talking-baby.mp4` (~2.2 MB) and `studio-video-2-military-baby.mp4` (~5.9 MB). They play on the landing page's Demo Gallery and download through the site's own download proxy (`/api/demo/:file/download`). `public/themes/` holds the two compressed background videos: `cars-city.mp4` (~2.2 MB) and `montage.mp4` (~2.0 MB), h264 video with AAC audio. They are kept in the repo deliberately so the animated themes work straight after deploy with sound. To slim the repo, delete either or both theme files — the theme bar then falls back to the animated gradient background.

## Security notes

- Never commit a real `.env` — `.gitignore` already excludes it.
- Never paste API keys, OAuth secrets, SMTP passwords, or the owner PIN in chat, in code, or in a screenshot.
- Keys are read only from environment variables on the server. They are never sent to the browser and never appear in the customer-facing site.
