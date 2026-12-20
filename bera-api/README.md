# BERA API
APIs by Bera Tech (Bruce Bera). Music search/charts/home, synced lyrics, MP3 stream/download with cache, video search, AI chat, OCR — open without a key.

## Movie API — key only
Every `/api/movies/*` request requires a valid, active API key. There is no free/no-key movie access.
- Starter: KES 300/month, unlimited requests, 30 days
- Unlimited: KES 1,000/year, unlimited requests, 365 days

Get a key: https://bera-api.vercel.app/pricing
Send it as `x-api-key: BERA-XXXXXX` (or `Authorization: Bearer BERA-XXXXXX`, or `?api_key=BERA-XXXXXX`).
No/invalid/expired/revoked key returns HTTP 401. The website Try-it screens use an internal Test key (50 requests/day per IP, not for sale) injected server-side; a pasted Starter/Unlimited key overrides it. Check a key: `GET /api/keys/usage` with the key header. Plans: `GET /api/keys/plans`.
