# StallSync — Panda Games · Kaleidoscope Winter Carnival

A production-ready, mobile-first stall OS for the Panda Games carnival stall: a fast cashier register for **cash**, **manual UPI** and **4+1 free-play coupons**, automatic **UPI credit detection** from Android notifications via MacroDroid, Squad ×3 bundles, winner payouts, a soft-void audit trail, a live judge scorecard, CSV export and multi-tenant game configuration.

Built with **Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS v4 · Kysely** on SQLite locally or PostgreSQL in production. Styled with a Wise-inspired fintech design system documented in [`DESIGN.md`](./DESIGN.md).

---

## Quick start (local)

**Prerequisites:** Node.js 20+ (developed on Node 24) and npm.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. On first run the app automatically migrates and seeds the database at `data/stallsync.sqlite`, so there is zero setup:

> **Speed tip:** `npm run dev` compiles routes on demand and is only meant for editing. To use StallSync at full, production speed on a phone or desktop, run `npm run preview` (builds and starts the optimized server on <http://localhost:3000>). See [Performance & mobile](#performance--mobile).

1. Click **Enter the Panda Games demo stall** on `/login` (demo login is on by default locally).
2. You land on the register at `/pos`. Use the sidebar or bottom navigation to move between **POS**, **Hooks**, **Logs**, **Judge** and **Setup**.

Optional explict commands:

```bash
npm run db:seed      # migrate + seed the demo stall and sample ledger (idempotent)
npm run db:migrate   # apply migrations only (also used against PostgreSQL in production)
```

### Seeded demo stall

| What | Value |
| --- | --- |
| Stall | Panda Games — Kaleidoscope Winter Carnival (INR) |
| Owner | `owner@pandagames.demo` (override with `SEED_OWNER_EMAIL`) |
| Webhook key | `pgw_live_demo_panda_games_2026` (override with `SEED_WEBHOOK_SECRET`) |
| Games | **Darts** ₹50–₹200 (L1 20+ pts 1.2×, L2 26+ pts 1.5×, L3 32+ pts 2×) · **Cards** ₹50–₹200 (Type/Suit 1.5×, Number/Rank 3×, Both/Exact Card fixed ₹120 4× = ₹480 win) · **Squad ×3** 3 friends × ₹40 = ₹120 → 3 paid sales, 120+ pts = ₹60 each / ₹180 total |
| Sample ledger | Paid sales, auto-UPI webhooks, manual UPI, Squad bundles, free play, payouts, one voided entry, duplicate & rejected raw logs — all created through the real service layer |

Set `SEED_DEMO_TRANSACTIONS=false` to start with an empty ledger.

### Local `.env.local`

`.env.example` documents every variable. For local development a demo login and dev magic links work without any env file; to persist a custom local configuration create `.env.local`:

```env
AUTH_SECRET=local-dev-stallsync-secret-not-for-production-9f2c7e1a4b6d
ALLOW_DEMO_LOGIN=true
ALLOW_DEV_MAGIC_LINKS=true
SEED_WEBHOOK_SECRET=pgw_live_demo_panda_games_2026
SEED_DEMO_TRANSACTIONS=true
SEED_OWNER_EMAIL=owner@pandagames.demo
```

> **Webhook key encryption is tied to your app secret.** The seeded webhook secret is stored hashed (for auth) and encrypted with `APP_ENCRYPTION_KEY` (falling back to `AUTH_SECRET`). If you change those keys after seeding, the old ciphertext can no longer be decrypted and `/webhooks` will show *"Not configured — generate a new key"*. Either click **New key** on `/webhooks` (then update MacroDroid) or reset the database as described below.

---

## What's inside

| Page | Path | Purpose |
| --- | --- | --- |
| **Register** | `/pos` | Mobile-first cashier POS: tap game, stake and payment mode; Squad ×3 shortcut; payout logger; 4+1 Free Play (₹0, capped to eligible games); inline ledger with filters, assignment and voiding. Works offline with an idempotent retry queue. |
| **Webhooks** | `/webhooks` | Endpoint URL, one-tap key copy / rotate, MacroDroid setup guide, battery-optimization warning, JSON template, cURL example and a live simulator with realistic GPay / PhonePe / Paytm / bank SMS presets — plus duplicate, debit, OTP, promo, failed, outgoing and collect-request rejection presets. |
| **Raw Logs** | `/logs` | Every inbound webhook call with outcome (Accepted / Duplicate / Ignored / Rejected / Error), reason code, parsed amount/payer/UTR, timing, filters and raw payload inspection. |
| **Judge Summary** | `/judge` | Printable official scorecard: total revenue, paid sales, free plays, payment mix, net profit, per-game breakdown, counting notes, void audit trail and audit events. Export CSV button. |
| **Games & Setup** | `/setup` | Tenant config: stall name/currency, game menu, active/hidden toggle, stake limits, payout options (selectable vs. informational, fixed stakes, multipliers), Squad bundle rules, plus webhook status and counting rules. |
| **Login** | `/login` | Owner sign-in with email magic link (Resend in production, in-app dev link locally) or demo stall button when enabled. |
| **Onboarding** | `/onboarding` | New owners name their stall and start from the carnival template or a blank menu. |

### Business rules

- **Payment modes:** `CASH`, `UPI_MANUAL`, `UPI_AUTO` (MacroDroid webhook, ₹0 fee), `FREE` (free coupon).
- **Transaction types:** `SALE`, `FREE_COUPON`, `PAYOUT`.
- **Soft void only:** rows are never hard-deleted. Voided rows stay in the ledger, CSV and raw logs for audit, carry `VOIDED` + reason + timestamp, and are excluded from revenue/count math.
- **Idempotency:** every manual sale, free play, bundle and payout requires a `clientRequestId`. Replays return the original rows with `idempotent: true`; reusing an ID with a different payload returns `409 IDEMPOTENCY_CONFLICT`. Offline queue entries send their original `clientRequestId` and `clientCreatedAt` (accepted up to 7 days in the past / 5 minutes in the future; the original time is stored as `createdAt`).
- **Squad ×3:** the bundle endpoint creates 3 separate paid sales of the game's bundle stake (₹40 each = ₹120) in one atomic request. Direct single sales on a Squad game are rejected with `USE_BUNDLE_ENDPOINT`; free plays on a Squad game are rejected with `FREE_PLAY_NOT_ALLOWED`.
- **Free plays:** `FREE` / `FREE_COUPON`, amount forced to ₹0, excluded from paid sales and revenue; the 4+1 counter shows eligible games (₹50-cap games in the register UI). The backend validates that a game is attached.
- **Payouts:** `PAYOUT` rows log winner winnings, skip stake-limit checks, accept an optional game/variant reference (even informational variants), never count as revenue but reduce `netProfit`.
- **Games snapshot:** each transaction stores `gameName`, `variantName` and the amounts at the time of sale, so renaming, repricing or hiding a game never rewrites history.

### Counting rules (summary math)

All math is done in integer paise; voided rows (`VOIDED`) are ignored everywhere except `voidedCount`:

| Field | Definition |
| --- | --- |
| `totalPaidSales` | Count of active `SALE` rows (excludes free coupons and payouts) |
| `freePlaysCount` | Count of active `FREE_COUPON` rows |
| `totalRevenue` | Sum of active `SALE` amounts = cash + auto UPI + manual UPI |
| `cashRevenue` / `upiAutoRevenue` / `upiManualRevenue` | Active `SALE` amounts split by mode |
| `upiRevenue` | `upiAutoRevenue + upiManualRevenue` |
| `totalPayouts` | Sum of active `PAYOUT` amounts |
| `netProfit` | `totalRevenue − totalPayouts` (free plays never reduce it) |
| `voidedCount` | Count of voided rows of any type |
| `byGame` | Per game: `{ sales, revenue, payouts }` from active rows |

### UPI parser (MacroDroid alerts)

`src/lib/upi-parser.ts` parses the notification `title` + `text` from MacroDroid. It is **reject-first**: known noise is refused before anything is accepted so the ledger stays clean.

1. **Reject noise:** debit/outgoing wording, OTPs, promos/cashback/rewards, failed/pending/declined payments, collect requests/mandates, non-UPI system notifications.
2. **Strip balances:** `Avl Bal`, `Available Balance`, `Current Balance`, `Bal:` and similar suffixes are removed before amount extraction so the balance is never mistaken for the payment amount.
3. **Require a credit keyword** (`paid you`, `credited`, `received from`, `has paid you`, `paid to your account`, …).
4. **Currency-anchored amount:** an amount must sit next to `₹`, `Rs`, `INR` or `rupees` (supports Indian comma grouping and paise rounding). Bare 10-digit phone numbers and 12-digit UTRs are never read as amounts.
5. **UTR labels:** `UPI Ref No`, `UTR`, `Ref ID`, `Txn ID`, `Transaction ID`, etc. — 10–22 alphanumeric characters, uppercased, **leading zeros preserved** (stored as text, never a number).
6. **Payer from body text first:** the payer is extracted from phrases like `Rahul Sharma paid you ₹50` or `from NEHA PATEL`. The notification app title is never prepended to the payer; it is used only as a fallback when the body carries no payer.
7. **Dedup:** the same active UTR can never be accepted twice (`DUPLICATE_UTR`). When an alert has no UTR, an identical `amount + normalizedText` fingerprint inside 90 seconds is treated as a retry (`DUPLICATE_FINGERPRINT`). Voiding a webhook sale releases its UTR so a genuine re-send can be recorded.

Webhook outcomes:

| HTTP | Outcome | Meaning |
| --- | --- | --- |
| `201` | `ACCEPTED` | Parsed credit logged as a `UPI_AUTO` sale (starts **Unassigned**; assign a game from the ledger) |
| `200` | `DUPLICATE` | `DUPLICATE_UTR` or `DUPLICATE_FINGERPRINT` with `duplicateOf` |
| `200` | `IGNORED` | Recognised noise (`IS_DEBIT`, `IS_OTP`, `IS_PROMO_OR_REWARD`, `NOT_COMPLETED`, `IS_OUTGOING_PAYMENT`, `IS_REQUEST_OR_MANDATE`, `NO_AMOUNT`, …) — logged for audit |
| `400` | `REJECTED` | `INVALID_JSON`, missing text, etc. |
| `401` | `REJECTED` | Missing/wrong secret |
| `409` | `ERROR` | `BUSY` with `retryable: true` — the same UTR is being processed concurrently (MacroDroid retry or manual re-send later) |
| `500` | `ERROR` | Unexpected failure |

Every call, accepted or not, is stored in `raw_webhook_logs` and visible on `/logs`.

---

## MacroDroid setup (auto-UPI detection)

The stall phone receives bank/UPI notifications. MacroDroid forwards them to StallSync, where the parser turns real credits into ledger rows. Open **Hooks** (`/webhooks`) to copy the exact URL and key for your deployment.

### 1. Copy the connection details

From `/webhooks`:

- **Webhook URL:** `https://<your-domain>/api/webhooks/upi` (locally `http://<your-computer-LAN-IP>:3000/api/webhooks/upi` for a phone on the same Wi-Fi).
- **Webhook key:** `pgw_live_…` (reveal with the eye icon, copy with **Copy key**).

The request body template is:

```json
{
  "secret": "pgw_live_your_key_here",
  "title": "{not_title}",
  "text": "{not_text}",
  "source": "macrodroid"
}
```

MacroDroid replaces `{not_title}` and `{not_text}` with the notification's title and body. The secret may alternatively be sent as an `x-webhook-secret` header, `Authorization: Bearer <key>`, or (as above) the `secret` JSON field — the body field is the easiest in MacroDroid.

### 2. Build the macro on the stall phone

1. Install **MacroDroid** from the Play Store. Tap **Add Macro** and name it `StallSync UPI`.
2. **Trigger → Notification Received.** Select the apps that receive payment alerts: **Google Pay, PhonePe, Paytm, BHIM, Amazon Pay** and your **bank SMS app** (HDFC, SBI, ICICI, Axis, etc.). Leave text filters empty — StallSync rejects noise safely, so you will not miss an unusual alert format.
3. **Action → Webhooks → HTTP Request.**
   - Method: `POST`
   - URL: your Webhook URL from `/webhooks`
   - Content-Type: `application/json`
   - Body: the JSON template above (paste your real key into `secret`)
4. Save, then grant **Notification access** when Android prompts you (Settings → Notification access → MacroDroid).
5. Test it: **⋮ → Test Macro** while a matching notification is on screen, or use any simulator preset on `/webhooks` to verify the endpoint first. The response appears in the Webhooks console, `/logs` shows the raw call, and an accepted credit lands on `/pos` as an **Unassigned UPI Auto** row ready to assign to a game.

> **StallSync never needs your bank login, VPA or payment credentials** — only the text of notifications you already receive.

### 3. Stop Android from killing the macro (important)

If the OS suspends MacroDroid, UPI credits stop auto-logging (cash and manual UPI keep working). On the stall phone:

- **Stock Android / Pixel / Samsung:** Settings → Apps → MacroDroid → **Battery → Unrestricted** (Samsung: also add MacroDroid to **Never sleeping apps** and turn off *Put unused apps to sleep*).
- **Xiaomi / Redmi / POCO (MIUI/HyperOS):** Settings → Apps → Manage apps → MacroDroid → **Autostart** ON, **Battery saver → No restrictions**. Also lock MacroDroid in the recent-apps view and allow background activity.
- **Oppo / Realme / OnePlus (ColorOS):** Settings → Battery → **Background power consumption management** (or App battery management) → MacroDroid → **Allow background activity**; enable **Auto-launch** for MacroDroid.
- **Vivo / iQOO (FuntouchOS/OriginOS):** Settings → Battery → **Background power consumption management** → MacroDroid → allow high background power consumption; enable auto-start.
- **Inside MacroDroid:** enable **Keep MacroDroid Alive** (persistent foreground notification) and disable any "pause when screen off" option.
- Keep the stall phone on charge or above 20% battery; extreme power saving modes can still delay alerts. As a fallback, log any missing UPI credit with **UPI Manual** on the register.

### 4. Verify and rotate

- **Verify:** the first real payment should appear in `/logs` with outcome `ACCEPTED` and on `/pos` under `UPI Auto`. If you see `REJECTED` / `UNAUTHORIZED`, re-copy the key or URL. If nothing arrives after a payment, check MacroDroid's system log, notification access, and battery settings above.
- **Rotate the key:** click **New key** on `/webhooks`. The old key stops working immediately; paste the fresh template into MacroDroid before the next sale. The key is stored as a SHA-256 hash for authentication plus an AES-256-GCM encrypted copy so the owner can reveal it; other sessions/roles never receive the plaintext key.

---

## Environment variables

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `DATABASE_URL` | Prod | local SQLite `data/stallsync.sqlite` | Use `postgres://…` or `postgresql://…` for PostgreSQL (Neon, Supabase, RDS…). Empty → SQLite file. |
| `AUTH_SECRET` | **Prod** | dev-only constant | Signs session tokens, magic links and (by default) encrypts the webhook key. Generate with `openssl rand -base64 32`. |
| `APP_ENCRYPTION_KEY` | Optional | falls back to `AUTH_SECRET` | Dedicated key for encrypting the recoverable webhook key. Changing either key invalidates existing encrypted webhook keys (rotate on `/webhooks`). |
| `APP_URL` | Prod | auto-detected from request | Public base URL, e.g. `https://stalls.pandagames.example`. Used in the webhook URL, magic-link emails and docs. |
| `ALLOW_DEMO_LOGIN` | Optional | `true` | Set `false` on a private production deployment to remove the one-tap demo sign-in. |
| `NEXT_PUBLIC_DISABLE_LIVE_STREAM` | Optional | unset | Set to `1` on serverless hosts (e.g. Vercel) where in-memory SSE pub/sub cannot span instances; the UI then uses its 4-second polling fallback. Inlined at build time. Leave unset for long-running Node hosts to keep instant SSE updates. |
| `ALLOW_DEV_MAGIC_LINKS` | Optional | `false` | Outside production, magic links are returned in the API/UI whenever `RESEND_API_KEY` is absent. In production this must be explicitly `true` to show dev links (only for trusted local `npm start` testing). |
| `RESEND_API_KEY` | Optional | — | Enables real magic-link emails via Resend. Without it (and outside production), the sign-in link is shown in-app instead. |
| `MAGIC_LINK_FROM` | Optional | `StallSync <onboarding@resend.dev>` | Verified sender for Resend magic-link emails. |
| `SEED_OWNER_EMAIL` | Optional | `owner@pandagames.demo` | Owner email for the seeded demo stall. |
| `SEED_WEBHOOK_SECRET` | Optional | `pgw_live_demo_panda_games_2026` | Webhook key planted for the seeded demo stall. |
| `SEED_DEMO_TRANSACTIONS` | Optional | `true` | Set `false` to seed the demo stall + menu without the sample ledger. |
| `WEBHOOK_LOCK_TIMEOUT_MS` | Optional | `2500` | How long a duplicate webhook waits on an in-flight UTR before returning `409 BUSY` (`retryable: true`). |

Copy `.env.example` to `.env.local` for local overrides; never commit `.env.local` (already ignored).

---

## Deploying to production

StallSync is a standard Next.js Node.js app. PostgreSQL is recommended for production (the SQLite driver is great locally and for a single small always-on box).

### 1. Provision PostgreSQL

Create a database on Neon / Supabase / your provider and set `DATABASE_URL`:

```env
DATABASE_URL=postgresql://user:password@host/db?sslmode=require
```

The schema uses `NUMERIC(10,2)` for money, partial unique indexes for UTR dedup, and `pg_try_advisory_xact_lock` so concurrent webhook deliveries across serverless instances are serialized per stall.

### 2. Configure production env

```env
DATABASE_URL=postgresql://user:password@host/db?sslmode=require
APP_URL=https://your-domain.example
AUTH_SECRET=<output of: openssl rand -base64 32>
APP_ENCRYPTION_KEY=<another random 32-byte secret>
ALLOW_DEMO_LOGIN=false
RESEND_API_KEY=re_...
MAGIC_LINK_FROM=StallSync <login@your-domain.example>
SEED_DEMO_TRANSACTIONS=false
SEED_OWNER_EMAIL=you@your-domain.example
SEED_WEBHOOK_SECRET=<a fresh pgw_live_... key>
```

Notes:

- **First boot seeds the demo stall** (name, template menu, owner user, optional sample ledger). On a real deployment set `SEED_DEMO_TRANSACTIONS=false`, use your real owner email, and replace `SEED_WEBHOOK_SECRET` with a strong key — then sign in via magic link.
- Without `RESEND_API_KEY`, sign-in links cannot be emailed in production (the API returns a clear error). Configure Resend and verify `MAGIC_LINK_FROM`, or run a private trial with `ALLOW_DEMO_LOGIN=true`.
- Additional stalls/businesses: a signed-in owner without a stall goes to `/onboarding` to create one. Every table row is scoped by `stall_id`, and every API route derives the stall from the authenticated session or webhook key — cross-tenant IDs are indistinguishable from missing records.
- **Reverse proxy / LAN:** the register, local offline queue and SSE stream (`/api/stream`) require one consistent origin. Terminate TLS at your host or proxy and forward `Host` / `X-Forwarded-Proto` (or set `APP_URL`).

### 3. Migrate, build and run

```bash
npm ci
npm run db:migrate     # applies the idempotent schema to DATABASE_URL
npm run build
npm start              # or deploy on Vercel / Render / Fly.io / a Node host with these commands
```

Health check for uptime monitors:

```bash
curl https://your-domain.example/api/health?action=ping
# {"ok":true,"status":"ok","action":"ping","service":"stallsync","version":"1.0.0","database":"ok",...}
```

### Example: Vercel

1. Push the repository to GitHub/GitLab and import it in Vercel (framework preset: Next.js, Node 20+). The repo already includes [`vercel.json`](./vercel.json), which runs functions in `sin1` (Singapore) — change it if your database is in another region.
2. **Database:** Vercel's filesystem is ephemeral, so connect a PostgreSQL database. The quickest free option is **Neon** from the Vercel Marketplace (Storage → Create Database → Neon, free plan). It adds `DATABASE_URL` to the project automatically. Use the pooled connection string.
3. Add the production env vars above — use a pooled Neon/Supabase connection string for `DATABASE_URL`, set `APP_URL` to the final domain, and set `NEXT_PUBLIC_DISABLE_LIVE_STREAM=1`: serverless instances do not share the in-memory SSE hub, so the client polls every 4 seconds (same fallback path as a dropped stream) instead of holding a stream open. Leave it unset on a long-running Node server where SSE gives instant push.
4. Run `npm run db:migrate` once from your machine or CI with the production `DATABASE_URL`, or simply let the first request auto-migrate and seed (idempotent). Vercel's build command can stay `next build`.
5. Deploy, set `APP_URL` to the final domain, open `/login`, sign in by magic link (or keep `ALLOW_DEMO_LOGIN=true` for the one-tap demo stall), copy the webhook URL/key on `/webhooks` into MacroDroid.
6. Set your **human** webhook key from `/webhooks` after first sign-in if you prefer a key not present in any env file.

> **CLI shortcut:** `vercel link --yes --project <name>`, `vercel env add …`, then `vercel deploy --prod`.

---

## API reference

All endpoints return JSON unless noted. Errors use `{ "ok": false, "error": "CODE", "message": "…" }` with an appropriate status.

### Authentication

- **Owner session:** `POST /api/auth/magic-link` → email link → `GET /api/auth/verify?token=…` sets the `stallsync_session` cookie (HttpOnly, SameSite=Lax, 30 days). `POST /api/auth/demo` signs into the demo stall while demo login is enabled. `POST /api/auth/logout` clears the cookie. `GET /api/auth/session` returns the current session/stall.
- **Device key:** send the webhook key as `x-webhook-secret: pgw_live_…`, `Authorization: Bearer pgw_live_…`, or body field `secret`. Accepted on the webhook, manual transactions, bundles, payouts, assign-game, void, dashboard, CSV export, logs, games and health routes. Secret-authenticated calls cannot mutate the stall profile, game menu, setup key or billing-like settings (owner session only).
- **CSRF:** cookie-authenticated mutation routes require same-origin (`Origin`/`Referer` check → `403 BAD_ORIGIN`); the webhook/device endpoints are not cookie-based.

### Core endpoints

| Method & path | Auth | Description |
| --- | --- | --- |
| `GET /api/health?action=ping[&secret=…]` | Public (secret optional) | Liveness + DB check. If `secret` (or header) is supplied, reports `secretValid`. |
| `POST /api/webhooks/upi` | Webhook key | MacroDroid/bank alert ingestion. Body `{ secret?, title, text, source? }`. See outcomes above. |
| `POST /api/transactions` | Session or key | Manual sale or free play. Body `{ clientRequestId, gameId, mode: "CASH"\|"UPI_MANUAL"\|"FREE", amount?, variantId?\|variantName?, payer?, note?, utr?, clientCreatedAt? }`. Free play forces `amount = 0` and sets type `FREE_COUPON`. Returns `201` (`200` if idempotent replay). |
| `POST /api/transactions/bundle` | Session or key | Squad ×3 bundle. Body `{ clientRequestId, mode: "CASH"\|"UPI_MANUAL", gameId?, payer?, note?, clientCreatedAt? }`. Creates `bundleCount` separate paid sales atomically (stake = game default). |
| `POST /api/payouts` | Session or key | Winner payout. Body `{ clientRequestId, amount, gameId?, variantId?\|variantName?, mode?: "CASH"\|"UPI_MANUAL", payer?, note?, clientCreatedAt? }`. No stake-limit check. |
| `PATCH /api/transactions/:txId/assign-game` | Session or key | Body `{ gameId, variantId? }`. Assigns or re-assigns an unassigned (or existing) sale/payout to a game; rejects inactive games/variants. |
| `POST /api/transactions/:txId/void` | Session or key | Body `{ reason }` (required). Soft-voids a row, releases UTR dedup, adds an audit event. Replaying a void returns `alreadyVoided: true`. |
| `GET /api/dashboard?limit=&mode=&includeVoided=` | Session or key | `{ ok, stall, summary, transactions, filters, generatedAt }`. `mode` filters the feed only (`CASH`, `UPI_AUTO`, `UPI_MANUAL`, `FREE`, `PAYOUT`); summary always reflects the full stall. `includeVoided=true` includes voided rows in the feed. |
| `GET /api/export/csv[?includeVoided=true]` | Session or key | `text/csv` attachment (CRLF line endings, RFC 4180 quoting). Includes voided rows when requested (default only active). Headers: `Content-Disposition: attachment; filename="stallsync-<slug>-transactions-<YYYY-MM-DD>.csv"`, `X-Stallsync-Rows`. Capped at 100,000 rows per export. |
| `GET /api/logs?limit=` | Session or key | `{ ok, logs, stats: { total, accepted, duplicate, ignored, rejected, error }, generatedAt }` newest first. |
| `GET /api/setup` | **Session only** | Returns stall, webhook URL, revealable webhook key, JSON template, cURL example, email configured flag. `Cache-Control: no-store`. |
| `POST /api/setup` | **Session only** | Rotates the webhook key; old key is invalid immediately. Returns the new setup payload. |
| `GET /api/games[?includeInactive=true]` · `POST /api/games` | Session (GET also key) | List games with variants (active only unless `includeInactive=true`) / create a game (owner session only). |
| `PATCH /api/games/:id` | **Session only** | Update a game and replace its payout options atomically (history keeps its snapshot), or send just `{ active: boolean }` to hide/show it on the register. Games are never hard-deleted. |
| `PATCH /api/stall` | Session only | Update stall `name` / `currency` (ISO 3-letter). |
| `POST /api/stalls` | Session only | Create a stall for the signed-in owner (onboarding/template selection). |
| `GET /api/stream` | Session cookie | Server-Sent Events (`text/event-stream`): emits `transaction` and `config` events for live register/logs refresh. The client falls back to 4-second polling whenever the stream is disconnected. |

### CSV columns

`tx_id, created_at, type, mode, game_name, variant_name, amount, currency, payer, utr, status, void_reason, voided_at, note, fingerprint, client_request_id`

Cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'` to prevent spreadsheet formula injection. UTRs and IDs are exported verbatim (leading zeros preserved).

### Common error codes

`UNAUTHORIZED` (401) · `FORBIDDEN` / `BAD_ORIGIN` / `DEMO_DISABLED` (403) · `INVALID_JSON`, `VALIDATION_ERROR`, `INVALID_MODE`, `INVALID_GAME`, `INVALID_VARIANT`, `INVALID_BUNDLE_GAME`, `CLIENT_REQUEST_ID_REQUIRED`, `STALE_CLIENT_DATE`, `USE_BUNDLE_ENDPOINT`, `FREE_PLAY_NOT_ALLOWED`, `PRICE_LIMIT`, `AMOUNT_LIMIT`, `VARIANT_PRICE_LIMIT` (400) · `TOKEN_USED`, `TOKEN_EXPIRED` (400) · `NOT_FOUND`, `GAME_NOT_FOUND`, `TX_NOT_FOUND` (404) · `IDEMPOTENCY_CONFLICT`, `TX_VOIDED`, `BUSY` (retryable), `GAME_NAME_TAKEN` (409) · `INTERNAL_ERROR` (500).

---

## Performance & mobile

StallSync is tuned to feel instant on low-end Android phones, iPhones, tablets and desktops:

- **Use production mode for the stall.** `npm run dev` compiles routes on demand and re-renders in Strict Mode. `npm run preview` (or `npm run build && npm start`) serves the optimized build with millisecond page loads and a much smaller client payload.
- **One live stream per tab.** `useStallLive` is a module-level singleton: the shell and every page share one `EventSource("/api/stream")`, ref-counted with a short delayed teardown so navigation never reconnects. The server sends a heartbeat every 20 s and cleans up on client abort. The client falls back to 4-second polling only while the stream is actually disconnected **and** the tab is visible, reconnects immediately on focus, and stops all timers in background tabs.
- **Minimal re-renders.** The register, ledger rows, logs, webhook console, KPI strip and modals are `memo`-ized with custom comparators. Dashboard, logs, webhook-log and judge summaries are compared by content signature, so identical responses never re-render the tree; realtime events are coalesced (~350 ms) before refreshing.
- **No expensive CSS.** No `backdrop-filter` blur and no fixed-attachment backgrounds — the header, bottom nav, modals and cards use solid surfaces and small radial gradients. Long ledger and log lists use `content-visibility: auto` (`.cv-row`) so offscreen rows skip layout and paint.
- **Shared timers and formatters.** One 30-second ticker drives every `RelativeTime` timestamp, and `Intl.NumberFormat` / `Intl.DateTimeFormat` instances are cached — never constructed per row.
- **Touch-first mobile layout.** Safe-area insets (`env(safe-area-inset-*)`) on the header (top), bottom nav (bottom) and modals; export and fixed bars use `env(safe-area-inset-left/right)`; modals are sized in `dvh` with sticky header/footer; form controls are 16px on phones (no iOS focus zoom); tap targets are enlarged; `overflow-x: clip` and `text-size-adjust: 100%` prevent sideways scrolling; layouts stack from 320px phones up to desktop.
- **Offline-tolerant register.** Manual sales are queued locally with their `clientRequestId` and `clientCreatedAt` and flushed automatically on reconnect (see [Offline register behavior](#offline-register-behavior)).

---

## Testing & quality

```bash
npm test             # 95 tests: parser (36), money/summary (8), lock (5), service integration (24), HTTP routes (22)
npm run lint         # TypeScript strict type-check (tsc --noEmit)
npm run build        # production build
npm run preview      # production build + start on http://localhost:3000
```

Test suites (Vitest, Node environment, isolated in-memory SQLite per test, real route handlers):

- `tests/parser.test.ts` — accepted UPI formats (GPay, PhonePe, Paytm, BHIM, bank SMS), rejection rules, balance stripping, UTR leading zeros and labels, payer precedence, fingerprint normalization.
- `tests/money-summary.test.ts` — paise arithmetic, rounding, summary math with voids, free plays, payouts and per-game breakdowns.
- `tests/lock.test.ts` — keyed lock serialization, contention and timeouts.
- `tests/service-integration.test.ts` — webhook pipeline end-to-end, dedup, bundling, free-play rules, payouts, voids, tenant isolation, idempotency.
- `tests/routes.test.ts` — HTTP contract for every route: auth (session, key, origin), validation, status codes, CSV safety and headers, key rotation, pagination/filters, logs stats.

---

## Project structure

```
app/
  (app)/                 Authenticated pages: pos, webhooks, logs, judge, setup
  api/                   Route handlers (auth, webhooks, transactions, payouts, dashboard, export, logs, setup, games, stall, stalls, stream, health)
  login/ onboarding/     Auth & stall onboarding
  globals.css layout.tsx Wise-inspired theme tokens, primitives & fonts
src/
  components/            POS, Webhooks, Logs, Judge, Setup, AppShell and UI primitives (Modal, Toast, …)
  hooks/                 useStallLive (SSE + polling fallback), useOfflineQueue (idempotent retry queue)
  lib/                   UPI parser, money, summary, crypto, lock, api-helpers, DB layer (Kysely migrations/seeds)
  services/              auth, stalls, transactions, webhooks — all business rules & tenant scoping
scripts/                 db:migrate, db:seed
tests/                   Vitest suites
data/                    Local SQLite database (git-ignored)
DESIGN.md                StallSync design system (Wise-inspired, from VoltAgent/awesome-design-md)
```

---

## Operations

### Reset local demo data

Stop the dev server, delete the SQLite files, and start again (migrations and seed run automatically):

```powershell
# PowerShell (stop the dev server first!)
Remove-Item -Force data\stallsync.sqlite*
npm run dev
```

```bash
# macOS / Linux
rm -f data/stallsync.sqlite*
npm run dev
```

To keep the seeded stall and menu but remove all transactions, logs, payouts and voids, simply reset the database and set `SEED_DEMO_TRANSACTIONS=false`, or delete the database and keep the seed as-is. There is intentionally no "delete transaction" UI — history is append-only and corrections are soft voids.

### Rotating the webhook key

Use **Hooks → New key** (or `POST /api/setup`). Copy the fresh template into MacroDroid immediately; any alerts sent with the old key get `401 UNAUTHORIZED` and show in `/logs`.

### Offline register behavior

`/pos` keeps a local queue of pending sales when the network drops. Each queued sale keeps its `clientRequestId` and `clientCreatedAt`, shows an offline banner, retries with backoff / on reconnect, and the server deduplicates so a retry can never double-count. Keep the browser tab open while offline (queue lives in local storage for that browser profile).

### Security notes

- Owner sessions use random server-side tokens hashed in the database, HttpOnly/SameSite=Lax cookies, 30-day expiry; magic links are single-use, hashed and short-lived. Production cookies are `Secure` behind HTTPS.
- Webhook keys are 192-bit random values with a `pgw_live_` prefix; only a hash plus an AES-256-GCM encrypted copy (for the owner's `/webhooks` screen) are stored. Raw logs keep the notification title/text and parsed fields, not the key.
- All queries are parameterized through Kysely and every read/write is scoped by `stall_id`. Cookie-authenticated mutations require same-origin requests.
- Webhook ingestion is serialized per UTR via in-process keyed locks plus a Postgres transaction-scoped advisory lock, backstopped by DB transactions, a partial unique index on active UTRs, and unique `(stall_id, client_request_id)` — duplicate alerts and double-taps cannot double-count.
- CSV exports guard against formula injection; HTML rendering escapes user-controlled payers/notes via React.
- Set `ALLOW_DEMO_LOGIN=false` and `ALLOW_DEV_MAGIC_LINKS=false` in production, use strong `AUTH_SECRET` / `APP_ENCRYPTION_KEY`, and serve over HTTPS.

---

## Design system

StallSync's UI was redesigned from the Wise design language after comparing the 130+ `DESIGN.md` files in [`voltagent/awesome-design-md`](https://github.com/voltagent/awesome-design-md). The adaptation is documented in [`DESIGN.md`](./DESIGN.md): a single lime-green `#9fe870` action color on near-black `#0e0f0c` ink, sage `#e8ebe6` canvas, white 24px-rounded cards, Inter display/body at 800–900 weight, semantic money states (green = accepted/paid, amber = free play/cash/offline, red = voids/errors, blue = manual UPI) and a mobile-first register layout. Tokens and primitives live in `app/globals.css`; both fonts load through `next/font/google`.

---

Built for Panda Games · Kaleidoscope Winter Carnival. Currency: INR (₹).
