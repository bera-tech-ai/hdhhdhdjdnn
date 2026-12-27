// Bera seg cache Worker (seg.beratech.loc.cc) — paste into Cloudflare
// dashboard Worker "bera-seg-cache" and Deploy.
// Primary origin is the Vercel API (session DB lives there); Termux
// seg-origin is only a fallback, so playback no longer dies when the
// phone process/tunnel drops. Segments cache by contentId/index.
const ORIGINS = [
  "https://hdhhdhdjdnn.vercel.app", // NOT api.beratech.loc.cc: same-zone Worker fetch -> 522
  "https://seg-origin.beratech.loc.cc",
];
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS" };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/healthz") return new Response("ok", { headers: cors });
    const m = url.pathname.match(/^\/seg\/([a-f0-9]{16,64})\/([a-f0-9]{36})\/(\d+|init)\.ts$/);
    if (!m || !["GET", "HEAD"].includes(request.method))
      return new Response("not found", { status: 404, headers: cors });
    const [, contentId, token, index] = m;
    const cacheKey = new Request(`https://seg-cache.internal/${contentId}/${index}.ts`);
    const cache = caches.default;
    let res = await cache.match(cacheKey);
    let status = "HIT";
    if (!res) {
      status = "MISS";
      let originRes = null;
      for (const origin of ORIGINS) {
        try {
          const r = await fetch(`${origin}/api/movies/hls-seg/${token}/${index}.ts`);
          if (r.ok) { originRes = r; break; }
        } catch (e) { /* try next origin */ }
      }
      if (!originRes) return new Response("segment unavailable", { status: 502, headers: cors });
      const headers = new Headers(originRes.headers);
      headers.set("Cache-Control", "public, max-age=86400, immutable");
      headers.delete("set-cookie");
      res = new Response(originRes.body, { status: 200, headers });
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
    }
    const out = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) out.set(k, v);
    out.set("X-Bera-Seg-Cache", status);
    out.set("Cache-Control", "public, max-age=86400, immutable");
    return new Response(request.method === "HEAD" ? null : res.body, { status: 200, headers: out });
  },
};
