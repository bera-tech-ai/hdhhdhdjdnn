// Bera seg Worker (seg.beratech.loc.cc) — paste into Cloudflare dashboard
// Worker "bera-seg-cache" and Deploy.
//
// Vercel bypass: playlist segment URLs carry the upstream segment URL
// (?u=base64url, HMAC-signed ?s=, expiry ?e=, referer ?r=, origin ?o=),
// so this Worker fetches segment bytes DIRECT from upstream and caches
// them — Vercel only serves the small playlist, never segment bytes,
// not even on cache MISS. Fallback origin (Vercel hls-seg) is used only
// if the signed upstream fetch fails or returns non-video.
// Secret: set Worker env SEG_SIGNING_SECRET = same value as Vercel env;
// default matches server.js default until then.
const FALLBACK_ORIGINS = [
  "https://hdhhdhdjdnn.vercel.app",
  "https://seg-origin.beratech.loc.cc",
];
const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
function b64urlDecode(x) {
  const s = String(x || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  return atob(s + pad);
}
async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function publicUpstream(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") ||
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h === "::1") return null;
  return u;
}
function stripSeg(buf) {
  const b = new Uint8Array(buf);
  if (b.length >= 400) {
    for (let i = 0; i < Math.min(2048, b.length - 376); i++) {
      if (b[i] === 0x47 && b[i + 188] === 0x47 && b[i + 376] === 0x47)
        return i > 0 ? b.subarray(i) : b;
    }
  }
  return b;
}
function isVideoSeg(b) {
  if (!b || b.length <= 100) return false;
  if (b[0] === 0x47) return true;
  const box = String.fromCharCode(b[4], b[5], b[6], b[7]);
  return ["ftyp", "styp", "moof", "mdat"].includes(box);
}

