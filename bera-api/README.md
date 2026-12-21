# BERA API
APIs by Bera Tech (Bruce Bera). Music search/charts/home, synced lyrics, MP3 stream/download with cache, video search, AI chat, OCR — open without a key.

## Movie API — key only
Every `/api/movies/*` request requires a valid, active API key. There is no free/no-key movie access.
- Starter: KES 200/month, unlimited requests, 30 days
- Unlimited: KES 1,000/year, unlimited requests, 365 days

Get a key: https://beratech.loc.cc/pricing
Send it as `x-api-key: BERA-XXXXXX` (or `Authorization: Bearer BERA-XXXXXX`, or `?api_key=BERA-XXXXXX`).
No/invalid/expired/revoked key returns HTTP 401. The website Try-it screens use an internal Test key (50 requests/day per IP, not for sale) injected server-side; a pasted Starter/Unlimited key overrides it. Check a key: `GET /api/keys/usage` with the key header. Plans: `GET /api/keys/plans`.

## Payments — Daraja direct (M-Pesa Till)
STK Push goes direct through Safaricom Daraja to the Bera Tech Till
(Buy Goods, `CustomerBuyGoodsOnline`) when configured; PayHero is only a
fallback when Daraja env is absent. Callback:
`POST /api/payments/daraja/callback`; status polling verifies by Daraja
STK query before issuing/extending a key.

Vercel env (Production, filled by owner only):
- `DARAJA_CONSUMER_KEY` (secret, required)
- `DARAJA_CONSUMER_SECRET` (secret, required)
- `DARAJA_PASSKEY` (secret, required)
- `DARAJA_SHORTCODE` (optional, default store/head-office number)
- `DARAJA_TILL_NUMBER` (optional, default Till number)


## Storage

Keys/users/orders use Postgres table `bera_kv` when `DATABASE_URL` is set in Vercel (Production); Blob is dual-read fallback and auto-migrates/backfills into Postgres. Without `DATABASE_URL`, Blob remains primary.