// Music audio (separate from movie seg chain above/below — seg logic
// untouched): /audio/<id>.mp3?u=base64url(JSON upstream urls)&n=name
// &dl=0|1&e=expiry&s=HMAC(['audio',id,dl,e,u,n]) — server.js redirects
// here so audio bytes flow upstream -> Cloudflare -> client, never Vercel.
async function handleAudio(request, env, ctx, url, cors) {
  const m = url.pathname.match(/^\/audio\/([A-Za-z0-9_-]{1,64})\.mp3$/);
  if (!m || !["GET", "HEAD"].includes(request.method))
    return new Response("not found", { status: 404, headers: cors });
  const id = m[1], q = url.searchParams;
  const e = +(q.get("e") || 0), dl = q.get("dl") === "1" ? "1" : "0";
  const secret = (env && (env.SEG_SIGNING_SECRET || env.SEG_TOKEN_SECRET)) || "bera-seg-v2";
  const expect = (await hmacHex(secret, ["audio", id, dl, e, q.get("u") || "", q.get("n") || ""].join("|"))).slice(0, 32);
  if (!e || Date.now() / 1000 > e || expect !== (q.get("s") || ""))
    return new Response("bad audio signature", { status: 403, headers: cors });
  let upstreams = [], name = id;
  try {
    upstreams = JSON.parse(b64urlDecode(q.get("u") || "")).map(publicUpstream).filter(Boolean);
    name = b64urlDecode(q.get("n") || "") || id;
  } catch (err) { upstreams = []; }
  if (!upstreams.length) return new Response("no upstream", { status: 502, headers: cors });
  name = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").slice(0, 120) || id;
  const disposition = `${dl === "1" ? "attachment" : "inline"}; filename="${name.replace(/[^\x20-\x7e]/g, "")}.mp3"; filename*=UTF-8''${encodeURIComponent(name + ".mp3")}`;
  const range = request.headers.get("Range");
  const cache = caches.default;
  const cacheKey = new Request(`https://audio-cache.internal/${id}.mp3`);
  const serve = (res, source) => {
    const out = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) out.set(k, v);
    out.set("Content-Type", "audio/mpeg");
    out.set("Content-Disposition", disposition);
    out.set("Accept-Ranges", "bytes");
    out.set("X-Bera-Source", "cloudflare");
    out.set("X-Bera-Audio-Source", source);
    out.set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Content-Disposition, X-Bera-Source, X-Bera-Audio-Source");
    return new Response(request.method === "HEAD" ? null : res.body, { status: res.status, headers: out });
  };
  if (!range && request.method === "GET") {
    const hit = await cache.match(cacheKey);
    if (hit) return serve(hit, "cloudflare-cache");
  }
  let lastErr = null;
  for (const up of upstreams) {
    try {
      const headers = { "user-agent": UA, accept: "audio/*,*/*" };
      if (range) headers.range = range;
      const r = await fetch(up.href, { headers, redirect: "follow", signal: AbortSignal.timeout(55000) });
      const ct = r.headers.get("content-type") || "";
      if ((!r.ok && r.status !== 206) || !(ct.includes("audio") || ct.includes("octet-stream"))) {
        lastErr = new Error("upstream " + r.status + " " + ct); continue;
      }
      const h = new Headers();
      for (const k of ["content-length", "content-range"]) if (r.headers.get(k)) h.set(k, r.headers.get(k));
      h.set("Cache-Control", "public, max-age=86400");
      const res = new Response(r.body, { status: r.status, headers: h });
      if (!range && request.method === "GET" && r.status === 200)
        ctx.waitUntil(cache.put(cacheKey, res.clone()));
      return serve(res, "cloudflare-upstream");
    } catch (err) { lastErr = err; }
  }
  return new Response("audio unavailable: " + (lastErr && lastErr.message || ""), { status: 502, headers: cors });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS" };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/healthz") return new Response("ok", { headers: cors });
    if (url.pathname.startsWith("/audio/")) return handleAudio(request, env, ctx, url, cors);
    const m = url.pathname.match(/^\/seg\/([a-f0-9]{16,64})\/([a-f0-9]{36})\/(\d+|init)\.ts$/);
    if (!m || !["GET", "HEAD"].includes(request.method))
      return new Response("not found", { status: 404, headers: cors });
    const [, contentId, token, index] = m;
    const q = url.searchParams;
    let upstream = null, referer = "", origin = "";
    if (q.get("u")) {
      const e = +(q.get("e") || 0);
      const secret = (env && (env.SEG_SIGNING_SECRET || env.SEG_TOKEN_SECRET)) || "bera-seg-v2";
      const expect = (await hmacHex(secret, ["v1", contentId, token, index, e, q.get("u"), q.get("r") || "", q.get("o") || ""].join("|"))).slice(0, 32);
      if (!e || Date.now() / 1000 > e || expect !== (q.get("s") || ""))
        return new Response("bad segment signature", { status: 403, headers: cors });
      try {
        upstream = publicUpstream(b64urlDecode(q.get("u")));
        referer = b64urlDecode(q.get("r") || "");
        origin = b64urlDecode(q.get("o") || "");
      } catch (err) { upstream = null; }
    }
    const cacheKey = new Request(`https://seg-cache.internal/${contentId}/${index}.ts`);
    const cache = caches.default;
    let res = await cache.match(cacheKey);
    let status = "HIT", source = "cache";
    if (!res) {
      status = "MISS";
      let body = null;
      if (upstream) {
        try {
          const headers = { "user-agent": UA, accept: "*/*" };
          if (referer) headers.referer = referer;
          if (origin) headers.origin = origin;
          const r = await fetch(upstream.href, { headers, signal: AbortSignal.timeout(20000) });
          if (r.ok) {
            const b = stripSeg(await r.arrayBuffer());
            if (isVideoSeg(b)) { body = b; source = "upstream"; }
          }
        } catch (err) {}
      }
      if (!body) {
        for (const o of FALLBACK_ORIGINS) {
          try {
            const r = await fetch(`${o}/api/movies/hls-seg/${token}/${index}.ts`);
            if (r.ok) {
              const b = stripSeg(await r.arrayBuffer());
              if (isVideoSeg(b)) { body = b; source = "fallback:" + new URL(o).hostname; break; }
            }
          } catch (err) {}
        }
      }
      if (!body) return new Response("segment unavailable", { status: 502, headers: cors });
      res = new Response(body, { status: 200, headers: { "Content-Type": body[0] === 0x47 ? "video/mp2t" : "video/mp4", "Cache-Control": "public, max-age=86400, immutable" } });
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
    }
    const out = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) out.set(k, v);
    out.set("X-Bera-Seg-Cache", status);
    out.set("X-Bera-Seg-Source", source);
    out.set("Cache-Control", "public, max-age=86400, immutable");
    return new Response(request.method === "HEAD" ? null : res.body, { status: 200, headers: out });
  },
};
