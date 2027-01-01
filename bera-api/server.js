const http=require('http'),fs=require('fs'),path=require('path');
let blob=null;try{if(process.env.BLOB_READ_WRITE_TOKEN)blob=require('@vercel/blob')}catch(e){}
const blobToken=()=>process.env.BLOB_READ_WRITE_TOKEN; // explicit static RW token: SDK private get() otherwise uses expiring OIDC -> 403
const enc=encodeURIComponent,cache=new Map();
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
const CSP="default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; media-src 'self' https: blob:; connect-src 'self' https://bera-api.vercel.app https://beratech.loc.cc https://api.beratech.loc.cc https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
function secHeaders(res){res.setHeader('content-security-policy',CSP);res.setHeader('x-content-type-options','nosniff');res.setHeader('x-frame-options','DENY');res.setHeader('referrer-policy','strict-origin-when-cross-origin');res.setHeader('permissions-policy','camera=(), microphone=(), geolocation=(), payment=()');res.setHeader('cross-origin-opener-policy','same-origin');res.setHeader('x-permitted-cross-domain-policies','none');if(process.env.VERCEL)res.setHeader('strict-transport-security','max-age=63072000; includeSubDomains; preload')}
function json(res,code,obj){secHeaders(res);const b=JSON.stringify({provider:'BERA TECH',creator:'Bruce Bera',success:code<400,...obj},null,2);res.writeHead(code,{'content-type':'application/json',...(res.__auth?{}:{'access-control-allow-origin':'*'}),'cache-control':(code<400&&!res.__auth)?'public, s-maxage=300':'private, no-store','vary':'x-api-key, authorization','access-control-expose-headers':'x-ratelimit-plan,x-ratelimit-limit,x-ratelimit-remaining,x-ratelimit-used,x-bera-pricing'});res.end(b)}
async function cached(key,ttl,fn){const c=cache.get(key);if(c&&Date.now()-c.t<ttl)return c.v;const v=await fn();cache.set(key,{t:Date.now(),v});return v}
async function innertube(endpoint,body,music=true){
 const host=music?'music.youtube.com':'www.youtube.com';
 const client=music?{clientName:'WEB_REMIX',clientVersion:'1.20241201.01.00'}:{clientName:'WEB',clientVersion:'2.20241201.00.00'};
 const r=await fetch(`https://${host}/youtubei/v1/${endpoint}?prettyPrint=false`,{method:'POST',headers:{'content-type':'application/json','user-agent':UA,'x-youtube-client-name':music?'67':'1','x-youtube-client-version':client.clientVersion,origin:`https://${host}`},body:JSON.stringify({context:{client:{...client,hl:'en',gl:'KE'}},...body}),signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw new Error('InnerTube HTTP '+r.status);return r.json();
}
function runs(x){if(!x)return'';if(x.simpleText)return x.simpleText;return(x.runs||[]).map(r=>r.text).join('')}
function thumb(x){const t=x?.thumbnail?.thumbnails||x?.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails||[];return t.length?t[t.length-1].url:''}
function navId(x){return x?.navigationEndpoint?.watchEndpoint?.videoId||x?.navigationEndpoint?.browseEndpoint?.browseId||x?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId||''}
function parseItems(data){
 const out=[],seen=new Set();
 (function walk(o){if(!o||typeof o!=='object')return;
  const li=o.musicResponsiveListItemRenderer,two=o.musicTwoRowItemRenderer,vid=o.videoRenderer;
  const it=li||two;
  if(it){const title=runs(it.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text)||runs(it.title);
   const sub=runs(it.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text)||runs(it.subtitle);
   const id=navId(it)||it.playlistItemData?.videoId||'';
   if(title&&!seen.has(title+id)){seen.add(title+id);out.push({id,videoId:/^[A-Za-z0-9_-]{11}$/.test(id)?id:undefined,browseId:id&&!/^[A-Za-z0-9_-]{11}$/.test(id)?id:undefined,title,subtitle:sub,thumbnail:thumb(it)})}}
  if(vid?.videoId&&!seen.has(vid.videoId)){seen.add(vid.videoId);out.push({id:vid.videoId,videoId:vid.videoId,title:runs(vid.title),subtitle:runs(vid.ownerText)+' • '+(vid.lengthText?.simpleText||''),thumbnail:thumb(vid)})}
  const pp=o.playlistPanelVideoRenderer;if(pp?.videoId&&!seen.has(pp.videoId)){seen.add(pp.videoId);out.push({id:pp.videoId,videoId:pp.videoId,title:runs(pp.title),subtitle:runs(pp.longBylineText),thumbnail:thumb(pp)})}
  const nb=o.musicNavigationButtonRenderer;if(nb){const t=runs(nb.buttonText),id=nb.clickCommand?.browseEndpoint?.browseId||'';if(t&&!seen.has(t+id)){seen.add(t+id);out.push({id,browseId:id,title:t,subtitle:'',thumbnail:''})}}
  for(const v of Object.values(o))walk(v)})(data);
 return out;
}
function shelves(data){const out=[];(function walk(o){if(!o||typeof o!=='object')return;
 const c=o.musicCarouselShelfRenderer;if(c){out.push({title:runs(c.header?.musicCarouselShelfBasicHeaderRenderer?.title),items:parseItems(c.contents||[])})}
 for(const v of Object.values(o))walk(v)})(data);return out.filter(s=>s.items.length)}
async function browse(id){return cached('b:'+id,600000,()=>innertube('browse',{browseId:id}))}

async function videoMeta(id){
 return cached('meta:'+id,86400000,async()=>{
  try{const d=await innertube('next',{videoId:id});let found=null;
   (function w(o){if(!o||typeof o!=='object'||found)return;const v=o.playlistPanelVideoRenderer;
    if(v&&(v.selected||v.navigationEndpoint?.watchEndpoint?.videoId===id))found=v;
    for(const x of Object.values(o))w(x)})(d);
   if(found)return{title:runs(found.title),artist:runs(found.longBylineText).split('•')[0].trim()}}catch(e){}
  try{const d=await innertube('player',{videoId:id},false);const v=d.videoDetails||{};
   if(v.title)return{title:v.title,artist:(v.author||'').replace(/ - Topic$/,'')}}catch(e){}
  return{title:'',artist:''};
 });
}
function safeName(x){return String(x||'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'').replace(/\s+/g,' ').trim().slice(0,120)}
async function fileName(id,title,artist){
 if(title)return safeName(artist?artist+' - '+title:title);
 const m=await videoMeta(id);
 const name=safeName((artist||m.artist)?(artist||m.artist)+' - '+m.title:m.title);
 return name||id;
}
// Music audio via Cloudflare: when SEG_BASE is set (Vercel), never proxy
// audio bytes through this instance. Redirect to the seg Worker /audio
// route with HMAC-signed upstream converter URLs; the Worker fetches
// upstream direct and streams/caches — audio bytes bypass Vercel, same
// as movie segments. Movie seg chain untouched.
function audioWorkerUrl(id,upstreamUrls,download,fname){
 const b64=x=>Buffer.from(String(x||''),'utf8').toString('base64url');
 const u=b64(JSON.stringify(upstreamUrls)),n=b64(fname),dl=download?'1':'0';
 const e=Math.floor(Date.now()/1000)+1800;
 const secret=process.env.SEG_SIGNING_SECRET||process.env.SEG_TOKEN_SECRET||'bera-seg-v2';
 const sig=bcrypto.createHmac('sha256',secret).update(['audio',id,dl,e,u,n].join('|')).digest('hex').slice(0,32);
 return `${SEG_BASE}/audio/${enc(id)}.mp3?u=${u}&n=${n}&dl=${dl}&e=${e}&s=${sig}`;
}
async function streamAudio(req,res,id,download,title,artist){
 if(SEG_BASE){
  const fname=(download||title)?await fileName(id,title,artist):id;
  const urls=[`https://ytm.xcasper.tech/api/s4/${enc(id)}`,`https://ytv.xcasper.tech/api/s4/${enc(id)}`,`https://ytv.xcasper.tech/api/download/${enc(id)}?format=mp3&bitrate=128`];
  res.writeHead(302,{location:audioWorkerUrl(id,urls,download,fname),'x-bera-source':'cloudflare','cache-control':'private, no-store','access-control-allow-origin':'*'});
  return res.end();
 }
 if(NO_MEDIA_PROXY){res.writeHead(503,{'content-type':'application/json','access-control-allow-origin':'*'});return res.end(JSON.stringify({error:'music streaming proxy disabled on this host'}))}
 // Inline play with no title: skip metadata lookup so first byte is not delayed.
 const fname=(download||title)?await fileName(id,title,artist):id;
 const disposition=`${download?'attachment':'inline'}; filename="${fname}.mp3"; filename*=UTF-8''${enc(fname+'.mp3')}`;
 // Primary: Bera Songs fast cached endpoint (measured 2026-12-22: cached ~1.0s
 // TTFB vs ~10.7s reconverting; cold also faster on average). It converts once
 // and caches, so repeat plays/seeks are instant. Range is forwarded for seek.
 try{
  const ac=new AbortController();const timer=setTimeout(()=>ac.abort(),55000);let r;
  try{r=await fetch(`https://bera-songs.vercel.app/api/${download?'download':'stream'}/${enc(id)}`,{headers:{'user-agent':UA,...(req.headers.range?{range:req.headers.range}:{})},signal:ac.signal})}
  finally{clearTimeout(timer)}
  if((r.ok||r.status===206)&&(r.headers.get('content-type')||'').includes('audio')){
   res.writeHead(r.status===206?206:200,{'content-type':r.headers.get('content-type')||'audio/mpeg','accept-ranges':'bytes','x-bera-cache':r.headers.get('x-bera-cache')||'bera-songs','x-bera-source':r.headers.get('x-bera-source')||'bera-songs','access-control-allow-origin':'*','access-control-expose-headers':'content-length,content-range,content-disposition,x-bera-cache,x-bera-source',...(r.headers.get('content-length')?{'content-length':r.headers.get('content-length')}:{}),...(r.headers.get('content-range')?{'content-range':r.headers.get('content-range')}:{}),'content-disposition':disposition});
   for await(const ch of r.body)res.write(ch);return res.end()}
 }catch(e){}
 // Fallback only if Bera Songs is unavailable: race converters directly.
 const urls=[`https://ytm.xcasper.tech/api/s4/${enc(id)}`,`https://ytv.xcasper.tech/api/s4/${enc(id)}`,`https://ytv.xcasper.tech/api/download/${enc(id)}?format=mp3&bitrate=128`];
 const tries=urls.map(u=>fetch(u,{headers:{'user-agent':UA},signal:AbortSignal.timeout(55000)}).then(r=>{if(!r.ok||!(r.headers.get('content-type')||'').includes('audio'))throw new Error('converter '+r.status);return r}));
 let r;try{r=await Promise.any(tries)}catch(e){return json(res,502,{error:'All converters failed, retry'})}
 res.writeHead(200,{'content-type':'audio/mpeg','accept-ranges':'bytes','x-bera-cache':'miss','x-bera-source':'converter-fallback','access-control-allow-origin':'*','content-disposition':disposition});
 for await(const ch of r.body)res.write(ch);res.end();
}

const bcrypto=require('crypto');
// Vercel bandwidth guard: when SEG_BASE is set (e.g. https://seg.beratech.loc.cc)
// playlists point segment URLs at the Cloudflare seg Worker, and this instance
// refuses to serve segment bytes itself. Worker origin must be an instance
// WITHOUT SEG_BASE (Termux/VPS) sharing the same DATABASE_URL (segment
// sessions live in Postgres KV), e.g. https://seg-origin.beratech.loc.cc.
const SEG_BASE=(process.env.SEG_BASE||'').replace(/\/+$/,'');
const NO_MEDIA_PROXY=process.env.BERA_NO_MEDIA_PROXY==='1'||!!SEG_BASE;
function segUrl(token,idx,contentId){return SEG_BASE?`${SEG_BASE}/seg/${contentId}/${token}/${idx}.ts`:`/api/movies/hls-seg/${token}/${idx}.ts`}
// Vercel bypass: playlist embeds each upstream segment URL (base64url) +
// referer/origin, HMAC-signed, so the seg Worker fetches upstream DIRECT
// and caches — segment bytes never touch Vercel, not even on cache MISS.
// Worker falls back to the Vercel hls-seg origin only if upstream fails.
// Secret: set SEG_SIGNING_SECRET to the same value on Vercel + Worker env;
// default keeps current deploys working until then.
function segDirectUrl(token,idx,contentId,upstream,headers){
 if(!SEG_BASE||!upstream)return segUrl(token,idx,contentId);
 const b64=x=>Buffer.from(String(x||''),'utf8').toString('base64url');
 const u=b64(upstream),r=b64(headers&&headers.referer),o=b64(headers&&headers.origin);
 const e=Math.floor(Date.now()/1000)+1800;
 const secret=process.env.SEG_SIGNING_SECRET||process.env.SEG_TOKEN_SECRET||'bera-seg-v2';
 const sig=bcrypto.createHmac('sha256',secret).update(['v1',contentId,token,idx,e,u,r,o].join('|')).digest('hex').slice(0,32);
 return `${SEG_BASE}/seg/${contentId}/${token}/${idx}.ts?u=${u}&r=${r}&o=${o}&e=${e}&s=${sig}`;
}
// Self-contained segment token (18 bytes = 36 hex, same shape as before):
// playlist minted on Vercel, segments served by seg-origin (Termux) whose
// DATABASE_URL may differ, so DB session lookup can miss. Token encodes
// tmdbId/season/episode/quality/type/expiry; seg-origin re-resolves upstream
// and caches in memory. HMAC secret must match on both hosts if set.
function segTokenSecret(){return process.env.SEG_TOKEN_SECRET||'bera-seg-v2'}
function makeSegToken(r,quality,cid,hasInit){
 const b=Buffer.alloc(18);b[0]=0xb2;b[1]=(r.type==='tv'?1:0)|(hasInit?2:0);
 b.writeUInt32BE((+cid||+r.tmdbId||0)>>>0,2);b[6]=Math.min(255,r.se||0);
 b.writeUInt16BE(Math.min(65535,r.ep||0),7);b.writeUInt16BE(Math.min(65535,parseInt(quality)||360),9);
 b.writeUInt32BE(Math.floor((Date.now()+1800000)/1000),11);
 const sig=bcrypto.createHmac('sha256',segTokenSecret()).update(b.subarray(0,15)).digest();
 sig.copy(b,15,0,3);return b.toString('hex')}
function parseSegToken(token){
 try{const b=Buffer.from(token,'hex');if(b.length!==18||b[0]!==0xb2)return null;
 const sig=bcrypto.createHmac('sha256',segTokenSecret()).update(b.subarray(0,15)).digest();
 if(!bcrypto.timingSafeEqual(sig.subarray(0,3),b.subarray(15,18)))return null;
 const exp=b.readUInt32BE(11)*1000;if(Date.now()>exp)return null;
 return{type:(b[1]&1)?'tv':'movie',hasInit:!!(b[1]&2),tmdbId:b.readUInt32BE(2),se:b[6],ep:b.readUInt16BE(7),quality:b.readUInt16BE(9),exp}}catch(e){return null}}
const segSessCache=new Map();const segResolveInflight=new Map();
async function getJson(url,opts={}){const r=await fetch(url,{headers:{'user-agent':UA,accept:'application/json',...(opts.headers||{})},signal:AbortSignal.timeout(opts.timeout||20000),method:opts.method||'GET',body:opts.body});const t=await r.text();let d;try{d=JSON.parse(t)}catch(e){d={raw:t.slice(0,500)}}if(!r.ok)throw new Error('upstream HTTP '+r.status+' '+String(d.error||d.message||'').slice(0,120));return d}
function assertPublicUrl(url){let u;try{u=new URL(url)}catch(e){throw new Error('bad upstream url')}
 if(u.protocol!=='https:'&&u.protocol!=='http:')throw new Error('bad upstream url');
 const h=u.hostname.toLowerCase();
 if(h==='localhost'||h.endsWith('.local')||h.endsWith('.internal')||/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h)||/^172\.(1[6-9]|2\d|3[01])\./.test(h)||h==='::1'||h.startsWith('fc')||h.startsWith('fd')||h.startsWith('fe80'))throw new Error('blocked upstream host');
 return u}
async function proxyBinary(res,url,ctype,filename,opts={}){assertPublicUrl(url);const ac=new AbortController();const timer=setTimeout(()=>ac.abort(),opts.timeout||55000);let r;try{r=await fetch(url,{redirect:'follow',headers:{'user-agent':UA,...(opts.headers||{}),...(opts.referer?{referer:opts.referer}:{}),...(opts.range?{range:opts.range}:{})},signal:ac.signal})}finally{clearTimeout(timer)}if(!r.ok&&r.status!==206)throw new Error('upstream HTTP '+r.status);res.writeHead(r.status===206?206:200,{'content-type':ctype||r.headers.get('content-type')||'application/octet-stream','access-control-allow-origin':'*','cache-control':'private, no-store','accept-ranges':'bytes',...(r.headers.get('content-length')?{'content-length':r.headers.get('content-length')}:{}),...(r.headers.get('content-range')?{'content-range':r.headers.get('content-range')}:{}),...(filename?{'content-disposition':`${opts.inline?'inline':'attachment'}; filename="${filename.replace(/[^\x20-\x7e]/g,'')}"; filename*=UTF-8''${enc(filename)}`}:{})});for await(const ch of r.body)res.write(ch);res.end()}
function stripTags(x){return String(x||'').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").trim()}

// ---- Bera API keys: short BERA-XXXXXX, M-Pesa (Daraja direct, PayHero fallback), quota gate ----
// crypto already required above
const PLANS={
 starter:{id:'starter',name:'Starter',price:200,priceUsd:1.6,days:30,quotaPerDay:0,unlimited:true,label:'Unlimited requests for 30 days'},
 unlimited:{id:'unlimited',name:'Unlimited',price:1000,priceUsd:7.8,days:365,quotaPerDay:0,unlimited:true,label:'Unlimited requests for 365 days'}
};
// Internal only — never listed on /pricing or /api/keys/plans, never for sale.
const TEST_PLAN={id:'test',name:'Test key',price:0,days:365,quotaPerDay:100,unlimited:false,internal:true,label:'Test key · 100 requests/day per IP'};
const ALL_PLANS={...PLANS,test:TEST_PLAN};
// Test-key daily limit: admin-editable (Admin -> Export & status -> Test key
// limit), stored in KV admin/test-key-settings.json, default 100/day. Applies
// to the site test key (per IP) and every claimed/issued test-plan key,
// overriding the quota stored on old test records. Paid plans unaffected.
let testLimitCache=TEST_PLAN.quotaPerDay,testLimitAt=0;
async function loadTestLimit(force){
 if(!force&&Date.now()-testLimitAt<15000)return testLimitCache;
 const saved=storageReady()?await blobGetJson('admin/test-key-settings.json'):null;
 const n=saved?Math.floor(+saved.dailyLimit):NaN;
 if(n>=1&&n<=1000000)testLimitCache=n;
 testLimitAt=Date.now();return testLimitCache}
async function saveTestLimit(n){testLimitCache=n;testLimitAt=Date.now();
 if(storageReady())await blobPutJson('admin/test-key-settings.json',{dailyLimit:n,updatedAt:new Date().toISOString()})}
function effectiveQuota(rec){if(rec&&rec.plan==='test')return testLimitCache;if(rec&&rec.quotaPerDay>0)return rec.quotaPerDay;const p=ALL_PLANS[rec&&rec.plan];return p?p.quotaPerDay:((rec&&rec.quotaPerDay)||0)}
function isRealPaidOrder(o){return !!(o&&PLANS[o.plan]&&/^BERA-(STARTER|UNLIMITED)-/.test(String(o.ref||''))&&(o.payhero===true||o.paid===true||o.paidAt))}
function orderKind(o){if(isRealPaidOrder(o))return 'paid';if(o&&(o.plan==='test'||/^TEST/.test(String(o.ref||''))))return 'test';return 'manual'}
const KEY_ALPHA='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const usage=new Map(),orders=new Map(),keyCache=new Map();
function newKey(){let s='';const b=bcrypto.randomBytes(6);for(let i=0;i<6;i++)s+=KEY_ALPHA[b[i]%KEY_ALPHA.length];return 'BERA-'+s}
function keyHash(k){return bcrypto.createHash('sha256').update(String(k).trim().toUpperCase()).digest('hex')}
function encSecrets(){return [...new Set([process.env.BERA_DATA_KEY,process.env.BLOB_READ_WRITE_TOKEN,process.env.DATABASE_URL,process.env.POSTGRES_URL,process.env.NEON_DATABASE_URL].filter(Boolean))]}
function blobEncKey(){const sec=encSecrets()[0]||'';return sec?bcrypto.createHash('sha256').update('bera-data:'+sec).digest():null}
function isEncField(v){return typeof v==='string'&&v.startsWith('enc:v1:')}
function encField(v){if(isEncField(v))return v;const k=blobEncKey();if(!k||typeof v!=='string'||!v)return v;const iv=bcrypto.randomBytes(12),c=bcrypto.createCipheriv('aes-256-gcm',k,iv);const ct=Buffer.concat([c.update(v,'utf8'),c.final()]);return 'enc:v1:'+iv.toString('base64')+':'+c.getAuthTag().toString('base64')+':'+ct.toString('base64')}
// Try every configured secret: records encrypted before a DATABASE_URL/token
// change stay readable while the old value exists under another env name.
function decField(v){if(!isEncField(v))return v;const[, ,iv,tag,ct]=v.split(':');
 for(const sec of encSecrets()){try{const k=bcrypto.createHash('sha256').update('bera-data:'+sec).digest();
  const d=bcrypto.createDecipheriv('aes-256-gcm',k,Buffer.from(iv,'base64'));d.setAuthTag(Buffer.from(tag,'base64'));
  return Buffer.concat([d.update(Buffer.from(ct,'base64')),d.final()]).toString('utf8')}catch(e){}}
 return v}
// A stored key is only displayable when it decrypted to a real BERA- key;
// otherwise show a mask, never the raw enc:v1 ciphertext.
function readableKey(k){return typeof k==='string'&&/^BERA-[A-Z2-9]{6}$/.test(k)?k:null}
function displayKey(k){return readableKey(k)||'BERA-••••••'}
function recHash(rec){if(rec&&/^[a-f0-9]{64}$/.test(rec._hash||''))return rec._hash;const rk=readableKey(rec&&rec.key);return rk?keyHash(rk):null}
function keyPath(rec){const h=recHash(rec);return h?'keys/'+h+'.json':null}
async function blobGetJsonRaw(p){if(!blob)return null;try{let t=null;try{const r=await blob.get(p,{access:'private',useCache:false,token:blobToken()});if(r&&r.stream)t=await new Response(r.stream).text()}catch(e){console.error('blobGet',p,e.message)}
 if(t===null){const l=await blob.list({prefix:p,limit:10,token:blobToken()});const b=(l.blobs||[]).find(x=>x.pathname===p);if(!b)return null;const r=await fetch(b.downloadUrl||b.url,{headers:{authorization:'Bearer '+blobToken()}});if(!r.ok)throw new Error('blob fetch '+r.status);t=await r.text()}
 const o=JSON.parse(t);if(o&&typeof o==='object'&&o.key)o.key=decField(o.key);return o}catch(e){console.error('blobGetFallback',p,e.message);return null}}
async function blobPutJsonRaw(p,obj){if(!blob)throw new Error('key storage not connected');let out=obj;if(obj&&typeof obj==='object'&&!Array.isArray(obj)&&obj.key&&/^(keys|orders|manual)\//.test(p))out={...obj,key:encField(obj.key)};await blob.put(p,JSON.stringify(out),{access:'private',contentType:'application/json',addRandomSuffix:false,allowOverwrite:true,token:blobToken()})}

// ---- Storage: Postgres KV primary (DATABASE_URL), Blob dual-read fallback ----
// Blob Hobby advanced-ops limit exceeded 2026-12-21 (403 private gets, resumes
// 2027-01-20), so keys/users/orders move to Postgres table bera_kv.
// Reads: cache -> Postgres -> Blob (backfilled). Writes: Postgres if configured.
// Set DATABASE_URL in Vercel project bera-api, Production.
let pgPool=null,pgReady=null;
function dbUrl(){return process.env.DATABASE_URL||process.env.POSTGRES_URL||process.env.NEON_DATABASE_URL||''}
function storageReady(){return !!(dbUrl()||blob)}
function pg(){if(!dbUrl())return null;if(!pgPool){const {Pool}=require('pg');const u=dbUrl();
 pgPool=new Pool({connectionString:u,max:2,idleTimeoutMillis:10000,connectionTimeoutMillis:8000,
  ssl:/localhost|127\.0\.0\.1/.test(u)?false:{rejectUnauthorized:false}});pgPool.on('error',e=>console.error('pgPool',e.message))}return pgPool}
async function pgInit(){const pool=pg();if(!pool)return false;
 if(!pgReady)pgReady=(async()=>{await pool.query('CREATE TABLE IF NOT EXISTS bera_kv (key text PRIMARY KEY, value jsonb NOT NULL, updated timestamptz NOT NULL DEFAULT now())');
  migrateBlobToPg().catch(e=>console.error('blobMigrate',e.message));return true})()
  .catch(e=>{pgReady=null;console.error('pgInit',e.message);throw e});
 return pgReady}
const kvCache=new Map();
function kvClone(v){return v==null?v:JSON.parse(JSON.stringify(v))}
function storedForm(p,obj){let out=obj;if(obj&&typeof obj==='object'&&!Array.isArray(obj)){out={...obj};delete out._path;delete out._hash;if(out.key&&/^(keys|orders|manual)\//.test(p))out.key=encField(out.key)}return out}
async function kvGetRaw(p){
 const c=kvCache.get(p);if(c&&Date.now()-c.t<30000)return kvClone(c.v);
 let v=null,found=false;
 if(dbUrl()){try{await pgInit();const r=await pg().query('SELECT value FROM bera_kv WHERE key=$1',[p]);
   if(r.rows[0]){v=r.rows[0].value;found=true}}catch(e){console.error('kvGet',p,e.message)}}
 if(!found&&blob){const b=await blobGetJsonRaw(p);
   if(b!=null){v=storedForm(p,b);found=true;
    if(dbUrl()){try{await pgInit();await pg().query('INSERT INTO bera_kv(key,value,updated) VALUES($1,$2,now()) ON CONFLICT(key) DO NOTHING',[p,JSON.stringify(v)])}catch(e){console.error('kvBackfill',p,e.message)}}}}
 if(found)kvCache.set(p,{t:Date.now(),v:kvClone(v)});else kvCache.delete(p);
 return found?kvClone(v):null}
async function blobGetJson(p){const o=await kvGetRaw(p);
 if(o&&typeof o==='object'){if(o.key)o.key=decField(o.key);const m=String(p).match(/^keys\/([a-f0-9]{64})\.json$/);if(m)o._hash=m[1]}return o}
async function blobPutJson(p,obj){if(!p)throw new Error('record path unknown');const out=storedForm(p,obj);
 if(dbUrl()){await pgInit();await pg().query('INSERT INTO bera_kv(key,value,updated) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated=now()',[p,JSON.stringify(out)]);
  kvCache.set(p,{t:Date.now(),v:kvClone(out)});return}
 await blobPutJsonRaw(p,obj);kvCache.set(p,{t:Date.now(),v:kvClone(out)})}
async function kvDel(p){kvCache.delete(p);
 if(dbUrl()){try{await pgInit();await pg().query('DELETE FROM bera_kv WHERE key=$1',[p])}catch(e){console.error('kvDel',p,e.message)}}
 if(blob){try{await blob.del(p,{token:blobToken()})}catch(e){}}}
async function migrateBlobToPg(){if(!dbUrl()||!blob)return;
 const marker=await kvGetRaw('meta/blob-migrated.json').catch(()=>null);
 if(marker&&marker.done)return;
 if(marker&&marker.at&&Date.now()-Date.parse(marker.at)<864e5)return;
 let ok=0,fail=0,cursor;
 do{const l=await blob.list({limit:500,cursor,token:blobToken()});cursor=l.cursor;
  for(const b of l.blobs){if(!b.pathname.endsWith('.json'))continue;
   if(await kvGetRaw(b.pathname).catch(()=>null)){ok++;continue}
   const v=await blobGetJsonRaw(b.pathname);
   if(v==null){fail++;continue}
   try{await blobPutJson(b.pathname,v);ok++}catch(e){fail++}}
 }while(cursor);
 console.error('blobMigrate ok',ok,'fail',fail);
 await blobPutJson('meta/blob-migrated.json',{done:fail===0,ok,fail,at:new Date().toISOString()})}
async function storageStatus(){let pgOk=false,blobOk=false;
 if(dbUrl()){try{await pgInit();await pg().query('SELECT 1 FROM bera_kv LIMIT 1');pgOk=true}catch(e){console.error('pgStatus',e.message)}}
 else if(blob){try{const l=await blob.list({prefix:'keys/',limit:1,token:blobToken()});
   if(l.blobs[0]){const g=await blobGetJsonRaw(l.blobs[0].pathname);if(!g)throw new Error('blob get empty')}blobOk=true}catch(e){console.error('blobStatus',e.message)}}
 return{provider:dbUrl()?'postgres':'blob',postgres:{configured:!!dbUrl(),ok:pgOk},blobConfigured:!!blob,blobOk,ok:dbUrl()?pgOk:blobOk,
  ...(dbUrl()?{}:{note:'Set DATABASE_URL (Postgres) in Vercel bera-api Production to move keys off Blob'})}}

async function issueKey(plan,phone,ref,opts={}){
 for(let i=0;i<5;i++){const key=opts.key||newKey(),h=keyHash(key);
  if(await blobGetJson('keys/'+h+'.json')){if(opts.key)throw new Error('key already exists');continue}
  const rec={key,plan,phone,ref,createdAt:new Date().toISOString(),expiresAt:opts.expiresAt||new Date(Date.now()+ALL_PLANS[plan].days*864e5).toISOString(),quotaPerDay:opts.quotaPerDay!==undefined?opts.quotaPerDay:ALL_PLANS[plan].quotaPerDay,...(plan==='test'?{label:'Test key'}:{}),...(opts.paid?{}:{manual:true}),...(opts.extra||{})};
  await blobPutJson('keys/'+h+'.json',rec);
  if(opts.paid)await blobPutJson('orders/'+ref+'.json',{ref,plan,phone,key,paid:true,provider:opts.provider||'payhero',...(opts.provider==='daraja'?{daraja:true}:opts.provider==='paystack'?{paystack:true}:{payhero:true}),amount:PLANS[plan].price,paidAt:rec.createdAt});
  else await blobPutJson('manual/'+ref+'.json',{ref,plan,phone,key,amount:0,kind:opts.kind||(plan==='test'?'test':'manual'),createdAt:rec.createdAt,...(opts.extra&&opts.extra.gift?{gift:true,giftId:opts.extra.giftId,email:opts.extra.email,expiresAt:rec.expiresAt}:{})});
  return rec}
 throw new Error('could not issue key, retry')}
// The site test key lives only in server env BERA_TEST_KEY; its record (hash-named
// blob, plan 'test') is created on first use so it shows in admin and can be
// revoked there. A revoked record is never resurrected.
async function ensureTestKeyRecord(k){
 const env=await siteTestKey();
 if(!env||String(k||'').trim().toUpperCase()!==env)return null;
 let rec=await blobGetJson('keys/'+keyHash(env)+'.json');
 if(!rec){try{rec=await issueKey('test','TEST','TEST-KEY',{key:env})}catch(e){rec=await blobGetJson('keys/'+keyHash(env)+'.json')}
  if(!rec&&!storageReady())rec={key:env,plan:'test',label:'Test key',expiresAt:new Date(Date.now()+365*864e5).toISOString(),quotaPerDay:TEST_PLAN.quotaPerDay}}
 if(rec)keyCache.set(env,{t:Date.now(),v:rec});
 return rec}
let siteTestKeyCache='',siteTestKeyAt=0;
// Site test key: env BERA_TEST_KEY if set, else auto-provisioned once and
// stored encrypted in DB (admin/site-test-key.json) so guest Try-it works
// after host/DB moves without manual env setup. Never exposed to clients:
// Try-it injects it server-side and quota is per-IP.
async function siteTestKey(){
 const env=String(process.env.BERA_TEST_KEY||'').trim().toUpperCase();
 if(env)return env;
 if(siteTestKeyCache&&Date.now()-siteTestKeyAt<60000)return siteTestKeyCache;
 if(!storageReady())return '';
 try{
  const saved=await blobGetJson('admin/site-test-key.json');
  let k=saved?String(decField(saved.key||'')||'').trim().toUpperCase():'';
  if(k&&/^BERA-[A-Z2-9]{6}$/.test(k)){
   const rec=await blobGetJson('keys/'+keyHash(k)+'.json');
   if(rec&&rec.revoked){siteTestKeyCache='';siteTestKeyAt=Date.now();return ''} // admin revoked: do not resurrect
   if(!rec||Date.now()>Date.parse(rec.expiresAt)){k=''} // record gone/expired: re-provision below
  }else k='';
  if(!k){
   const rec=await issueKey('test','TEST','TEST-KEY');
   k=rec.key;
   await blobPutJson('admin/site-test-key.json',{key:encField(k),createdAt:new Date().toISOString()});
  }
  siteTestKeyCache=k;siteTestKeyAt=Date.now();return k;
 }catch(e){console.error('siteTestKey',e.message);return ''}}
async function lookupKeyOrTest(k){return (await lookupKey(k))||(await ensureTestKeyRecord(k))}
async function lookupKey(k){
 const key=String(k||'').trim().toUpperCase();if(!/^BERA-[A-Z2-9]{6}$/.test(key))return null;
 const c=keyCache.get(key);if(c&&Date.now()-c.t<60000)return c.v;
 const rec=await blobGetJson('keys/'+keyHash(key)+'.json');
 if(rec&&isEncField(rec.key))rec.key=key; // hash matched: presented key IS the plaintext
 keyCache.set(key,{t:Date.now(),v:rec});return rec}
function today(){return new Date().toISOString().slice(0,10)}
function peekUsage(id){return usage.get(id+':'+today())||0}
function countUsage(id,quota){
 const k=id+':'+today(),n=(usage.get(k)||0)+1;usage.set(k,n);
 return{used:n,quota:quota||null,remaining:quota?Math.max(0,quota-n):null,ok:!quota||n<=quota}}
function payheroConfigured(){return !!(cred('payheroUsername')&&cred('payheroPassword')&&cred('payheroChannelId'))}
function payheroAuth(){return 'Basic '+Buffer.from(cred('payheroUsername')+':'+cred('payheroPassword')).toString('base64')}
// ---- Paystack card payments (foreign buyers; hosted checkout, KES charge,
// international card issuer converts to buyer's currency) ----
function paystackConfigured(){return !!cred('paystackSecretKey')}
async function paystackApi(path,opts={}){
 const r=await fetch('https://api.paystack.co'+path,{method:opts.method||'GET',
  headers:{authorization:'Bearer '+cred('paystackSecretKey'),'content-type':'application/json'},
  ...(opts.body?{body:JSON.stringify(opts.body)}:{}),signal:AbortSignal.timeout(30000)});
 const d=await r.json().catch(()=>({}));return{ok:r.ok,status:r.status,data:d}}
// ---- Safaricom Daraja direct (primary when configured; PayHero fallback) ----
// Secrets come only from Vercel env, filled by Bera himself. Shortcode/till are
// public payment identifiers with safe defaults; env can override them.
function darajaConfigured(){const d=darajaCache;return d?!!(d.consumerKey&&d.consumerSecret&&d.passkey):!!(process.env.DARAJA_CONSUMER_KEY&&process.env.DARAJA_CONSUMER_SECRET&&process.env.DARAJA_PASSKEY)}
function paymentProvider(){return darajaConfigured()?'daraja':(payheroConfigured()?'payhero':null)}
function paymentsConfigured(){return !!paymentProvider()}
function darajaShortcode(){return String(darajaCache?.shortcode||process.env.DARAJA_SHORTCODE||'8727875')}
function darajaTill(){return String(darajaCache?.till||process.env.DARAJA_TILL_NUMBER||'6520888')}
function darajaBase(){return String(process.env.DARAJA_BASE_URL||'https://api.safaricom.co.ke').replace(/\/$/,'')}
function darajaTimestamp(){return new Date(Date.now()+3*3600e3).toISOString().replace(/[-:T.Z]/g,'').slice(0,14)} // EAT YYYYMMDDHHmmss
function darajaPassword(ts){return Buffer.from(darajaShortcode()+(darajaCache?.passkey||process.env.DARAJA_PASSKEY)+ts).toString('base64')}
// Daraja AccountReference is max 12 chars, so the prompt shows a short form of
// the order ref; the full ref stays internal and in the callback mapping.
function darajaAccountRef(ref){return ('BERA'+String(ref).replace(/[^A-Z0-9]/gi,'').slice(-8)).toUpperCase()}
// DB-stored Daraja credentials for Bera API. KV key: admin/daraja-settings.json
// Secrets AES-256-GCM encrypted via existing encField/decField (BERA_DATA_KEY
// or DATABASE_URL derivation). Env is bootstrap/fallback only.
let darajaCache=null,darajaCacheAt=0;
async function loadDarajaSettings(force){
 if(!force&&darajaCache&&Date.now()-darajaCacheAt<15000)return darajaCache;
 const saved=storageReady()?await blobGetJson('admin/daraja-settings.json'):null;
 const d=saved&&typeof saved==='object'?saved:{};
 darajaCache={
  consumerKey:decField(d.consumerKey||'')||process.env.DARAJA_CONSUMER_KEY||'',
  consumerSecret:decField(d.consumerSecret||'')||process.env.DARAJA_CONSUMER_SECRET||'',
  passkey:decField(d.passkey||'')||process.env.DARAJA_PASSKEY||'',
  shortcode:String(d.shortcode||process.env.DARAJA_SHORTCODE||'8727875'),
  till:String(d.till||process.env.DARAJA_TILL_NUMBER||'6520888'),
  source:d.consumerKey?'database':'env',updatedAt:d.updatedAt||null};
 darajaCacheAt=Date.now();return darajaCache}
async function saveDarajaSettings(b){
 const cur=storageReady()?await blobGetJson('admin/daraja-settings.json')||{}:{};
 const keep=(v,old)=>v?encField(String(v).trim()):(old||'');
 const next={consumerKey:keep(b.consumerKey,cur.consumerKey),
  consumerSecret:keep(b.consumerSecret,cur.consumerSecret),
  passkey:keep(b.passkey,cur.passkey),
  shortcode:String(b.shortcode||cur.shortcode||'').trim(),
  till:String(b.till||cur.till||'').trim(),updatedAt:new Date().toISOString()};
 if(!storageReady())throw new Error('storage not connected');
 await blobPutJson('admin/daraja-settings.json',next);
 darajaCache=null;darajaCacheAt=0;darajaTokenCache=null; // invalidate
 return loadDarajaSettings(true)}
async function loadPaymentSettings(){await loadDarajaSettings();await loadCredSettings()}
function maskSecret(v){return v?'••••'+String(v).slice(-4):''}
function darajaPublic(d){return{configured:!!(d.consumerKey&&d.consumerSecret&&d.passkey),
 source:d.source,shortcode:d.shortcode,till:d.till,updatedAt:d.updatedAt,
 consumerKey:maskSecret(d.consumerKey),consumerSecret:maskSecret(d.consumerSecret),passkey:maskSecret(d.passkey)}}

// DB-stored credentials (Google/GitHub/Gmail/Brevo/Resend/TMDB/PayHero).
// KV admin/credentials.json, AES-256-GCM via encField/decField, env fallback.
const CRED_FIELDS={googleClientId:'GOOGLE_CLIENT_ID',googleClientSecret:'GOOGLE_CLIENT_SECRET',
 githubClientId:'GITHUB_CLIENT_ID',githubClientSecret:'GITHUB_CLIENT_SECRET',
 gmailUser:'GMAIL_USER',gmailAppPassword:'GMAIL_APP_PASSWORD',brevoApiKey:'BREVO_API_KEY',
 resendApiKey:'RESEND_API_KEY',emailFrom:'EMAIL_FROM',emailFromName:'EMAIL_FROM_NAME',
 tmdbApiKey:'TMDB_API_KEY',payheroUsername:'PAYHERO_USERNAME',payheroPassword:'PAYHERO_PASSWORD',
 payheroChannelId:'PAYHERO_CHANNEL_ID',paystackPublicKey:'PAYSTACK_PUBLIC_KEY',paystackSecretKey:'PAYSTACK_SECRET_KEY',
 cloudflareApiToken:'CLOUDFLARE_API_TOKEN',cloudflareZoneId:'CLOUDFLARE_ZONE_ID',
 turnstileSiteKey:'TURNSTILE_SITE_KEY',turnstileSecretKey:'TURNSTILE_SECRET_KEY'};
let credCache=null,credCacheAt=0;
async function loadCredSettings(force){
 if(!force&&credCache&&Date.now()-credCacheAt<15000)return credCache;
 const saved=storageReady()?await blobGetJson('admin/credentials.json').catch(()=>null):null;
 const d=saved&&typeof saved==='object'?saved:{};
 credCache={updatedAt:d.updatedAt||null};
 for(const[k,env]of Object.entries(CRED_FIELDS))credCache[k]=decField(d[k]||'')||process.env[env]||'';
 credCacheAt=Date.now();return credCache}
function cred(k){return(credCache&&credCache[k])||process.env[CRED_FIELDS[k]]||''}
async function saveCredSettings(b){
 if(!storageReady())throw new Error('storage not connected');
 const cur=await blobGetJson('admin/credentials.json')||{};
 const next={...cur};
 for(const k of Object.keys(CRED_FIELDS)){const v=b&&b[k]!=null?String(b[k]).trim():'';
  if(v)next[k]=encField(v)}
 next.updatedAt=new Date().toISOString();
 await blobPutJson('admin/credentials.json',next);
 credCache=null;credCacheAt=0;statusCacheAt=0;
 return loadCredSettings(true)}
function credPublic(c){const o={updatedAt:c.updatedAt||null,fields:{}};
 for(const k of Object.keys(CRED_FIELDS))o.fields[k]={configured:!!c[k],masked:maskSecret(c[k])};
 o.googleConfigured=!!(c.googleClientId&&c.googleClientSecret);
 o.githubConfigured=!!(c.githubClientId&&c.githubClientSecret);
 o.gmailConfigured=!!(c.gmailUser&&c.gmailAppPassword);
 o.payheroConfigured=!!(c.payheroUsername&&c.payheroPassword&&c.payheroChannelId);
 o.paystackConfigured=!!c.paystackSecretKey;
 o.cloudflareConfigured=!!c.cloudflareApiToken;
 o.turnstileConfigured=!!(c.turnstileSiteKey&&c.turnstileSecretKey);
 return o}


// ---- Cloudflare Turnstile human check (register + login) ----
// Site key + secret entered by Bera in Admin > Credentials (secret DB
// encrypted). Disabled honestly until both are saved; OTP/Google untouched.
async function turnstileConfig(){await loadCredSettings();
 const siteKey=cleanEnv(cred('turnstileSiteKey')),secret=cleanEnv(cred('turnstileSecretKey'));
 return{enabled:!!(siteKey&&secret),siteKey:siteKey||null,secret}}
async function turnstileStats(){try{return await blobGetJson('admin/turnstile-stats.json')||{pass:0,fail:0,registerPass:0,registerFail:0,loginPass:0,loginFail:0,lastAt:null}}catch(e){return{pass:0,fail:0}}}
async function recordTurnstile(action,ok){try{if(!storageReady())return;const st=await turnstileStats();
 st[ok?'pass':'fail']=(st[ok?'pass':'fail']||0)+1;
 const k=action+(ok?'Pass':'Fail');st[k]=(st[k]||0)+1;st.lastAt=new Date().toISOString();
 await blobPutJson('admin/turnstile-stats.json',st)}catch(e){}}
async function verifyTurnstile(req,token,action){
 const cfg=await turnstileConfig();
 if(!cfg.enabled)return{ok:true,disabled:true};
 if(!token){await recordTurnstile(action,false);return{ok:false,error:'Please confirm you are human — tick the verification box and try again.'}}
 try{
  const body=new URLSearchParams({secret:cfg.secret,response:String(token),remoteip:ipOf(req)||''});
  const r=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body,signal:AbortSignal.timeout(15000)});
  const d=await r.json().catch(()=>({}));
  const ok=!!d.success;await recordTurnstile(action,ok);
  return ok?{ok:true}:{ok:false,error:'Human verification failed — tick the box again and retry.'};
 }catch(e){await recordTurnstile(action,false);
  return{ok:false,error:'Human verification could not be checked right now — try again in a moment.'}}}

// ---- Cloudflare bot/traffic summary (Admin card) ----
// Token is entered by Bera in Admin > Credentials (DB encrypted). Read-only:
// Zone Analytics Read + Zone Read on beratech.loc.cc. No numbers invented:
// unconfigured/error states are returned honestly.
let cfCache=null,cfCacheAt=0;
async function cloudflareSummary(){
 if(cfCache&&Date.now()-cfCacheAt<300000)return cfCache;
 await loadCredSettings();
 const token=cleanEnv(cred('cloudflareApiToken'));
 if(!token)return{configured:false,zone:'beratech.loc.cc',turnstile:{...(await turnstileStats()),configured:(await turnstileConfig()).enabled},
  setup:['Cloudflare dashboard → My Profile → API Tokens → Create Token → Create Custom Token',
   'Permissions: Zone → Analytics → Read, and Zone → Zone → Read',
   'Zone Resources: Include → Specific zone → beratech.loc.cc',
   'Create the token, copy it once, paste it in Admin → Export & status → Credentials → Cloudflare API token, then Save credentials',
   'Never paste the token in chat']};
 const H={authorization:'Bearer '+token,'content-type':'application/json'};
 let zoneId=cleanEnv(cred('cloudflareZoneId'));
 if(!zoneId){
  const zr=await fetch('https://api.cloudflare.com/client/v4/zones?name=beratech.loc.cc',{headers:H,signal:AbortSignal.timeout(20000)});
  const zd=await zr.json().catch(()=>({}));
  if(!zr.ok||!zd.success||!zd.result?.[0]?.id)throw new Error('Cloudflare zone lookup failed HTTP '+zr.status+' — check token has Zone Read for beratech.loc.cc');
  zoneId=zd.result[0].id}
 const now=new Date(),since=new Date(now-24*3600*1000);
 const iso=d=>d.toISOString().replace(/\.\d+Z$/,'Z');
 // NOTE: firewallEventsAdaptiveGroups is Pro/Business/Enterprise only — on a
 // Free zone it returns "does not have access to the path" and poisons the
 // whole GraphQL response. firewallEventsAdaptive (per-event) is available
 // on all plans. Queries are separate so one dataset failing cannot kill
 // the whole card.
 const gql=async query=>{const r=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:H,
  body:JSON.stringify({query,variables:{zone:zoneId,since:iso(since),until:iso(now)}}),signal:AbortSignal.timeout(30000)});
  const d=await r.json().catch(()=>({}));
  return{ok:r.ok,status:r.status,zone:d?.data?.viewer?.zones?.[0]||null,
   error:(d.errors||[]).map(e=>e.message).join('; ')||(!r.ok?'HTTP '+r.status:'')}};
 const traffic=await gql(`query($zone:String!,$since:Time!,$until:Time!){viewer{zones(filter:{zoneTag:$zone}){
  httpRequestsAdaptiveGroups(limit:1000,filter:{datetime_geq:$since,datetime_lt:$until},orderBy:[count_DESC]){
   count sum{visits edgeResponseBytes} dimensions{clientCountryName cacheStatus}}}}}`);
 if(!traffic.zone)throw new Error('Cloudflare analytics failed: '+(traffic.error||'no zone data').slice(0,240));
 const zone=traffic.zone;
 const fw=await gql(`query($zone:String!,$since:Time!,$until:Time!){viewer{zones(filter:{zoneTag:$zone}){
  firewallEventsAdaptive(limit:1000,filter:{datetime_geq:$since,datetime_lt:$until},orderBy:[datetime_DESC]){
   datetime action source clientIP clientCountryName userAgent sampleInterval}}}}`);
 const fwEvents=fw.zone?.firewallEventsAdaptive||[];
 const fwError=fw.zone?'':fw.error;
 let requests=0,visits=0,bytes=0,cacheHit=0,cacheable=0;const countries={};
 for(const g of zone.httpRequestsAdaptiveGroups||[]){const c=g.count||0;requests+=c;visits+=g.sum?.visits||0;bytes+=g.sum?.edgeResponseBytes||0;
  const cn=g.dimensions?.clientCountryName||'Unknown';countries[cn]=(countries[cn]||0)+c;
  const cs=String(g.dimensions?.cacheStatus||'').toLowerCase();
  if(['hit','miss','expired','stale','revalidated','updating'].includes(cs)){cacheable+=c;if(cs==='hit')cacheHit+=c}}
 const actions={},sources={},ips={},uas={},fwCountries={};let fwTotal=0,blocked=0,challenged=0,allowed=0;
 for(const g of fwEvents){const c=Math.max(1,Math.round(g.sampleInterval||1));fwTotal+=c;
  const a=String(g.action||'unknown').toLowerCase();actions[a]=(actions[a]||0)+c;
  if(a==='block'||a==='drop')blocked+=c;
  else if(a.includes('challenge'))challenged+=c;
  else if(a==='allow'||a==='skip'||a==='log')allowed+=c;
  const src=g.source||'unknown';sources[src]=(sources[src]||0)+c;
  const ip=g.clientIP;if(ip)ips[ip]=(ips[ip]||0)+c;
  const ua=g.userAgent;if(ua)uas[String(ua).slice(0,120)]=(uas[String(ua).slice(0,120)]||0)+c;
  const cn=g.clientCountryName;if(cn)fwCountries[cn]=(fwCountries[cn]||0)+c}
 const top=(o,n)=>Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,n).map(([name,count])=>({name,count}));
 cfCache={configured:true,zone:'beratech.loc.cc',turnstile:{...(await turnstileStats()),configured:(await turnstileConfig()).enabled},windowHours:24,since:iso(since),until:iso(now),
  requests,visits,bytes,cacheHitPercent:cacheable?+(100*cacheHit/cacheable).toFixed(1):null,
  topCountries:top(countries,8),
  botChecking:{totalEvents:fwTotal,blocked,challenged,allowed,actions,sources:top(sources,8),
   suspiciousIps:top(ips,8),suspiciousCountries:top(fwCountries,8),suspiciousUserAgents:top(uas,5)},
  note:fwError?('Traffic loaded, but bot events could not be read: '+fwError.slice(0,180)):fwTotal?('Bot checking = Cloudflare firewall/security events (Bot Fight Mode, challenges, WAF) in the last 24 hours'+(fwEvents.length>=1000?', sampled from the latest 1,000 events.':'.')):'No Cloudflare firewall/bot events in the last 24 hours — either no bots were challenged/blocked, or Bot Fight Mode is off in Cloudflare → Security → Bots.'};
 cfCacheAt=Date.now();return cfCache}

let darajaTokenCache=null;
async function darajaToken(){await loadDarajaSettings();
 if(darajaTokenCache&&Date.now()<darajaTokenCache.exp)return darajaTokenCache.token;
 const auth='Basic '+Buffer.from(darajaCache.consumerKey+':'+darajaCache.consumerSecret).toString('base64');
 const r=await fetch(darajaBase()+'/oauth/v1/generate?grant_type=client_credentials',{headers:{authorization:auth},signal:AbortSignal.timeout(30000)});
 const d=await r.json().catch(()=>({}));
 if(!r.ok||!d.access_token)throw new Error('Daraja auth failed HTTP '+r.status);
 darajaTokenCache={token:d.access_token,exp:Date.now()+Math.max(60,(+d.expires_in||3599)-120)*1000};
 return darajaTokenCache.token}
async function darajaPost(path,body){
 const token=await darajaToken();
 const r=await fetch(darajaBase()+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 const d=await r.json().catch(()=>({}));
 return{ok:r.ok,status:r.status,data:d}}
async function darajaStkPush({amount,phone,ref}){await loadDarajaSettings();
 const ts=darajaTimestamp();
 return darajaPost('/mpesa/stkpush/v1/processrequest',{
  BusinessShortCode:darajaShortcode(),Password:darajaPassword(ts),Timestamp:ts,
  TransactionType:'CustomerBuyGoodsOnline',Amount:Math.round(amount),
  PartyA:phone,PartyB:darajaTill(),PhoneNumber:phone,
  CallBackURL:process.env.DARAJA_CALLBACK_URL||'https://beratech.loc.cc/api/payments/daraja/callback',
  AccountReference:darajaAccountRef(ref),TransactionDesc:'Bera API key'})}
async function darajaStkQuery(checkoutRequestId){await loadDarajaSettings();
 const ts=darajaTimestamp();
 return darajaPost('/mpesa/stkpushquery/v1/query',{
  BusinessShortCode:darajaShortcode(),Password:darajaPassword(ts),Timestamp:ts,
  CheckoutRequestID:checkoutRequestId})}
function parseDarajaCallback(b){
 const cb=b?.Body?.stkCallback||b?.stkCallback||null;if(!cb)return null;
 const items={};for(const it of (cb.CallbackMetadata?.Item||[]))items[it.Name]=it.Value;
 return{merchantRequestId:cb.MerchantRequestID||null,checkoutRequestId:cb.CheckoutRequestID||null,
  resultCode:cb.ResultCode==null?null:+cb.ResultCode,resultDesc:String(cb.ResultDesc||''),
  amount:items.Amount==null?null:Math.round(+items.Amount),
  receipt:items.MpesaReceiptNumber?String(items.MpesaReceiptNumber).trim().toUpperCase():null,
  phone:normPhone(items.PhoneNumber||''),transactionDate:items.TransactionDate||null}}
function normPhone(p){let s=String(p||'').replace(/\D/g,'');if(s.startsWith('0'))s='254'+s.slice(1);if(s.startsWith('7')||s.startsWith('1'))s='254'+s;return /^254[17]\d{8}$/.test(s)?s:null}
async function readBody(req){let b='',n=0;for await(const c of req){n+=c.length;if(n>65536)throw Object.assign(new Error('request body too large'),{statusCode:413});b+=c}try{return JSON.parse(b||'{}')}catch(e){return{}}}

function receiptHash(r){return bcrypto.createHash('sha256').update(String(r||'').trim().toUpperCase()).digest('hex')}
function parseMpesaMessage(msg){
 const t=String(msg||'').trim();if(!t)return null;
 const codeM=t.match(/\b([A-Z][A-Z0-9]{9})\b/)||t.toUpperCase().match(/^([A-Z0-9]{10})$/);
 const amtM=t.match(/(?:Ksh|KES|KSH)\.?\s*([\d,]+(?:\.\d{1,2})?)/i);
 const phoneM=t.match(/\b(?:254[17]\d{8}|0[17]\d{8})\b/);
 const dateM=t.match(/\b(\d{1,2}\/\d{1,2}\/\d{2,4})(?:\s+at\s+(\d{1,2}:\d{2}\s*(?:AM|PM)?))?/i);
 const payeeM=t.match(/(?:paid to|sent to|payment to)\s+([^.\n]+?)(?:\s+on\s+\d|\.|$)/i);
 return{receipt:codeM?codeM[1].toUpperCase():null,
  amount:amtM?Math.round(parseFloat(amtM[1].replace(/,/g,''))):null,
  phone:phoneM?normPhone(phoneM[0]):null,
  date:dateM?dateM[1]+(dateM[2]?' '+dateM[2]:''):null,
  payee:payeeM?payeeM[1].trim().slice(0,80):null,
  messageHash:bcrypto.createHash('sha256').update(t).digest('hex')}}
function payheroReceiptOf(d){
 if(!d||typeof d!=='object')return null;
 const r=d.response||d.data||d;
 const v=r.MpesaReceiptNumber||r.mpesaReceiptNumber||r.providerReference||r.ProviderReference||r.receipt||r.ReceiptNumber||d.MpesaReceiptNumber||d.providerReference||null;
 return v?String(v).trim().toUpperCase():null}
async function fulfillPaidOrder(ref,o,receipt){
 let rec=null;
 const existingHash=o.renewKeyHash||null;
 let existing=existingHash?await blobGetJson('keys/'+existingHash+'.json'):null;
 if(!existing&&o.userId){const bu=await loadUser(o.userId);if(bu){const ks=await userKeys(bu);existing=ks.find(k=>!k.revoked&&k.plan!=='test')||null}}
 const amount=o.amount||PLANS[o.plan].price;
 if(existing){
  rec=existing;rec.plan=o.plan;rec.revoked=false;rec.suspended=false;
  rec.expiresAt=new Date(Math.max(Date.now(),Date.parse(rec.expiresAt)||0)+PLANS[o.plan].days*864e5).toISOString();
  if(o.userId)rec.userId=o.userId;
  await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
 }else{
  rec=await issueKey(o.plan,o.phone,ref,{paid:true,provider:o.provider||'payhero'});
  if(o.userId){rec.userId=o.userId;await blobPutJson(keyPath(rec),rec);
   const bu=await loadUser(o.userId);if(bu&&!bu.keyHashes.includes(recHash(rec))){bu.keyHashes.push(recHash(rec));await saveUser(bu)}}
 }
 const order={ref,plan:o.plan,phone:o.phone,key:rec.key,paid:true,provider:o.provider||'payhero',...((o.provider==='daraja')?{daraja:true}:(o.provider==='paystack')?{paystack:true}:{payhero:true}),amount,paidAt:new Date().toISOString(),
  ...(o.userId?{userId:o.userId}:{}),...(o.promo?{promo:o.promo}:{}),...(o.referralDiscount?{referralDiscount:true,discountPct:10}:{}),...(existing?{renewed:true}:{}),
  ...(receipt?{receipt,receiptHash:receiptHash(receipt)}:{})};
 await blobPutJson('orders/'+ref+'.json',order);
 if(o.promo){const promo=await blobGetJson('promos/'+o.promo+'.json');if(promo){promo.uses=(promo.uses||0)+1;await blobPutJson('promos/'+o.promo+'.json',promo)}}
 try{await referralPaidReward(order)}catch(e){console.error('referralPaid',e.message)}
 await maybeEmailInvoice(order,rec,o.email||null);
 audit(o.email||o.phone||'buyer','payment-success',o.plan+' KES '+amount+' ref '+ref);
 addAlert('payment-success','Paid '+o.plan+' KES '+amount+' ref '+ref);
 return{rec,order}}
async function issueOrExtendForUser(user,planId,ref,amount,receipt){
 const ks=await userKeys(user);
 let rec=ks.find(k=>!k.revoked&&k.plan!=='test')||null;
 if(rec){rec.plan=planId;rec.revoked=false;rec.suspended=false;rec.userId=user.id;
  rec.expiresAt=new Date(Math.max(Date.now(),Date.parse(rec.expiresAt)||0)+PLANS[planId].days*864e5).toISOString();
  await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
 }else{rec=await issueKey(planId,user.phone,ref,{paid:true,provider:'daraja'});rec.userId=user.id;
  await blobPutJson(keyPath(rec),rec);
  if(!user.keyHashes.includes(recHash(rec))){user.keyHashes.push(recHash(rec));await saveUser(user)}}
 const order={ref,plan:planId,phone:user.phone,key:rec.key,paid:true,provider:'recovery',amount:amount||PLANS[planId].price,
  paidAt:new Date().toISOString(),userId:user.id,claimedByUserId:user.id,recoveryClaimedAt:new Date().toISOString(),
  ...(receipt?{receipt,receiptHash:receiptHash(receipt)}:{})};
 await blobPutJson('orders/'+ref+'.json',order);
 try{await referralPaidReward(order)}catch(e){}
 await maybeEmailInvoice(order,rec,user.email||null);
 return{rec,order}}

// Verify a pending checkout with the payment provider and fulfil it if paid.
// Used by the status poll and by provider callbacks, so a payment that
// completes after the buyer pressed Cancel is still credited (never lost).
// Callback bodies alone are never trusted: Daraja is verified by STK query,
// PayHero by its transaction-status endpoint.
async function verifyAndFulfill(ref){
 const done=await blobGetJson('orders/'+ref+'.json');
 if(done&&done.testPayment){const rec=await lookupKey(done.key);
  return{state:'paid',apiKey:done.key,plan:done.plan,expiresAt:rec?rec.expiresAt:null,provider:done.provider||null,testPayment:true,receipt:done.receipt||null}}
 if(done&&isRealPaidOrder(done)){const rec=await lookupKey(done.key);
  await maybeEmailInvoice(done,rec,done.email||null);
  return{state:'paid',apiKey:done.key,plan:done.plan,expiresAt:rec?rec.expiresAt:null,provider:done.provider||null}}
 await loadPaymentSettings();
 const pend=await blobGetJson('pending/'+ref+'.json');
 const wasCancelled=!!(pend&&pend.status==='cancelled');
 const provider=(pend&&pend.provider)||paymentProvider();
 if(!provider)return{state:wasCancelled?'cancelled':'pending',configured:false,wasCancelled};
 if(provider==='daraja'){
  if(!darajaConfigured())return{state:wasCancelled?'cancelled':'pending',configured:false,provider,wasCancelled};
  if(!pend||!pend.checkoutRequestId)return{state:wasCancelled?'cancelled':'pending',provider,wasCancelled};
  let q;try{q=await darajaStkQuery(pend.checkoutRequestId)}catch(e){
   return{state:wasCancelled?'cancelled':'pending',provider,wasCancelled,queryError:String(e.message||e).slice(0,120)}}
  const d=q.data||{};
  // While the customer has not acted, Daraja query returns an error payload
  // (500.001.1001 "transaction is being processed") — that is pending, not failed.
  const rc=d.ResultCode==null?null:+d.ResultCode;
  if(rc===0){
   const o={...pend,provider:'daraja'};
   if(!PLANS[o.plan])return{state:'error',error:'paid but plan unknown',provider};
   const cb=await blobGetJson('callbacks/'+ref+'.json');
   const receipt=(cb&&cb.receipt)||pend.receipt||null;
   // Amount/phone from the Daraja callback must match this checkout.
   if(cb&&cb.amount!=null&&cb.amount!==(pend.amount||PLANS[pend.plan].price)){
    addAlert('daraja-amount-mismatch','Daraja callback amount KES '+cb.amount+' != checkout KES '+(pend.amount||PLANS[pend.plan].price)+' ref '+ref);
    return{state:'error',error:'paid amount does not match checkout — contact support, do not pay again',provider}}
   if(cb&&cb.phone&&pend.phone&&cb.phone!==pend.phone){
    addAlert('daraja-phone-mismatch','Daraja callback phone differs from checkout ref '+ref);
    return{state:'error',error:'paid phone does not match checkout — contact support, do not pay again',provider}}
   if(pend.testPayment){
    const rec=await issueKey('starter',pend.phone,ref,{expiresAt:new Date(Date.now()+864e5).toISOString(),extra:{testPayment:true,label:'Daraja test key'}});
    await blobPutJson('orders/'+ref+'.json',{ref,plan:'starter',phone:pend.phone,key:rec.key,paid:true,test:true,testPayment:true,provider:'daraja',daraja:true,amount:1,paidAt:new Date().toISOString(),...(receipt?{receipt,receiptHash:receiptHash(receipt)}:{})});
    audit('admin','test-payment-success','Daraja KES 1 test paid ref '+ref+' receipt '+(receipt||'pending'));
    addAlert('test-payment','Daraja KES 1 test payment succeeded ref '+ref);
    return{state:'paid',apiKey:rec.key,plan:'starter',expiresAt:rec.expiresAt,provider,testPayment:true,receipt}}
   const {rec}=await fulfillPaidOrder(ref,o,receipt);
   if(wasCancelled){audit(o.email||o.phone||'buyer','payment-after-cancel','Paid after cancel, key credited ref '+ref);
    addAlert('payment-after-cancel','Payment completed after cancel and was credited ref '+ref)}
   return{state:'paid',apiKey:rec.key,plan:rec.plan,expiresAt:rec.expiresAt,provider,wasCancelled}}
  if(rc!=null){
   // 1032 cancelled by user, 1037 timeout/no response, 1 insufficient funds,
   // 2001 wrong PIN, etc. — a real final failure from Daraja.
   if(pend.status==='pending'){pend.status='failed';pend.failedAt=new Date().toISOString();
    pend.darajaResultCode=rc;pend.darajaResultDesc=String(d.ResultDesc||'').slice(0,200);
    try{await blobPutJson('pending/'+ref+'.json',pend)}catch(e){}}
   return{state:wasCancelled?'cancelled':'failed',provider,darajaResultCode:rc,wasCancelled}}
  return{state:wasCancelled?'cancelled':'pending',provider,wasCancelled}}
 if(provider==='paystack'){
  if(!paystackConfigured())return{state:wasCancelled?'cancelled':'pending',configured:false,provider,wasCancelled};
  let out;try{out=await paystackApi('/transaction/verify/'+enc(ref))}catch(e){
   return{state:wasCancelled?'cancelled':'pending',provider,wasCancelled,queryError:String(e.message||e).slice(0,120)}}
  const d=out.data&&out.data.data||{};
  if(d.status==='success'){
   const o={...pend,provider:'paystack'};
   if(!PLANS[o.plan])return{state:'error',error:'paid but plan unknown',provider};
   const expect=(pend.amount||PLANS[pend.plan].price)*100;
   if(d.amount!==expect||String(d.currency||'KES')!=='KES'||d.reference!==ref){
    addAlert('paystack-amount-mismatch','Paystack verify amount/currency/ref mismatch ref '+ref);
    return{state:'error',error:'paid amount does not match checkout — contact support, do not pay again',provider}}
   const receipt=d.id?String(d.id):null;
   const {rec}=await fulfillPaidOrder(ref,o,receipt);
   if(wasCancelled){audit(o.email||'buyer','payment-after-cancel','Card payment completed after cancel, key credited ref '+ref);
    addAlert('payment-after-cancel','Card payment completed after cancel and was credited ref '+ref)}
   return{state:'paid',apiKey:rec.key,plan:rec.plan,expiresAt:rec.expiresAt,provider,wasCancelled}}
  if(/failed|abandoned|reversed/.test(String(d.status||''))){
   if(pend&&pend.status==='pending'){pend.status='failed';pend.failedAt=new Date().toISOString();pend.paystackStatus=d.status;
    try{await blobPutJson('pending/'+ref+'.json',pend)}catch(e){}}
   return{state:wasCancelled?'cancelled':'failed',provider,paystackStatus:d.status,wasCancelled}}
  return{state:wasCancelled?'cancelled':'pending',provider,wasCancelled}}
 // PayHero fallback (only when Daraja is not configured, or old pending order)
 if(!payheroConfigured())return{state:wasCancelled?'cancelled':'pending',configured:false,provider,wasCancelled};
 const r=await fetch('https://backend.payhero.co.ke/api/v2/transaction-status?reference='+enc(ref),{headers:{authorization:payheroAuth()},signal:AbortSignal.timeout(30000)});
 const d=await r.json().catch(()=>({}));
 const st=String(d?.status||d?.Status||d?.response?.Status||'').toUpperCase();
 const paid=st.includes('SUCCESS')||st==='COMPLETED'||(d?.success===true&&st!=='PENDING'&&st!=='QUEUED'&&st!=='');
 if(paid){
  const o=orders.get(ref)||pend||{plan:(ref.split('-')[1]||'').toLowerCase(),phone:''};
  if(!PLANS[o.plan])return{state:'error',error:'paid but plan unknown',provider};
  const receipt=payheroReceiptOf(d)||o.receipt||null;
  const {rec}=await fulfillPaidOrder(ref,{...o,provider:'payhero'},receipt);
  if(wasCancelled){audit(o.email||o.phone||'buyer','payment-after-cancel','Paid after cancel, key credited ref '+ref);
   addAlert('payment-after-cancel','Payment completed after cancel and was credited ref '+ref)}
  return{state:'paid',apiKey:rec.key,plan:rec.plan,expiresAt:rec.expiresAt,provider,wasCancelled}}
 if(/FAIL|CANCEL|DECLIN|REJECT|EXPIRE|ABORT/.test(st)){
  if(pend&&pend.status==='pending'){pend.status='failed';pend.failedAt=new Date().toISOString();pend.payheroStatus=st;
   try{await blobPutJson('pending/'+ref+'.json',pend)}catch(e){}}
  return{state:wasCancelled?'cancelled':'failed',provider,payheroStatus:st.toLowerCase(),wasCancelled}}
 return{state:wasCancelled?'cancelled':'pending',provider,payheroStatus:st?st.toLowerCase():'pending',wasCancelled}}
const recoveryAttempts=new Map();
const stkInFlight=new Set();
async function keysRoute(req,res,u,p){
 if(p==='/api/keys/plans'){await loadPaymentSettings();return json(res,200,{plans:Object.values(PLANS),currency:'KES',payment:darajaConfigured()?'M-Pesa Till (Daraja direct)':(payheroConfigured()?'M-Pesa':'M-Pesa Till'),paymentProvider:paymentProvider(),paymentsConfigured:paymentsConfigured(),darajaConfigured:darajaConfigured(),paystackConfigured:paystackConfigured(),cardPayment:paystackConfigured()?'Visa/Mastercard via Paystack (charged in KES, your bank converts)':'Card payment not configured yet',keyFormat:'BERA-XXXXXX',movieApiKeyRequired:true,note:'Every /api/movies/* request requires a valid API key. There is no free/no-key movie access.',usage:'Send header x-api-key: BERA-XXXXXX (or Authorization: Bearer BERA-XXXXXX, or ?api_key=BERA-XXXXXX) on every /api/movies/* request',pricing:'https://beratech.loc.cc/pricing'})}
 if(req.method==='POST'&&p==='/api/keys/buy'){
  const b=await readBody(req),plan=PLANS[b.plan];
  const buyer=await sessionUser(req);
  // No default number: buyer must type/confirm the M-Pesa number each purchase.
  // Never fall back to the account phone (that sent prompts to a number the
  // buyer did not confirm on this checkout).
  const phone=normPhone(b.phone);
  if(!plan)return json(res,400,{error:'plan must be starter or unlimited'});
  if(!phone)return json(res,400,{error:'Type the M-Pesa phone number for this purchase, e.g. 0712345678'});
  const promo=b.promo?await promoFor(b.promo,plan.id):null;
  if(promo&&promo.error)return json(res,400,{error:promo.error});
  let amount=promoAmount(plan.price,promo);
  const referralDiscount=!!(!promo&&buyer&&buyer.referredBy&&buyer.referralStatus==='valid'&&!buyer.firstPaidAt&&!buyer.referralDiscountUsed);
  if(referralDiscount)amount=Math.max(1,Math.round(plan.price*0.9));
  let renewKey=null;
  if(b.key){renewKey=await lookupKey(b.key);if(!renewKey||renewKey.plan==='test')return json(res,400,{error:'renew key not found'})}
  await loadPaymentSettings();
  const provider=paymentProvider();
  if(!provider)return json(res,503,{error:'Payments not configured yet: add Daraja keys in Admin > Payments',plan:plan.id,amount,promo:promo?promo.code:null,loggedIn:!!buyer});
  // ---- Duplicate-STK guard ----
  // One prompt per checkout: reuse a recent pending checkout for the same
  // account/phone+plan (or same idempotency key) instead of sending another
  // STK push, and rate-limit fresh prompts to 1 per 2 minutes per
  // account+phone. Pending record is written BEFORE the STK call so
  // concurrent/double submits see it.
  const idem=String(b.idempotencyKey||'').slice(0,80)||null;
  const now=Date.now(),PENDING_REUSE_MS=10*60*1000,STK_RATE_MS=2*60*1000;
  const pendings=storageReady()?await listBlobJson('pending/'):[];
  const mine=pendings.filter(o=>o&&o.createdAt&&((buyer&&o.userId===buyer.id)||o.phone===phone));
  const byIdem=idem?mine.find(o=>o.idempotencyKey===idem&&(o.status==='pending'||o.status==='sending')):null;
  const reusable=byIdem||mine
    .filter(o=>(o.status==='pending'||o.status==='sending')&&o.plan===plan.id&&o.phone===phone&&now-Date.parse(o.createdAt)<PENDING_REUSE_MS)
    .sort((a,c)=>Date.parse(c.createdAt)-Date.parse(a.createdAt))[0];
  if(reusable){
   return json(res,200,{reference:reusable.ref,plan:reusable.plan,amount:reusable.amount,phone,paymentProvider:reusable.provider||provider,promo:reusable.promo||null,loggedIn:!!buyer,duplicate:true,
    message:'A payment prompt for this checkout was already sent — no new prompt was sent. Enter your PIN on the existing prompt, or cancel and wait before trying again.',
    statusUrl:'/api/keys/status?reference='+reusable.ref})}
  const recent=mine.filter(o=>now-Date.parse(o.createdAt)<STK_RATE_MS)
    .sort((a,c)=>Date.parse(c.createdAt)-Date.parse(a.createdAt))[0];
  if(recent){
   const waitSec=Math.max(1,Math.ceil((STK_RATE_MS-(now-Date.parse(recent.createdAt)))/1000));
   return json(res,429,{error:'A payment prompt was just sent. Wait '+waitSec+' seconds before requesting another one, so you do not get duplicate prompts.',retryAfterSeconds:waitSec,reference:recent.ref})}
  const flightKey=(buyer?buyer.id:'guest')+':'+phone;
  if(stkInFlight.has(flightKey))return json(res,429,{error:'A payment prompt is already being sent. Wait a few seconds.',retryAfterSeconds:10});
  stkInFlight.add(flightKey);
  try{
   const ref='BERA-'+plan.id.toUpperCase()+'-'+Date.now().toString(36).toUpperCase()+'-'+bcrypto.randomBytes(2).toString('hex').toUpperCase();
   const pendRec={ref,plan:plan.id,phone,amount,provider,createdAt:new Date().toISOString(),status:'sending',...(provider==='daraja'?{accountReference:darajaAccountRef(ref)}:{}),
    ...(buyer?{userId:buyer.id,email:buyer.email}:{}),...(promo?{promo:promo.code}:{}),...(referralDiscount?{referralDiscount:true,discountPct:10}:{}),
    ...(renewKey?{renewKeyHash:keyHash(renewKey.key)}:{}),...(idem?{idempotencyKey:idem}:{})};
   if(storageReady())await blobPutJson('pending/'+ref+'.json',pendRec);
   let stkDetail=null;
   if(provider==='daraja'){
    let out;try{out=await darajaStkPush({amount,phone,ref})}catch(e){out={ok:false,data:{error:String(e.message||e)}}}
    const d=out.data||{};
    if(!out.ok||String(d.ResponseCode)!=='0'||!d.CheckoutRequestID){
     pendRec.status='failed';pendRec.failedAt=new Date().toISOString();
     pendRec.darajaError=String(d.errorMessage||d.ResponseDescription||d.error||('HTTP '+out.status)).slice(0,200);
     if(storageReady())try{await blobPutJson('pending/'+ref+'.json',pendRec)}catch(e){}
     return json(res,502,{error:'M-Pesa prompt could not be sent. Check the number and try again.',paymentProvider:provider,detail:pendRec.darajaError})}
    pendRec.checkoutRequestId=d.CheckoutRequestID;pendRec.merchantRequestId=d.MerchantRequestID||null;
    stkDetail={checkoutRequestId:d.CheckoutRequestID};
   }else{
    const r=await fetch('https://backend.payhero.co.ke/api/v2/payments',{method:'POST',headers:{'content-type':'application/json',authorization:payheroAuth()},body:JSON.stringify({amount,phone_number:phone,channel_id:+cred('payheroChannelId'),provider:'m-pesa',external_reference:ref,callback_url:'https://bera-api.vercel.app/api/keys/callback'}),signal:AbortSignal.timeout(30000)});
    const d=await r.json().catch(()=>({}));
    if(!r.ok){pendRec.status='failed';pendRec.failedAt=new Date().toISOString();
     if(storageReady())try{await blobPutJson('pending/'+ref+'.json',pendRec)}catch(e){}
     return json(res,502,{error:'M-Pesa prompt could not be sent. Check the number and try again.',paymentProvider:provider})}
    stkDetail={};
   }
   orders.set(ref,{plan:plan.id,phone,at:Date.now()});
   pendRec.status='pending';pendRec.stkSentAt=new Date().toISOString();
   if(storageReady())try{await blobPutJson('pending/'+ref+'.json',pendRec)}catch(e){}
   return json(res,200,{reference:ref,plan:plan.id,amount,phone,paymentProvider:provider,promo:promo?promo.code:null,referralDiscount,loggedIn:!!buyer,message:'Check your phone and enter M-Pesa PIN',statusUrl:'/api/keys/status?reference='+ref,...stkDetail})}
  finally{stkInFlight.delete(flightKey)}}
 if(req.method==='POST'&&p==='/api/keys/buy-card'){
  const b=await readBody(req),plan=PLANS[b.plan];
  const buyer=await sessionUser(req);
  if(!plan)return json(res,400,{error:'plan must be starter or unlimited'});
  if(!buyer)return json(res,401,{error:'Log in or create an account first so your key is attached to your account',loggedIn:false});
  await loadPaymentSettings();
  if(!paystackConfigured())return json(res,503,{error:'Card payment is not configured yet — pay with M-Pesa, or contact support on WhatsApp',plan:plan.id,cardConfigured:false,loggedIn:true});
  const promo=b.promo?await promoFor(b.promo,plan.id):null;
  if(promo&&promo.error)return json(res,400,{error:promo.error});
  let amount=promoAmount(plan.price,promo);
  const referralDiscount=!!(!promo&&buyer.referredBy&&buyer.referralStatus==='valid'&&!buyer.firstPaidAt&&!buyer.referralDiscountUsed);
  if(referralDiscount)amount=Math.max(1,Math.round(plan.price*0.9));
  let renewKey=null;
  if(b.key){renewKey=await lookupKey(b.key);if(!renewKey||renewKey.plan==='test')return json(res,400,{error:'renew key not found'})}
  // Reuse a recent pending card checkout instead of creating duplicates.
  const pendings=storageReady()?await listBlobJson('pending/'):[];
  const reusable=pendings.filter(o=>o&&o.provider==='paystack'&&o.userId===buyer.id&&o.plan===plan.id&&o.amount===amount&&o.status==='pending'&&o.authorizationUrl&&Date.now()-Date.parse(o.createdAt)<30*60*1000)
   .sort((a,c)=>Date.parse(c.createdAt)-Date.parse(a.createdAt))[0];
  if(reusable)return json(res,200,{reference:reusable.ref,plan:plan.id,amount,currency:'KES',amountUsd:plan.priceUsd,paymentProvider:'paystack',authorizationUrl:reusable.authorizationUrl,duplicate:true,loggedIn:true,statusUrl:'/api/keys/status?reference='+reusable.ref});
  const ref='BERA-'+plan.id.toUpperCase()+'-'+Date.now().toString(36).toUpperCase()+'-'+bcrypto.randomBytes(2).toString('hex').toUpperCase();
  const pendRec={ref,plan:plan.id,phone:buyer.phone||'',email:buyer.email,amount,currency:'KES',provider:'paystack',createdAt:new Date().toISOString(),status:'sending',userId:buyer.id,
   ...(promo?{promo:promo.code}:{}),...(referralDiscount?{referralDiscount:true,discountPct:10}:{}),
   ...(renewKey?{renewKeyHash:keyHash(renewKey.key)}:{})};
  if(storageReady())await blobPutJson('pending/'+ref+'.json',pendRec);
  let out;try{out=await paystackApi('/transaction/initialize',{method:'POST',body:{
   email:buyer.email,amount:amount*100,currency:'KES',reference:ref,channels:['card'],
   callback_url:'https://beratech.loc.cc/pricing?paystack_ref='+ref,
   metadata:{plan:plan.id,userId:buyer.id,custom_fields:[{display_name:'Plan',variable_name:'plan',value:plan.name}]}}})}
  catch(e){out={ok:false,data:{message:String(e.message||e)}}}
  const d=out.data&&out.data.data||{};
  if(!out.ok||!d.authorization_url){
   pendRec.status='failed';pendRec.failedAt=new Date().toISOString();
   pendRec.paystackError=String(out.data&&out.data.message||('HTTP '+out.status)).slice(0,200);
   if(storageReady())try{await blobPutJson('pending/'+ref+'.json',pendRec)}catch(e){}
   return json(res,502,{error:'Card checkout could not be started. Try again or pay with M-Pesa.',paymentProvider:'paystack',detail:pendRec.paystackError})}
  pendRec.status='pending';pendRec.authorizationUrl=d.authorization_url;pendRec.accessCode=d.access_code||null;
  if(storageReady())try{await blobPutJson('pending/'+ref+'.json',pendRec)}catch(e){}
  return json(res,200,{reference:ref,plan:plan.id,amount,currency:'KES',amountUsd:plan.priceUsd,paymentProvider:'paystack',authorizationUrl:d.authorization_url,promo:promo?promo.code:null,referralDiscount,loggedIn:true,
   message:'Redirecting to secure card checkout (Paystack). Charged in KES — your bank converts to your currency.',statusUrl:'/api/keys/status?reference='+ref})}
 if(p==='/api/payments/paystack/webhook'||p==='/api/payments/paystack/callback'){
  // Raw body required: signature is HMAC-SHA512 of the exact bytes.
  let raw='';for await(const c of req){raw+=c;if(raw.length>65536)return json(res,413,{error:'body too large'})}
  await loadPaymentSettings();
  if(!paystackConfigured())return json(res,503,{error:'Card payment not configured yet'});
  const sig=String(req.headers['x-paystack-signature']||'');
  const expect=bcrypto.createHmac('sha512',cred('paystackSecretKey')).update(raw).digest('hex');
  const a=Buffer.from(sig),bb=Buffer.from(expect);
  if(a.length!==bb.length||!bcrypto.timingSafeEqual(a,bb))return json(res,401,{error:'bad signature'});
  let ev={};try{ev=JSON.parse(raw||'{}')}catch(e){}
  const ref=ev.data&&ev.data.reference||null;
  if(ev.event==='charge.success'&&ref&&storageReady()){
   try{await blobPutJson('callbacks/'+ref+'.json',{ref,provider:'paystack',status:'SUCCESS',
    amount:ev.data.amount!=null?Math.round(ev.data.amount/100):null,receipt:ev.data.id?String(ev.data.id):null,
    receivedAt:new Date().toISOString()})}catch(e){}
   // Never trust the webhook alone: verifyAndFulfill re-checks with Paystack.
   try{if(await blobGetJson('pending/'+ref+'.json'))await verifyAndFulfill(ref)}catch(e){}}
  return json(res,200,{received:true,reference:ref})}
 if(p==='/api/payments/daraja/callback'){const b=await readBody(req);
  const cb=parseDarajaCallback(b);
  if(!cb)return json(res,200,{ResultCode:0,ResultDesc:'Accepted'});
  // Find the checkout by CheckoutRequestID (the callback carries no order ref).
  let pend=null;
  if(storageReady()&&cb.checkoutRequestId){
   const all=await listBlobJson('pending/');
   pend=all.find(o=>o&&o.checkoutRequestId===cb.checkoutRequestId)||null}
  const ref=pend?pend.ref:null;
  if(ref&&storageReady()){try{
   await blobPutJson('callbacks/'+ref+'.json',{ref,provider:'daraja',receipt:cb.receipt,
    receiptHash:cb.receipt?receiptHash(cb.receipt):null,amount:cb.amount,phone:cb.phone,
    resultCode:cb.resultCode,resultDesc:cb.resultDesc,checkoutRequestId:cb.checkoutRequestId,
    merchantRequestId:cb.merchantRequestId,transactionDate:cb.transactionDate,
    status:cb.resultCode===0?'SUCCESS':'FAILED',receivedAt:new Date().toISOString()});
   if(cb.receipt&&!pend.receipt){pend.receipt=cb.receipt;pend.receiptHash=receiptHash(cb.receipt);
    await blobPutJson('pending/'+ref+'.json',pend)}
   const ord=await blobGetJson('orders/'+ref+'.json');
   if(ord&&cb.receipt&&!ord.receipt){ord.receipt=cb.receipt;ord.receiptHash=receiptHash(cb.receipt);
    await blobPutJson('orders/'+ref+'.json',ord)}
  }catch(e){}
   // Credit even after Cancel; verified by Daraja STK query, not this body.
   if(cb.resultCode===0){try{await verifyAndFulfill(ref)}catch(e){}}
   else if(pend.status==='pending'){pend.status='failed';pend.failedAt=new Date().toISOString();
    pend.darajaResultCode=cb.resultCode;pend.darajaResultDesc=cb.resultDesc.slice(0,200);
    try{await blobPutJson('pending/'+ref+'.json',pend)}catch(e){}}}
  return json(res,200,{ResultCode:0,ResultDesc:'Accepted',reference:ref})}
 if(p==='/api/keys/callback'){const b=await readBody(req);
  const ref=b?.response?.ExternalReference||b?.ExternalReference||b?.external_reference||b?.user_reference||null;
  const receipt=payheroReceiptOf(b);
  if(ref&&storageReady()){try{await blobPutJson('callbacks/'+ref+'.json',{ref,receipt,receiptHash:receipt?receiptHash(receipt):null,
   amount:+(b?.response?.Amount||b?.Amount||b?.amount)||null,phone:normPhone(b?.response?.PhoneNumber||b?.PhoneNumber||b?.phone_number||''),
   status:String(b?.response?.Status||b?.Status||b?.status||''),receivedAt:new Date().toISOString()});
   const pend=await blobGetJson('pending/'+ref+'.json');
   if(pend&&receipt&&!pend.receipt){pend.receipt=receipt;pend.receiptHash=receiptHash(receipt);await blobPutJson('pending/'+ref+'.json',pend)}
   const ord=await blobGetJson('orders/'+ref+'.json');
   if(ord&&receipt&&!ord.receipt){ord.receipt=receipt;ord.receiptHash=receiptHash(receipt);await blobPutJson('orders/'+ref+'.json',ord)}
  }catch(e){}
   // Credit the key even if the buyer cancelled the waiting screen:
   // verification is against PayHero itself, never the callback body alone.
   try{if(await blobGetJson('pending/'+ref+'.json'))await verifyAndFulfill(ref)}catch(e){}}
  return json(res,200,{received:true,reference:ref})}
 if(req.method==='POST'&&p==='/api/keys/cancel'){
  const b=await readBody(req),ref=String(b.reference||'');
  if(!ref)return json(res,400,{error:'reference required'});
  const user=await sessionUser(req);
  if(!user)return json(res,401,{error:'Log in to cancel this checkout'});
  const done=await blobGetJson('orders/'+ref+'.json');
  if(done&&isRealPaidOrder(done))return json(res,409,{error:'This payment already completed — your key is on your account',status:'paid',state:'paid'});
  const pend=await blobGetJson('pending/'+ref+'.json');
  if(!pend)return json(res,404,{error:'Checkout not found'});
  if(pend.userId&&pend.userId!==user.id)return json(res,403,{error:'This checkout belongs to another account'});
  if(!pend.userId)return json(res,403,{error:'This checkout is not attached to an account and cannot be cancelled here'});
  if(pend.status==='cancelled')return json(res,200,{reference:ref,status:'cancelled',state:'cancelled',message:'Checkout already cancelled. If you already entered your PIN, payment may still complete — recover your key from your account.'});
  pend.status='cancelled';pend.cancelledAt=new Date().toISOString();pend.cancelledBy=user.id;
  await blobPutJson('pending/'+ref+'.json',pend);
  audit(user.email,'checkout-cancel','Cancelled pending checkout ref '+ref);
  return json(res,200,{reference:ref,status:'cancelled',state:'cancelled',message:'Checkout cancelled. If you already entered your PIN, payment may still complete — recover your key from your account.'})}
 if(p==='/api/keys/status'){
  const ref=u.searchParams.get('reference')||'';if(!ref)return json(res,400,{error:'reference required'});
  const v=await verifyAndFulfill(ref);
  if(v.configured===false&&v.state==='pending')return json(res,503,{error:'Payments not configured yet'});
  if(v.state==='error')return json(res,502,{error:v.error,paymentProvider:v.provider||null});
  return json(res,200,{reference:ref,status:v.state,state:v.state,paymentProvider:v.provider||null,payheroStatus:v.payheroStatus||null,darajaResultCode:v.darajaResultCode??null,
   wasCancelled:!!v.wasCancelled,
   ...(v.state==='paid'?{apiKey:v.apiKey,plan:v.plan,expiresAt:v.expiresAt,quotaPerDay:'unlimited',
     message:v.wasCancelled?'Payment completed after cancel — your key has been credited to your account.':'Paid — your key is ready.'}:{}),
   ...(v.state==='cancelled'?{message:'Checkout cancelled. If you already entered your PIN, payment may still complete — recover your key from your account.'}:{}),
   ...(v.state==='failed'?{message:'Payment was not completed (cancelled or declined). No key was issued — you can try again.'}:{})})}
 if(req.method==='POST'&&p==='/api/keys/admin-issue'){
  if(!(await isAdmin(req)))return json(res,401,{error:'admin key required'});
  const b=await readBody(req),plan=ALL_PLANS[b.plan];
  if(!plan)return json(res,400,{error:'plan must be starter, unlimited or test'});
  const rec=await issueKey(plan.id,normPhone(b.phone)||b.phone||'',(plan.id==='test'?'TEST-':'MANUAL-')+Date.now().toString(36).toUpperCase());
  return json(res,200,{apiKey:rec.key,plan:rec.plan,expiresAt:rec.expiresAt,quotaPerDay:effectiveQuota(rec)||'unlimited'})}
 if(p==='/api/keys/admin-debug'){
  if(!(await isAdmin(req)))return json(res,401,{error:'admin key required'});
  let count=0;try{count=(await listBlobJson('keys/',1000)).length}catch(e){}
  return json(res,200,{blob:!!blob,keyRecords:count})}
 if(p==='/api/keys/usage'){
  const k=req.headers['x-api-key']||u.searchParams.get('api_key')||String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  if(!k)return json(res,401,{error:'Movie API key required',status:'no-key',pricing:'https://beratech.loc.cc/pricing'});
  const rec=await lookupKeyOrTest(k);if(!rec)return json(res,401,{error:'invalid API key',status:'invalid',pricing:'https://beratech.loc.cc/pricing'});
  if(rec.revoked)return json(res,401,{error:'API key revoked',status:'revoked',plan:rec.plan,pricing:'https://beratech.loc.cc/pricing'});
  if(Date.now()>Date.parse(rec.expiresAt))return json(res,401,{error:'API key expired',status:'expired',plan:rec.plan,expiresAt:rec.expiresAt,pricing:'https://beratech.loc.cc/pricing'});
  if(rec.plan==='test')await loadTestLimit();
  const quota=effectiveQuota(rec);
  const used=rec.plan==='test'?peekUsage('test:'+ipHash(ipOf(req))):peekUsage('key:'+rec.key);
  return json(res,200,{apiKey:rec.key,plan:rec.plan,...(rec.plan==='test'?{label:'Test key'}:{}),status:'active',expiresAt:rec.expiresAt,quotaPerDay:quota||'unlimited',unlimited:!quota,usedToday:used,remainingToday:quota?Math.max(0,quota-used):'unlimited',bonusCredits:rec.bonusCredits||0})}
 return null}
async function movieGate(req,res,u){
 const k=req.headers['x-api-key']||u.searchParams.get('api_key')||String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
 res.setHeader('x-bera-pricing','https://beratech.loc.cc/pricing');
 if(!k){const tl=await loadTestLimit();json(res,401,{error:'API key required. Every /api/movies/*, /api/sports/*, /api/tv/* and /api/novels/* request needs a valid key (one paid key covers Movies + Sports + TV + Novels unlimited; test key '+tl+'/day): Starter KES 200/month unlimited requests, Unlimited KES 1000/year unlimited requests. Get a key at https://beratech.loc.cc/pricing',pricing:'https://beratech.loc.cc/pricing',keyFormat:'BERA-XXXXXX',usage:'Send header x-api-key: BERA-XXXXXX (or Authorization: Bearer BERA-XXXXXX, or ?api_key=BERA-XXXXXX)'});return false}
 if(invalidKeyLimited(req)){json(res,429,{error:'Too many invalid API key attempts — wait 10 minutes',pricing:'https://beratech.loc.cc/pricing'});return false}
 const blk=await blockCheck(req,{key:k});
 if(blk){json(res,403,{error:'Access blocked ('+blk.type+') — contact support if this is a mistake',pricing:'https://beratech.loc.cc/pricing'});return false}
 const rec=await lookupKeyOrTest(k);
 if(!rec||!ALL_PLANS[rec.plan]){noteInvalidKey(req);json(res,401,{error:'invalid API key',pricing:'https://beratech.loc.cc/pricing'});return false}
 if(rec.revoked){json(res,401,{error:'API key revoked',pricing:'https://beratech.loc.cc/pricing'});return false}
 if(rec.suspended){json(res,403,{error:'API key suspended — contact support or check your account',pricing:'https://beratech.loc.cc/pricing'});return false}
 const rd=await regionCheck(req,{key:rec.key,userId:rec.userId});
 if(rd){region403(res,rd);return false}
 if(Date.now()>Date.parse(rec.expiresAt)){
  if(rec.bonusCredits>0){await deductCredit(rec);res.setHeader('x-ratelimit-plan',rec.plan);res.setHeader('x-bera-credits-remaining',rec.bonusCredits);try{await trackReferralActivity(rec)}catch(e){}return true}
  json(res,401,{error:'API key expired',plan:rec.plan,expiresAt:rec.expiresAt,pricing:'https://beratech.loc.cc/pricing'});return false}
 if(rec.ipAllowlist&&rec.ipAllowlist.length&&!rec.ipAllowlist.includes(ipOf(req))){
  json(res,403,{error:'IP not in this key allowlist',pricing:'https://beratech.loc.cc/pricing'});return false}
 if(rec.ipLimit){const set=keyIps.get(rec.key)||new Set();
  if(!set.has(ipHash(ipOf(req)))&&set.size>=rec.ipLimit){
   json(res,403,{error:'IP limit reached for this key ('+rec.ipLimit+' IPs/day)',pricing:'https://beratech.loc.cc/pricing'});return false}}
 const isTest=rec.plan==='test';
 const testLimit=isTest?await loadTestLimit():0;
 let c;
 if(isTest&&!rec.userId&&storageReady()){
  // Persist test usage per IP in KV so the daily count moves on every
  // request across serverless instances (in-memory alone resets per instance).
  const path='usage/test-'+today()+'-'+ipHash(ipOf(req))+'.json';
  const cur=await blobGetJson(path);
  const used=Math.max((cur&&cur.used)||0,peekUsage('test:'+ipHash(ipOf(req))))+1;
  try{await blobPutJson(path,{used,date:today()})}catch(e){}
  usage.set('test:'+ipHash(ipOf(req))+':'+today(),used);
  c={used,quota:testLimit,remaining:Math.max(0,testLimit-used),ok:used<=testLimit};
 }else c=countUsage(isTest&&!rec.userId?'test:'+ipHash(ipOf(req)):'key:'+rec.key,effectiveQuota(rec));
 res.setHeader('x-ratelimit-plan',rec.plan);res.setHeader('x-bera-ip-hash',ipHash(ipOf(req)));res.setHeader('x-ratelimit-used',c.used);
 res.setHeader('x-ratelimit-limit',c.quota||'unlimited');res.setHeader('x-ratelimit-remaining',c.quota?c.remaining:'unlimited');
 if(!c.ok&&rec.bonusCredits>0){await deductCredit(rec);res.setHeader('x-bera-credits-remaining',rec.bonusCredits);res.setHeader('x-ratelimit-remaining',rec.bonusCredits);try{await trackReferralActivity(rec)}catch(e){}return true}
 if(!c.ok){json(res,429,{error:isTest?'Test key limit reached: '+testLimit+' requests/day per IP. Get your own key for unlimited requests: Starter KES 200/month, Unlimited KES 1000/year — https://beratech.loc.cc/pricing':'daily quota reached for '+rec.plan+' plan',plan:rec.plan,usedToday:c.used,quotaPerDay:c.quota,pricing:'https://beratech.loc.cc/pricing'});return false}
 if(rec.bonusCredits)res.setHeader('x-bera-credits-remaining',rec.bonusCredits);
 try{await trackReferralActivity(rec)}catch(e){}
 return true}
// ---- Bera API admin panel: /admin login, usage, keys, payments, fraud ----
function ajson(res,code,obj){secHeaders(res);const b=JSON.stringify({provider:'BERA TECH',creator:'Bruce Bera',success:code<400,...obj},null,2);res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(b)}
function adminSecret(){return process.env.BERA_ADMIN_PASSWORD||process.env.BERA_ADMIN_KEY||''}
function safeEq(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&bcrypto.timingSafeEqual(x,y)}
// Admin password can be changed in-panel: scrypt hash override in private Blob
// (admin/auth.json). Env BERA_ADMIN_PASSWORD stays the bootstrap/fallback until
// a custom password is set. tokenVersion bump invalidates all admin sessions.
let adminAuthCache=null,adminAuthCacheAt=0;
async function loadAdminAuth(force){
 if(!force&&adminAuthCache&&Date.now()-adminAuthCacheAt<15000)return adminAuthCache;
 const saved=storageReady()?await blobGetJson('admin/auth.json'):null;
 adminAuthCache=saved&&typeof saved==='object'?saved:(adminAuthCache||{});
 adminAuthCacheAt=Date.now();return adminAuthCache}
async function saveAdminAuth(a){adminAuthCache=a;adminAuthCacheAt=Date.now();
 if(storageReady())await blobPutJson('admin/auth.json',a)}
function adminSigningKey(auth){return (adminSecret()||'bera-admin')+'|v'+((auth&&auth.tokenVersion)||0)}
function adminToken(auth){const exp=Date.now()+12*3600e3;const sig=bcrypto.createHmac('sha256',adminSigningKey(auth)).update(String(exp)).digest('hex');return exp+'.'+sig}
function verifyAdminPassword(pw,auth){
 if(auth&&auth.passHash)return verifyPassword(pw,auth.passHash);
 return !!adminSecret()&&safeEq(pw||'',adminSecret())}
async function isAdmin(req){
 const auth=await loadAdminAuth();
 const hdr=req.headers['x-admin-key'];
 if(hdr&&(verifyAdminPassword(hdr,auth)||(adminSecret()&&safeEq(hdr,adminSecret()))))return true;
 const m=String(req.headers.cookie||'').match(/bera_admin=([^;]+)/);if(!m)return false;
 if(!adminSecret()&&!(auth&&auth.passHash))return false;
 const [exp,sig]=decodeURIComponent(m[1]).split('.');if(!exp||Date.now()>+exp)return false;
 return safeEq(sig,bcrypto.createHmac('sha256',adminSigningKey(auth)).update(String(exp)).digest('hex'))}
function maskEmailFull(e){const m=String(e||'').match(/^([^@]{1,2})[^@]*(@.+)$/);return m?m[1]+'•••'+m[2]:(e?'•••':null)}
function adminEmail(auth){return (auth&&auth.email)||process.env.ADMIN_EMAIL||process.env.BERA_ADMIN_EMAIL||''}
// ---- Email via Gmail SMTP (free; app password, 2FA required; ~500/day) ----
function cleanEnv(v){let x=String(v||'').trim();if(x.length>1&&((x[0]==='"'&&x.endsWith('"'))||(x[0]==="'"&&x.endsWith("'"))))x=x.slice(1,-1).trim();return x}
function gmailCreds(){const rawUser=String(cred('gmailUser')||''),rawPass=String(cred('gmailAppPassword')||'');
 const user=cleanEnv(rawUser).toLowerCase(),pass=cleanEnv(rawPass).replace(/\s+/g,'');
 return{user,pass,userQuoted:cleanEnv(rawUser)!==rawUser.trim(),passQuoted:cleanEnv(rawPass)!==rawPass.trim(),passHadSpaces:/\s/.test(cleanEnv(rawPass))}}
function gmailDiag(){const c=gmailCreds();return{configured:!!(c.user&&c.pass),userMasked:c.user?maskEmailFull(c.user):null,
 userDomain:c.user.includes('@')?c.user.split('@').pop():null,userLooksLikeEmail:/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.user),
 appPasswordLength:c.pass.length,appPasswordLengthOk:c.pass.length===16,passHadSpaces:c.passHadSpaces,
 quotedValuesRemoved:c.userQuoted||c.passQuoted}}
function gmailConfigured(){const c=gmailCreds();return !!(c.user&&c.pass)}
function emailProvider(){if(cleanEnv(cred('brevoApiKey')))return 'brevo-https';if(cleanEnv(cred('resendApiKey')))return 'resend-https';if(gmailConfigured())return 'gmail-smtp';return null}
function emailConfigured(){return !!emailProvider()}
let lastEmail={ok:null,at:null,provider:null,error:null};
// Node dual-stack connect failures arrive as AggregateError with EMPTY message
// (errors[] holds the real ECONNREFUSED/ENETUNREACH per address) — unwrap it,
// otherwise failures record as a useless " | ".
function errText(e){if(!e)return 'unknown error';
 const parts=[];
 if(e.message)parts.push(e.message);
 if(Array.isArray(e.errors))for(const x of e.errors){const t=[x&&x.code,x&&x.message,x&&x.address?x.address+(x.port?':'+x.port:''):''].filter(Boolean).join(' ');if(t&&!parts.includes(t))parts.push(t)}
 if(!parts.length&&e.code)parts.push(e.code);
 return parts.join(' | ')||String(e)}
function emailFrom(){const c=gmailCreds();const addr=cleanEnv(cred('emailFrom'))||c.user;const name=(cleanEnv(cred('emailFromName'))||'Bera API').replace(/[<>"\r\n]/g,'');return{addr,name}}
async function sendEmailHttps(to,subject,text,html){
 const {addr,name}=emailFrom();
 if(cleanEnv(cred('brevoApiKey'))){
  const r=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':cleanEnv(cred('brevoApiKey')),'content-type':'application/json',accept:'application/json'},
   body:JSON.stringify({sender:{name,email:addr},to:[{email:to}],subject,textContent:text,...(html?{htmlContent:html}:{})}),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new Error('Brevo email failed '+r.status+': '+(await r.text()).slice(0,160));return 'brevo-https'}
 if(cleanEnv(cred('resendApiKey'))){
  if(!cleanEnv(cred('emailFrom')))throw new Error('EMAIL_FROM not set for Resend (verified sender required)');
  const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+cleanEnv(cred('resendApiKey')),'content-type':'application/json'},
   body:JSON.stringify({from:name+' <'+addr+'>',to:[to],subject,text,...(html?{html}:{})}),signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new Error('Resend email failed '+r.status+': '+(await r.text()).slice(0,160));return 'resend-https'}
 return null}
function sendGmailSmtp(to,subject,text,port,html){
 const net=require('net'),tls=require('tls');
 const{user,pass}=gmailCreds();const{name}=emailFrom();
 const bnd='bera-'+bcrypto.randomBytes(8).toString('hex');
 const head=['From: "'+name+'" <'+user+'>','To: '+to,'Reply-To: '+user,'Subject: '+subject,
  'Date: '+new Date().toUTCString(),'Message-ID: <'+Date.now()+'.'+bcrypto.randomBytes(6).toString('hex')+'@beratech.loc.cc>','MIME-Version: 1.0'];
 const msg=(html?[...head,'Content-Type: multipart/alternative; boundary="'+bnd+'"','',
  '--'+bnd,'Content-Type: text/plain; charset=utf-8','',text.replace(/\n/g,'\r\n'),
  '--'+bnd,'Content-Type: text/html; charset=utf-8','',html,'--'+bnd+'--','']
  :[...head,'Content-Type: text/plain; charset=utf-8','',text.replace(/\n/g,'\r\n')]).join('\r\n');
 return new Promise((resolve,reject)=>{
  let buf='',stage=0,done=false;
  // family:4 — VPS has no working IPv6 route; dual-stack auto-select fails
  // with an empty-message AggregateError before SMTP even starts.
  let sock=port===465?tls.connect({host:'smtp.gmail.com',port,servername:'smtp.gmail.com',family:4,autoSelectFamily:false}):net.connect({port,host:'smtp.gmail.com',family:4,autoSelectFamily:false});
  const timer=setTimeout(()=>finish(new Error('SMTP timeout port '+port+' (host may block outbound SMTP)')),12000);
  function finish(err){if(done)return;done=true;clearTimeout(timer);try{sock.destroy()}catch(e){}err?reject(err):resolve('gmail-smtp-'+port)}
  function send(line){sock.write(line+'\r\n')}
  function onData(d){buf+=d.toString();
   let i;while((i=buf.indexOf('\r\n'))>=0){const line=buf.slice(0,i);buf=buf.slice(i+2);
    if(/^\d{3}-/.test(line))continue;
    const code=+line.slice(0,3);
    try{
     if(stage===0){if(code!==220)return finish(new Error('SMTP greeting '+code));stage=1;send('EHLO beratech.loc.cc')}
     else if(stage===1){if(code!==250)return finish(new Error('SMTP EHLO '+code));
      if(port===465){stage=4;send('AUTH LOGIN')}else{stage=2;send('STARTTLS')}}
     else if(stage===2){if(code!==220)return finish(new Error('SMTP STARTTLS '+code));stage=3;
      sock.removeListener('data',onData);buf='';
      sock=tls.connect({socket:sock,servername:'smtp.gmail.com'},()=>{sock.on('data',onData);send('EHLO beratech.loc.cc')});
      sock.on('error',finish)}
     else if(stage===3){if(code!==250)return finish(new Error('SMTP EHLO2 '+code));stage=4;send('AUTH LOGIN')}
     else if(stage===4){if(code!==334)return finish(new Error('SMTP AUTH '+code));stage=5;send(Buffer.from(user).toString('base64'))}
     else if(stage===5){if(code!==334)return finish(new Error('SMTP user '+code));stage=6;send(Buffer.from(pass).toString('base64'))}
     else if(stage===6){if(code!==235)return finish(new Error('Gmail login failed ('+line.slice(0,160)+') — GMAIL_USER must be the same Google account that created the 16-character app password'));stage=7;send('MAIL FROM:<'+user+'>')}
     else if(stage===7){if(code!==250)return finish(new Error('SMTP MAIL '+code));stage=8;send('RCPT TO:<'+to+'>')}
     else if(stage===8){if(code!==250&&code!==251)return finish(new Error('SMTP RCPT '+code));stage=9;send('DATA')}
     else if(stage===9){if(code!==354)return finish(new Error('SMTP DATA '+code));stage=10;
      sock.write(msg.replace(/^\./gm,'..')+'\r\n.\r\n')}
     else if(stage===10){if(code!==250)return finish(new Error('SMTP send '+code));stage=11;send('QUIT');finish(null)}
    }catch(e){finish(e)}}}
  sock.on('data',onData);sock.on('error',finish);
 })}
async function sendEmail(to,subject,text,html){await loadCredSettings();
 // Record the attempt immediately so /api/status shows it even while SMTP hangs.
 lastEmail={ok:null,at:new Date().toISOString(),provider:emailProvider(),error:'sending…'};
 if(!emailConfigured()){lastEmail={ok:false,at:new Date().toISOString(),provider:null,error:'email not configured'};throw new Error('email not configured')}
 try{
  let provider=await sendEmailHttps(to,subject,text,html);
  if(!provider){if(!gmailConfigured())throw new Error('email not configured');
   try{provider=await sendGmailSmtp(to,subject,text,465,html)}
   catch(e1){if(/Gmail login failed/.test(errText(e1)))throw new Error(errText(e1));
    try{provider=await sendGmailSmtp(to,subject,text,587,html)}catch(e2){throw new Error('465: '+errText(e1)+' || 587: '+errText(e2))}}}
  lastEmail={ok:true,at:new Date().toISOString(),provider,error:null};
  console.log('email sent via '+provider+' to '+maskEmailFull(to));return true;
 }catch(e){lastEmail={ok:false,at:new Date().toISOString(),provider:emailProvider(),error:errText(e).slice(0,300)};
  console.error('email FAILED via '+emailProvider()+':',lastEmail.error);throw new Error(lastEmail.error)}}
function resetTokenHash(t){return bcrypto.createHash('sha256').update(String(t)).digest('hex')}
function newResetToken(){return bcrypto.randomBytes(32).toString('base64url')}
const forgotHits=new Map();
async function sendResetEmail(to,link,kind){
 const label=kind==='admin'?'admin':'account';
 await sendEmail(to,'Reset your Bera API '+label+' password',
  'Hello,\n\nA password reset was requested for your Bera API '+label+'.\n\n'+
  'Set a new password here (link works once, expires in 30 minutes):\n'+link+'\n\n'+
  'If you did not request this, ignore this email — your password stays unchanged.\n\nBera API — beratech.loc.cc')}

// ---- Email OTP verification (branded) ----
function otpHash(email,code){return bcrypto.createHash('sha256').update(email+':'+code).digest('hex')}
function otpPath(email){return 'otp/'+bcrypto.createHash('sha256').update(email).digest('hex').slice(0,32)+'.json'}
function otpEmailHtml(code){
 const cells=String(code).split('').map(d=>'<td style="width:44px;height:56px;background:#0b1226;border:1px solid #24365e;border-radius:10px;text-align:center;vertical-align:middle;font:700 28px Arial,sans-serif;color:#fff">'+d+'</td><td style="width:8px"></td>').join('');
 return '<!doctype html><html><body style="margin:0;padding:24px 12px;background:#eef1f7;font-family:Arial,Helvetica,sans-serif">'
 +'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">'
 +'<table role="presentation" width="520" style="max-width:520px;width:100%;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 8px 30px rgba(10,20,50,.12)" cellpadding="0" cellspacing="0">'
 +'<tr><td style="background:#070d1f;padding:26px 32px"><span style="display:inline-block;background:#2563eb;color:#fff;font:800 18px Arial;border-radius:9px;padding:7px 10px">B&#9654;</span> <span style="color:#fff;font:800 22px Arial;vertical-align:middle">Bera Tech</span><div style="color:#93a7cf;font:13px Arial;margin-top:8px">Bera API &mdash; beratech.loc.cc</div></td></tr>'
 +'<tr><td style="padding:32px"><h1 style="margin:0 0 10px;font:800 24px Arial;color:#0b1226">Verify your email</h1>'
 +'<p style="margin:0 0 22px;font:15px/1.6 Arial;color:#43506b">Use this code to finish creating your Bera API account. It expires in <b>10 minutes</b>.</p>'
 +'<table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>'+cells+'</tr></table>'
 +'<p style="margin:18px 0 0;text-align:center;font:700 20px Arial;letter-spacing:6px;color:#0b1226;-webkit-user-select:all;user-select:all">'+escHtml(code)+'</p>'
 +'<p style="margin:6px 0 0;text-align:center;font:12px Arial;color:#7a869e">Tap and hold the code to copy it, then paste it on the signup page.</p>'
 +'<p style="margin:24px 0 0;font:13px/1.6 Arial;color:#7a869e">Did not request this? Ignore this email &mdash; no account will be created. Never share this code with anyone, including Bera Tech staff.</p></td></tr>'
 +'<tr><td style="background:#f4f7fc;padding:18px 32px;font:13px/1.7 Arial;color:#5b6a87">Need help? WhatsApp <a href="https://wa.me/254116763755" style="color:#2563eb;text-decoration:none;font-weight:700">+254 116 763 755</a><br><a href="https://beratech.loc.cc" style="color:#2563eb;text-decoration:none">beratech.loc.cc</a> &middot; Movies &middot; Sports &middot; Live TV &middot; Novels</td></tr>'
 +'</table></td></tr></table></body></html>'}
async function sendOtpEmail(to,code){
 await sendEmail(to,'Your Bera verification code: '+code,
  'Bera Tech — verify your email\n\nYour Bera API verification code is: '+code+'\n\nIt expires in 10 minutes. If you did not request this, ignore this email — no account will be created. Never share this code.\n\nNeed help? WhatsApp +254 116 763 755\nberatech.loc.cc',
  otpEmailHtml(code))}


// ---- Cash invoice / receipt (idempotent per order) ----
function invoiceNumber(ref,paidAt){const y=String(paidAt||new Date().toISOString()).slice(0,4);return 'BERA-'+y+'-'+bcrypto.createHash('sha256').update(String(ref)).digest('hex').slice(0,6).toUpperCase()}
function invoicePlanLabel(plan){return plan==='unlimited'?'Bera API Unlimited — 1 year':'Bera API Starter — 1 month'}
function invoiceMethod(inv){return inv.provider==='paystack'?'Card (Paystack)':'M-Pesa'}
function invoiceReceiptLabel(inv){return inv.provider==='paystack'?'Paystack reference':'M-Pesa transaction code'}
async function ensureInvoice(order,rec,email){
 if(!order||!order.ref||!PLANS[order.plan])return null;
 const path='invoices/'+order.ref+'.json';
 let inv=storageReady()?await blobGetJson(path).catch(()=>null):null;
 const receipt=order.receipt||null;
 if(!inv){
  inv={number:invoiceNumber(order.ref,order.paidAt),ref:order.ref,plan:order.plan,
   amount:order.amount||PLANS[order.plan].price,provider:order.provider||'daraja',
   receipt,phone:order.phone||'',email:email||order.email||'',
   maskedKey:maskKey(rec?rec.key:order.key),expiresAt:rec?rec.expiresAt:(order.expiresAt||null),
   paidAt:order.paidAt||new Date().toISOString(),createdAt:new Date().toISOString(),emailedAt:null};
  if(storageReady())await blobPutJson(path,inv);
 }else{
  let changed=false;
  if(receipt&&inv.receipt!==receipt){inv.receipt=receipt;changed=true}
  if(email&&!inv.email){inv.email=email;changed=true}
  if(rec&&rec.expiresAt&&inv.expiresAt!==rec.expiresAt){inv.expiresAt=rec.expiresAt;changed=true}
  if(changed&&storageReady())await blobPutJson(path,inv);
 }
 return inv}
function invoiceHtml(inv,opts={}){
 const test=!!opts.test;
 const rows=[
  ['Invoice number',inv.number],['Date',String(inv.paidAt||'').replace('T',' ').slice(0,16)+' UTC'],
  ['Billed to',inv.email||inv.phone||'Bera API customer'],
  ['Item',invoicePlanLabel(inv.plan)],['Includes','Movies, Sports, Live TV, Novels, Music & Lyrics'],
  ['Payment method',invoiceMethod(inv)],[invoiceReceiptLabel(inv),inv.receipt||'Pending confirmation'],
  ['API key (masked)',inv.maskedKey||'BERA-••••••'],
  ['Key expires',inv.expiresAt?String(inv.expiresAt).slice(0,10):'—'],
  ['Total paid','KES '+Number(inv.amount).toLocaleString('en-KE')],['Balance','KES 0']];
 const trs=rows.map(r=>'<tr><td style="padding:10px 14px;border-bottom:1px solid #1d2c3f;color:#93a5ba;font:13px Arial">'+escHtml(r[0])+'</td><td style="padding:10px 14px;border-bottom:1px solid #1d2c3f;color:#f2f6fb;font:700 14px Arial;text-align:right;word-break:break-all">'+escHtml(r[1])+'</td></tr>').join('');
 return '<!doctype html><html><body style="margin:0;padding:24px 12px;background:#070b12;font-family:Arial,Helvetica,sans-serif">'
 +'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">'
 +'<table role="presentation" width="540" style="max-width:540px;width:100%;background:#0e1622;border:1px solid #1d2c3f;border-radius:18px;overflow:hidden" cellpadding="0" cellspacing="0">'
 +'<tr><td style="background:#070b12;padding:22px 24px;border-bottom:3px solid #e50914"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td valign="top" width="58%" style="white-space:nowrap"><span style="display:inline-block;background:#e50914;color:#fff;font:800 16px Arial;border-radius:8px;padding:6px 8px;white-space:nowrap">B&#9654;</span>&nbsp;<span style="color:#fff;font:800 20px Arial;vertical-align:middle;white-space:nowrap">Bera&nbsp;Tech</span>'
 +'<div style="color:#93a5ba;font:13px Arial;margin-top:8px;white-space:nowrap">Bera API &mdash; beratech.loc.cc</div>'
 +'<h1 style="margin:16px 0 6px;font:800 22px Arial;color:#f2f6fb;white-space:nowrap">'+(test?'[TEST] ':'')+'Invoice / Receipt</h1>'
 +'<span style="display:inline-block;background:#14532d;color:#22c55e;border:1px solid #22c55e;font:800 12px Arial;letter-spacing:2px;border-radius:999px;padding:5px 12px;white-space:nowrap">PAID</span></td>'
 +'<td valign="top" align="right" width="42%" style="padding-top:28px;white-space:nowrap"><div style="display:inline-block;border:4px solid #22c55e;outline:2px solid rgba(34,197,94,.45);outline-offset:3px;border-radius:8px;color:#22c55e;font:900 34px/1 Arial,Helvetica,sans-serif;letter-spacing:4px;padding:10px 12px 10px 16px;opacity:.92;white-space:nowrap;-webkit-transform:rotate(-12deg);-ms-transform:rotate(-12deg);transform:rotate(-12deg)">PAID</div></td></tr></table></td></tr>'
 +'<tr><td style="padding:24px 30px"><p style="margin:0 0 18px;font:15px/1.6 Arial;color:#c7d3e4">'+(test?'This is a sample invoice with sample data. No payment was taken.':'Thank you for your payment. Your Bera API key is active.')+'</p>'
 +'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b1220;border:1px solid #1d2c3f;border-radius:12px;overflow:hidden">'+trs+'</table>'
 +'<p style="margin:22px 0 0;text-align:center"><a href="https://beratech.loc.cc/account#key" style="display:inline-block;background:#e50914;color:#fff;font:700 15px Arial;text-decoration:none;padding:13px 24px;border-radius:10px">View my API key</a> '
 +'<a href="https://beratech.loc.cc/account#payments" style="display:inline-block;background:#16243c;color:#f2f6fb;font:700 15px Arial;text-decoration:none;padding:13px 24px;border-radius:10px">Download PDF invoice</a></p>'
 +'<p style="margin:16px 0 0;font:12px/1.6 Arial;color:#93a5ba;text-align:center">Full API key is never shown on an invoice. Keep this receipt with your '+escHtml(invoiceReceiptLabel(inv).toLowerCase())+' as proof of payment.</p></td></tr>'
 +'<tr><td style="background:#0b1220;padding:18px 30px;font:13px/1.7 Arial;color:#93a5ba">Need help? WhatsApp <a href="https://wa.me/254116763755" style="color:#f2f6fb;text-decoration:none;font-weight:700">+254 116 763 755</a><br><a href="https://beratech.loc.cc" style="color:#93a5ba;text-decoration:none">beratech.loc.cc</a> &middot; Movies &middot; Sports &middot; Live TV &middot; Novels</td></tr>'
 +'</table></td></tr></table></body></html>'}
function invoiceText(inv,opts={}){
 return 'Bera Tech — Bera API\n'+(opts.test?'[TEST] ':'')+'Invoice / Receipt — PAID\n\n'
 +'Invoice number: '+inv.number+'\nDate: '+String(inv.paidAt||'').replace('T',' ').slice(0,16)+' UTC\n'
 +'Billed to: '+(inv.email||inv.phone||'Bera API customer')+'\nItem: '+invoicePlanLabel(inv.plan)+'\n'
 +'Includes: Movies, Sports, Live TV, Novels, Music & Lyrics\nPayment method: '+invoiceMethod(inv)+'\n'
 +invoiceReceiptLabel(inv)+': '+(inv.receipt||'Pending confirmation')+'\nAPI key (masked): '+(inv.maskedKey||'BERA-••••••')+'\n'
 +'Key expires: '+(inv.expiresAt?String(inv.expiresAt).slice(0,10):'—')+'\nTotal paid: KES '+inv.amount+'\nBalance: KES 0\n\n'
 +'View my API key: https://beratech.loc.cc/account#key\nDownload PDF invoice: https://beratech.loc.cc/account#payments\n'
 +'Need help? WhatsApp +254 116 763 755\nberatech.loc.cc'}
async function sendInvoiceEmail(inv,opts={}){
 const to=String(opts.to||inv.email||'').trim().toLowerCase();
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to))throw new Error('invoice email missing');
 await sendEmail(to,(opts.test?'[TEST] ':'')+'Bera API invoice '+inv.number+' — PAID KES '+inv.amount,invoiceText(inv,opts),invoiceHtml(inv,opts));
 return to}
async function maybeEmailInvoice(order,rec,email){
 try{
  const inv=await ensureInvoice(order,rec,email);
  if(!inv||inv.emailedAt)return inv;
  // Wait for the real M-Pesa code / Paystack reference before emailing proof.
  if(!inv.receipt)return inv;
  let to=inv.email;
  if(!to&&order.userId){const u=await loadUser(order.userId);if(u)to=u.email}
  if(!to)return inv;
  await sendInvoiceEmail(inv,{to});
  inv.email=to;inv.emailedAt=new Date().toISOString();
  if(storageReady())await blobPutJson('invoices/'+inv.ref+'.json',inv);
  audit(to,'invoice-emailed',inv.number+' ref '+inv.ref);
  return inv;
 }catch(e){console.error('invoice email',e.message);addAlert('invoice-email-failed','Invoice email failed ref '+(order&&order.ref)+': '+String(e.message||e).slice(0,140));return null}}
function invoicePdf(inv){
 const lines=['BERA TECH','Bera API - beratech.loc.cc','','INVOICE / RECEIPT - PAID','',
  'Invoice number: '+inv.number,'Date: '+String(inv.paidAt||'').replace('T',' ').slice(0,16)+' UTC',
  'Billed to: '+(inv.email||inv.phone||'Bera API customer'),'Item: '+invoicePlanLabel(inv.plan).replace('—','-'),
  'Includes: Movies, Sports, Live TV, Novels, Music & Lyrics','Payment method: '+invoiceMethod(inv),
  invoiceReceiptLabel(inv)+': '+(inv.receipt||'Pending confirmation'),'API key (masked): '+(inv.maskedKey||'BERA-******').replace(/•/g,'*'),
  'Key expires: '+(inv.expiresAt?String(inv.expiresAt).slice(0,10):'-'),'Total paid: KES '+inv.amount,'Balance: KES 0','',
  'View my API key: https://beratech.loc.cc/account#key','Need help? WhatsApp +254 116 763 755'];
 const esc=t=>String(t).replace(/[^\x20-\x7e]/g,'-').replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
 let content='BT /F1 20 Tf 56 780 Td ('+esc(lines[0])+') Tj ET\n';
 lines.slice(1).forEach((l,i)=>{content+='BT /F1 '+(i===3?16:12)+' Tf 56 '+(752-i*24)+' Td ('+esc(l)+') Tj ET\n'});
 // Big rotated PAID stamp, top-right (green border + bold text, -12 degrees)
 content+='q 0.9781 -0.2079 0.2079 0.9781 360 700 cm 0.13 0.77 0.37 RG 0.13 0.77 0.37 rg 4 w 0 0 170 62 re S 1.5 w 5 5 160 52 re S BT /F2 42 Tf 22 14 Td (PAID) Tj ET Q\n';
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
  '<< /Length '+Buffer.byteLength(content)+' >>\nstream\n'+content+'endstream',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'];
 let pdf='%PDF-1.4\n';const offsets=[];
 objs.forEach((o,i)=>{offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});
 const xref=Buffer.byteLength(pdf);
 pdf+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
 pdf+='trailer\n<< /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
 return Buffer.from(pdf,'latin1')}
function sendInvoicePdf(res,inv){
 const pdf=invoicePdf(inv);
 res.writeHead(200,{'content-type':'application/pdf','content-length':pdf.length,
  'content-disposition':'attachment; filename="'+inv.number+'.pdf"','cache-control':'private, no-store'});
 res.end(pdf)}

// ---- Branded lifecycle emails: gifts, promos, expiry reminders, terms ----
function escHtml(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function brandedEmailHtml(o){
 const paras=String(o.body||'').split(/\n{2,}/).filter(Boolean).map(t=>'<p style="margin:0 0 16px;font:15px/1.65 Arial;color:#43506b">'+escHtml(t).replace(/\n/g,'<br>')+'</p>').join('');
 const hl=o.highlight?'<div style="background:#0b1226;border:1px solid #24365e;border-radius:12px;padding:18px;text-align:center;margin:6px 0 20px"><div style="font:700 12px Arial;letter-spacing:2px;color:#93a7cf">'+escHtml(o.highlightLabel||'')+'</div><div style="font:800 24px Arial;color:#fff;word-break:break-all;margin-top:6px;-webkit-user-select:all;user-select:all">'+escHtml(o.highlight)+'</div><div style="font:12px Arial;color:#93a7cf;margin-top:8px">Tap and hold to copy'+(o.copyUrl?' &middot; or use the copy button in your account':'')+'</div>'+(o.copyUrl?'<p style="margin:14px 0 0"><a href="'+escHtml(o.copyUrl)+'" style="display:inline-block;background:#fff;color:#0b1226;font:700 14px Arial;text-decoration:none;padding:10px 22px;border-radius:9px">'+escHtml(o.copyLabel||'Copy in my account')+'</a></p>':'')+'</div>':'';
 const cta=o.ctaUrl?'<p style="margin:24px 0 4px;text-align:center"><a href="'+escHtml(o.ctaUrl)+'" style="display:inline-block;background:#2563eb;color:#fff;font:700 15px Arial;text-decoration:none;padding:13px 28px;border-radius:10px">'+escHtml(o.ctaLabel||'Open Bera API')+'</a></p>':'';
 const unsub=o.unsubscribeUrl?'<br><a href="'+escHtml(o.unsubscribeUrl)+'" style="color:#7a869e;text-decoration:underline">Unsubscribe from '+(o.category==='reminders'?'renewal reminders':'promotional emails')+'</a>':'';
 return '<!doctype html><html><body style="margin:0;padding:24px 12px;background:#eef1f7;font-family:Arial,Helvetica,sans-serif">'
 +'<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">'
 +'<table role="presentation" width="520" style="max-width:520px;width:100%;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 8px 30px rgba(10,20,50,.12)" cellpadding="0" cellspacing="0">'
 +'<tr><td style="background:#070d1f;padding:26px 32px"><span style="display:inline-block;background:#2563eb;color:#fff;font:800 18px Arial;border-radius:9px;padding:7px 10px">B&#9654;</span> <span style="color:#fff;font:800 22px Arial;vertical-align:middle">Bera Tech</span><div style="color:#93a7cf;font:13px Arial;margin-top:8px">Bera API &mdash; beratech.loc.cc</div></td></tr>'
 +'<tr><td style="padding:32px"><h1 style="margin:0 0 14px;font:800 24px Arial;color:#0b1226">'+escHtml(o.title||o.subject||'Bera API')+'</h1>'+paras+hl+cta+'</td></tr>'
 +'<tr><td style="background:#f4f7fc;padding:18px 32px;font:13px/1.7 Arial;color:#5b6a87">Need help? WhatsApp <a href="https://wa.me/254116763755" style="color:#2563eb;text-decoration:none;font-weight:700">+254 116 763 755</a><br><a href="https://beratech.loc.cc" style="color:#2563eb;text-decoration:none">beratech.loc.cc</a> &middot; Movies &middot; Sports &middot; Live TV &middot; Novels'+unsub+'</td></tr>'
 +'</table></td></tr></table></body></html>'}
function emailPrefPath(email){return 'email-prefs/'+bcrypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0,32)+'.json'}
async function emailPrefs(email){const p=storageReady()?await blobGetJson(emailPrefPath(email)).catch(()=>null):null;return{promo:!p||p.promo!==false,reminders:!p||p.reminders!==false}}
function unsubToken(email,cat){return bcrypto.createHmac('sha256',sessionSecret()).update('unsub.'+String(email).trim().toLowerCase()+'.'+cat).digest('hex').slice(0,32)}
function unsubUrl(email,cat){return 'https://beratech.loc.cc/api/email/unsubscribe?e='+encodeURIComponent(email)+'&c='+cat+'&t='+unsubToken(email,cat)}
async function sendBrandedEmail(to,o){
 const email=String(to||'').trim().toLowerCase();
 if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))throw new Error('bad email');
 const cat=o.category||'notice';
 if(cat==='promo'||cat==='reminders'){const prefs=await emailPrefs(email);if(!prefs[cat])return{skipped:'opted-out'}}
 const unsub=(cat==='promo'||cat==='reminders')?unsubUrl(email,cat):null;
 const text='Bera Tech — Bera API\n\n'+(o.title||o.subject)+'\n\n'+String(o.body||'')+(o.highlight?'\n\n'+(o.highlightLabel||'')+': '+o.highlight:'')+(o.ctaUrl?'\n\n'+(o.ctaLabel||'Open')+': '+o.ctaUrl:'')+'\n\nNeed help? WhatsApp +254 116 763 755\nberatech.loc.cc'+(unsub?'\nUnsubscribe: '+unsub:'');
 await sendEmail(email,o.subject,text,brandedEmailHtml({...o,category:cat,unsubscribeUrl:unsub}));
 return{sent:true}}
async function emailSettings(){const s=storageReady()?await blobGetJson('admin/email-settings.json').catch(()=>null):null;
 return{autoReminders:!s||s.autoReminders!==false,reminderDays:(s&&Array.isArray(s.reminderDays)&&s.reminderDays.length?s.reminderDays:[7,3,1]).map(Number).filter(d=>d>=0&&d<=60),lastReminderRun:(s&&s.lastReminderRun)||null}}
async function audienceEmails(kind){
 const users=await listBlobJson('users/',1000);
 const byId=new Map(users.map(u=>[u.id,String(u.email||'').toLowerCase()]));
 if(kind==='all')return[...new Set(users.map(u=>String(u.email||'').toLowerCase()).filter(e=>e.includes('@')))];
 const keys=await listBlobJson('keys/',1000);
 const out=new Set();
 for(const k of keys){if(k.revoked||k.plan==='test')continue;
  if(kind==='active'&&Date.parse(k.expiresAt)<=Date.now())continue;
  const e=String(k.email||byId.get(k.userId)||'').toLowerCase();if(e.includes('@'))out.add(e)}
 return[...out]}
async function runExpiryReminders(opts={}){
 const settings=await emailSettings();
 if(!opts.force&&!settings.autoReminders)return{skipped:'auto reminders off',sent:0};
 const users=await listBlobJson('users/',1000),byId=new Map(users.map(u=>[u.id,String(u.email||'').toLowerCase()]));
 const keys=await listBlobJson('keys/',1000);
 let sent=0,skipped=0,due=[];
 for(const k of keys){if(k.revoked||k.plan==='test'||!k.expiresAt)continue;
  const email=String(k.email||byId.get(k.userId)||'').toLowerCase();if(!email.includes('@'))continue;
  const ms=Date.parse(k.expiresAt)-Date.now(),days=Math.ceil(ms/864e5);
  const bucket=ms<=0?(ms>-864e5?0:null):(settings.reminderDays.includes(days)?days:null);
  if(bucket===null)continue;
  const marker='email-reminders/'+(k._hash||keyHash(k.key||''))+'-'+bucket+'-'+String(k.expiresAt).slice(0,10)+'.json';
  if(await blobGetJson(marker).catch(()=>null)){skipped++;continue}
  due.push({email:maskEmailFull(email),plan:k.plan,daysLeft:Math.max(0,days),expiresAt:k.expiresAt});
  if(opts.dryRun)continue;
  try{const r=await sendBrandedEmail(email,{category:'reminders',
    subject:bucket===0?'Your Bera API key has expired':'Your Bera API key expires in '+bucket+' day'+(bucket===1?'':'s'),
    title:bucket===0?'Your key has expired':'Renew before your key expires',
    body:'Hello,\n\nYour Bera API '+(k.plan==='starter'?'Starter':'Unlimited')+' key '+(bucket===0?'expired on ':'expires in '+bucket+' day'+(bucket===1?'':'s')+', on ')+String(k.expiresAt).replace('T',' ').slice(0,16)+' UTC.\n\nRenew now so your Movies, Sports, Live TV and Novels requests keep working without interruption.',
    ctaLabel:'Renew my key',ctaUrl:'https://beratech.loc.cc/pricing'});
   await blobPutJson(marker,{email,plan:k.plan,bucket,expiresAt:k.expiresAt,sentAt:new Date().toISOString(),result:r});
   if(r.sent)sent++;else skipped++}catch(e){skipped++;console.error('expiry reminder',maskEmailFull(email),e.message)}}
 if(!opts.dryRun&&storageReady()){const s=await emailSettings();await blobPutJson('admin/email-settings.json',{...s,lastReminderRun:new Date().toISOString()})}
 return{sent,skipped,due,dryRun:!!opts.dryRun}}

const otpHits=new Map();
const reqLog=[],fraudEvents=[],loginFails=new Map(),burst=new Map(),keyIps=new Map(),invalidByIp=new Map();
let statsCache=null,statsDirty=0,statsFlushAt=0;
function sameIp(a,b){const n=x=>String(x||'').trim().toLowerCase().replace(/^::ffff:/,'');
 const x=n(a),y=n(b);if(x===y)return true;
 const loop=v=>v==='::1'||v==='127.0.0.1'||v==='localhost';return loop(x)&&loop(y)}
function ipOf(req){return String(req.headers['x-vercel-forwarded-for']||req.headers['x-real-ip']||req.headers['x-forwarded-for']||req.socket?.remoteAddress||'anon').split(',')[0].trim()}
const invalidKeyHits=new Map(),ipRate=new Map(),registerHits=new Map();
function rateHit(map,key,limit,windowMs){const now=Date.now();const arr=(map.get(key)||[]).filter(t=>now-t<windowMs);arr.push(now);map.set(key,arr);if(map.size>5000)for(const[k,v]of map)if(!v.length||now-v[v.length-1]>windowMs)map.delete(k);return arr.length>limit}
function invalidKeyLimited(req){const arr=invalidKeyHits.get(ipHash(ipOf(req)))||[];return arr.filter(t=>Date.now()-t<600000).length>=30}
function noteInvalidKey(req){rateHit(invalidKeyHits,ipHash(ipOf(req)),1e9,600000)}
function ipHash(ip){return bcrypto.createHash('sha256').update(ip).digest('hex').slice(0,10)}
// ---- Abuse blocklist (Blob-persisted, admin-managed) ----
let blockCache=null,blockCacheAt=0;
function deviceFp(req){return bcrypto.createHash('sha256').update(String(req.headers['user-agent']||'')+'|'+String(req.headers['accept-language']||'')).digest('hex').slice(0,16)}
async function loadBlocks(force){
 if(!force&&blockCache&&Date.now()-blockCacheAt<30000)return blockCache;
 const saved=storageReady()?await blobGetJson('admin/blocklist.json'):null;
 blockCache=Array.isArray(saved)?saved:(blockCache||[]);blockCacheAt=Date.now();return blockCache}
async function saveBlocks(list){blockCache=list;blockCacheAt=Date.now();
 if(storageReady())await blobPutJson('admin/blocklist.json',list)}
function activeBlock(list,type,value){const now=Date.now();
 return list.find(b=>b.active&&b.type===type&&b.value===value&&(!b.expiresAt||Date.parse(b.expiresAt)>now))||null}
async function blockCheck(req,{key,userId}={}){
 try{if(await isAdmin(req))return null}catch(e){}
 const list=await loadBlocks();
 return activeBlock(list,'ip',ipOf(req))||activeBlock(list,'device',deviceFp(req))
  ||(key?activeBlock(list,'key',String(key).toUpperCase()):null)
  ||(userId?activeBlock(list,'user',userId):null)}
// ---- Region restrictions (admin-managed, Blob-persisted) ----
// Country comes from Vercel geo headers. Rules: global, per API key, per user.
// mode 'block' = listed countries denied; mode 'allow' = only listed countries
// allowed (unknown country denied under allowlist). Admin/status/payments exempt.
let regionCache=null,regionCacheAt=0;
function countryOf(req){const c=String(req.headers['x-vercel-ip-country']||req.headers['cf-ipcountry']||req.headers['x-country-code']||'').trim().toUpperCase();return /^[A-Z]{2}$/.test(c)&&c!=='XX'?c:null}
async function loadRegions(force){
 if(!force&&regionCache&&Date.now()-regionCacheAt<30000)return regionCache;
 const saved=storageReady()?await blobGetJson('admin/region-restrictions.json'):null;
 regionCache=saved&&typeof saved==='object'?{global:saved.global||null,keys:saved.keys||{},users:saved.users||{}}:(regionCache||{global:null,keys:{},users:{}});
 regionCacheAt=Date.now();return regionCache}
async function saveRegions(r){regionCache=r;regionCacheAt=Date.now();
 if(storageReady())await blobPutJson('admin/region-restrictions.json',r)}
function regionDenied(rule,country){
 if(!rule||!rule.mode||rule.mode==='off'||!Array.isArray(rule.countries)||!rule.countries.length)return null;
 if(rule.mode==='block'&&country&&rule.countries.includes(country))return{mode:'block',country,countries:rule.countries};
 if(rule.mode==='allow'&&(!country||!rule.countries.includes(country)))return{mode:'allow',country:country||'unknown',countries:rule.countries};
 return null}
async function regionCheck(req,{key,userId,globalOnly}={}){
 const r=await loadRegions();const country=countryOf(req);
 const g=regionDenied(r.global,country);if(g)return{scope:'global',...g};
 if(globalOnly)return null;
 if(key){const d=regionDenied(r.keys[keyHash(key)],country);if(d)return{scope:'key',...d}}
 if(userId){const d=regionDenied(r.users[userId],country);if(d)return{scope:'user',...d}}
 return null}
function region403(res,d){return json(res,403,{error:'Access not available in your region ('+d.country+') — contact support if this is a mistake',regionRestricted:true,country:d.country,scope:d.scope,pricing:'https://beratech.loc.cc/pricing'})}
function categoryOf(p){if(p.startsWith('/api/movies/'))return 'movies';if(p.startsWith('/api/sports/'))return 'sports';if(p.startsWith('/api/tv'))return 'tv';if(p.startsWith('/api/novels'))return 'novels';if(p.startsWith('/api/music/'))return 'music';if(p.startsWith('/api/keys/'))return 'keys';if(p.startsWith('/api/admin/'))return 'admin';const m=p.match(/^\/api\/([^/]+)/);return m?m[1]:'web'}
async function loadStats(){
 const d=today();
 if(statsCache&&statsCache.date===d)return statsCache;
 const saved=storageReady()?await blobGetJson('admin/stats-'+d+'.json'):null;
 statsCache=saved&&saved.date===d?saved:{date:d,total:0,byCategory:{},byStatus:{},byPlan:{},byKey:{},byIp:{},hours:Array(24).fill(0)};
 for(const f of ['byCategory','byStatus','byPlan','byKey','byIp','endpoints','searchTerms','movieKinds','sportsKinds'])statsCache[f]=statsCache[f]||{};
 statsCache.lat=statsCache.lat||[];statsCache.hours=statsCache.hours||Array(24).fill(0);
 return statsCache}
async function flushStats(force){
 if(!storageReady()||!statsCache)return;
 if(!force&&(statsDirty<20&&Date.now()-statsFlushAt<60000))return;
 statsDirty=0;statsFlushAt=Date.now();
 try{await blobPutJson('admin/stats-'+statsCache.date+'.json',statsCache)}catch(e){}}
async function addFraud(type,detail,req){
 const ev={type,detail,ip:ipHash(ipOf(req)),rawIp:ipOf(req),fp:deviceFp(req),country:countryOf(req),at:new Date().toISOString()};
 fraudEvents.unshift(ev);if(fraudEvents.length>200)fraudEvents.length=200;
 if(storageReady()){try{const old=await blobGetJson('admin/fraud.json')||[];old.unshift(ev);await blobPutJson('admin/fraud.json',old.slice(0,200))}catch(e){}}
 return ev}
function logRequest(req,res,p,u){
 const started=Date.now();
 res.on('finish',async()=>{
  try{
   const ip=ipOf(req),key=(req.headers['x-api-key']||u.searchParams.get('api_key')||'').toUpperCase();
   const entry={at:new Date().toISOString(),method:req.method,path:p,status:res.statusCode,ms:Date.now()-started,ip:ipHash(ip),rawIp:ip,fp:deviceFp(req),country:countryOf(req),key:key?('BERA-••••'+key.slice(-2)):null,plan:res.getHeader('x-ratelimit-plan')||null};
   reqLog.unshift(entry);if(reqLog.length>300)reqLog.length=300;
   const st=await loadStats();st.total++;
   const cat=categoryOf(p);st.byCategory[cat]=(st.byCategory[cat]||0)+1;
   const sc=String(Math.floor(res.statusCode/100))+'xx';st.byStatus[sc]=(st.byStatus[sc]||0)+1;
   if(entry.plan)st.byPlan[entry.plan]=(st.byPlan[entry.plan]||0)+1;
   if(key)st.byKey['BERA-••••'+key.slice(-2)]=(st.byKey['BERA-••••'+key.slice(-2)]||0)+1;
   st.byIp[entry.ip]=(st.byIp[entry.ip]||0)+1;
   st.ipInfo=st.ipInfo||{};const ua=uaInfo(req.headers['user-agent']);
   const ii=st.ipInfo[entry.ip]||{ip,count:0};ii.count++;ii.lastAt=entry.at;ii.device=ua.device;ii.browser=ua.browser;ii.os=ua.os;ii.fp=deviceFp(req);st.ipInfo[entry.ip]=ii;
   if(key){st.keyInfo=st.keyInfo||{};const ki=st.keyInfo[key]||{ips:{},devices:{},count:0,lastAt:null};
    ki.count++;ki.lastAt=entry.at;ki.lastIp=ip;
    const kip=ki.ips[ip]||{count:0};kip.count++;kip.lastAt=entry.at;ki.ips[ip]=kip;
    const kd=ki.devices[ii.fp]||{count:0,device:ua.device,browser:ua.browser,os:ua.os};kd.count++;kd.lastAt=entry.at;kd.lastIp=ip;ki.devices[ii.fp]=kd;
    st.keyInfo[key]=ki}
   st.hours[new Date().getUTCHours()]++;
   if(p.startsWith('/api/')&&p!=='/api/track'){
    st.endpoints[p]=(st.endpoints[p]||0)+1;
    if(st.lat.length<2000)st.lat.push(entry.ms);
    if(p==='/api/movies/search'&&res.statusCode<400){st.movieKinds.search=(st.movieKinds.search||0)+1;
     const q=String(u.searchParams.get('q')||'').toLowerCase().trim().slice(0,60);
     if(q&&(st.searchTerms[q]||Object.keys(st.searchTerms).length<200))st.searchTerms[q]=(st.searchTerms[q]||0)+1}
    else if(res.statusCode<400&&(/\/api\/movies\/(stream|play)\//.test(p)||p==='/api/movies/stream'))st.movieKinds.stream=(st.movieKinds.stream||0)+1;
    else if(res.statusCode<400&&p.startsWith('/api/movies/download'))st.movieKinds.download=(st.movieKinds.download||0)+1;
    if(p.startsWith('/api/sports/')&&res.statusCode<400){const sk=p.includes('/news')?'news':p.includes('/highlights')?'highlights':p.includes('/replays')?'replays':p.includes('/streams')||p.includes('/channels')?'streams':p.includes('/live')?'live':p.includes('/search')?'search':'data';st.sportsKinds[sk]=(st.sportsKinds[sk]||0)+1}
   }
   statsDirty++;flushStats(false);
   // fraud heuristics
   const now=Date.now(),bk=(key||entry.ip);
   const arr=(burst.get(bk)||[]).filter(t=>now-t<60000);arr.push(now);burst.set(bk,arr);
   if(arr.length===61)addFraud('burst',(key?'key ••••'+key.slice(-2):'IP '+entry.ip)+' over 60 requests/minute',req);
   if(key&&res.statusCode!==401){
     const set=keyIps.get(key)||new Set();const before=set.size;set.add(entry.ip);keyIps.set(key,set);
     if(before<=3&&set.size>3)addFraud('key-sharing','Key BERA-••••'+key.slice(-2)+' used from '+set.size+' different IPs today',req)}
   if(p.startsWith('/api/movies/')&&res.statusCode===401&&key){
     const n=(invalidByIp.get(entry.ip)||0)+1;invalidByIp.set(entry.ip,n);
     if(n===6)addFraud('invalid-keys','IP '+entry.ip+' tried '+n+' invalid/expired/revoked keys',req)}
   if(res.statusCode===429&&st.byIp[entry.ip]&&st.byIp[entry.ip]%200===0)addFraud('quota-abuse','IP '+entry.ip+' at '+st.byIp[entry.ip]+' requests today, hitting limits',req);
  }catch(e){}})}
const listCache=new Map();
async function listBlobJson(prefix,cap){
 const ck=prefix+':'+(cap||500),cc=listCache.get(ck);
 if(cc&&Date.now()-cc.t<60000)return kvClone(cc.v);
 const byPath=new Map();
 if(dbUrl()){try{await pgInit();const r=await pg().query('SELECT key,value FROM bera_kv WHERE key LIKE $1 ORDER BY key LIMIT $2',[prefix.replace(/[%_\\]/g,'\\$&')+'%',cap||500]);
   for(const row of r.rows){const v=row.value;if(v&&typeof v==='object'){if(v.key)v.key=decField(v.key);v._path=row.key;const m=String(row.key).match(/^keys\/([a-f0-9]{64})\.json$/);if(m)v._hash=m[1]}byPath.set(row.key,v)}}catch(e){console.error('kvList',prefix,e.message)}}
 if(blob&&(!dbUrl()||byPath.size===0)){try{const l=await blob.list({prefix,limit:cap||500,token:blobToken()});
   for(const b of l.blobs){if(byPath.has(b.pathname))continue;const v=await blobGetJson(b.pathname);if(v){v._path=b.pathname;byPath.set(b.pathname,v)}}}catch(e){}}
 const out=[...byPath.values()];listCache.set(ck,{t:Date.now(),v:kvClone(out)});return out}

// ---- Visitor analytics: anonymous beacon, daily aggregates in Blob ----
// History before this shipped is unknown; trackingSince is set on first beacon.
// Best-effort on serverless: concurrent instances can overwrite each other's
// daily aggregate writes, so counts are a floor, not exact.
let analyticsCache=null,analyticsDate=null,recentCache=null,trackRate=new Map();
function uaInfo(ua){
 ua=String(ua||'');
 const device=/iPad|Tablet/i.test(ua)?'tablet':/Mobi|Android|iPhone/i.test(ua)?'mobile':'desktop';
 const browser=/Edg\//.test(ua)?'Edge':/OPR\/|Opera/.test(ua)?'Opera':/Chrome\//.test(ua)?'Chrome':/Firefox\//.test(ua)?'Firefox':/Safari\//.test(ua)?'Safari':'other';
 const os=/Android/i.test(ua)?'Android':/iPhone|iPad|iOS/i.test(ua)?'iOS':/Windows/i.test(ua)?'Windows':/Mac OS/i.test(ua)?'macOS':/Linux/i.test(ua)?'Linux':'other';
 return{device,browser,os}}
function emptyDay(d){return{date:d,pageViews:0,visitors:{},sessions:{},newVisitors:0,returningVisitors:0,pages:{},referrers:{},countries:{},cities:{},devices:{},browsers:{},oses:{},pricingViews:0,buyClicks:0,buyAttempts:0}}
async function loadAnalyticsDay(d){
 if(analyticsCache&&analyticsDate===d)return analyticsCache;
 const saved=storageReady()?await blobGetJson('analytics/day-'+d+'.json'):null;
 analyticsCache=saved&&saved.date===d?{...emptyDay(d),...saved}:emptyDay(d);analyticsDate=d;return analyticsCache}
async function trackRoute(req,res){
 if(req.method!=='POST')return json(res,405,{error:'POST only'});
 const ipH=ipHash(ipOf(req)),now=Date.now();
 const hits=(trackRate.get(ipH)||[]).filter(t=>now-t<60000);hits.push(now);trackRate.set(ipH,hits);
 if(hits.length>60)return json(res,429,{error:'too many beacons'});
 const b=await readBody(req);
 const vid=String(b.vid||''),sid=String(b.sid||''),page=String(b.page||'').slice(0,200);
 const event=['pageview','buy_click','buy_attempt'].includes(b.event)?b.event:'pageview';
 if(!/^[A-Za-z0-9-]{8,64}$/.test(vid)||!/^[A-Za-z0-9-]{8,64}$/.test(sid)||!page.startsWith('/')||page.startsWith('/admin'))
  return json(res,400,{error:'invalid beacon'});
 let referrer='direct';try{if(b.referrer){const r=new URL(String(b.referrer));referrer=r.hostname===req.headers.host?'internal':r.hostname}}catch(e){}
 const {device,browser,os}=uaInfo(req.headers['user-agent']);
 const country=String(req.headers['x-vercel-ip-country']||'unknown').slice(0,8);
 let city='';try{city=decodeURIComponent(String(req.headers['x-vercel-ip-city']||'')).slice(0,60)}catch(e){}
 const vidH=bcrypto.createHash('sha256').update(vid).digest('hex').slice(0,16);
 const sidH=bcrypto.createHash('sha256').update(sid).digest('hex').slice(0,16);
 const day=await loadAnalyticsDay(today());
 const isNewVisitor=!day.visitors[vidH];
 if(event==='pageview'){
  day.pageViews++;
  if(isNewVisitor){if(Object.keys(day.visitors).length<5000)day.visitors[vidH]=b.newVisitor?1:2;
   if(b.newVisitor)day.newVisitors++;else day.returningVisitors++}
  if(Object.keys(day.sessions).length<5000)day.sessions[sidH]=1;
  const bump=(o,k)=>{if(k&&(o[k]||Object.keys(o).length<200))o[k]=(o[k]||0)+1};
  bump(day.pages,page.split('?')[0]);bump(day.referrers,referrer);bump(day.countries,country);
  if(city)bump(day.cities,city);bump(day.devices,device);bump(day.browsers,browser);bump(day.oses,os);
  if(page.startsWith('/pricing'))day.pricingViews++;
 }else if(event==='buy_click')day.buyClicks++;
 else day.buyAttempts++;
 if(storageReady()){
  try{
   if(!await blobGetJson('analytics/meta.json'))await blobPutJson('analytics/meta.json',{since:new Date().toISOString()});
   await blobPutJson('analytics/day-'+day.date+'.json',day);
   if(event==='pageview'){
    if(!recentCache)recentCache=await blobGetJson('analytics/recent.json')||[];
    recentCache.unshift({at:new Date().toISOString(),page:page.split('?')[0],country,city:city||undefined,device,browser,os,referrer,newVisitor:!!b.newVisitor,visitor:vidH,ip:ipH});
    recentCache=recentCache.slice(0,200);
    await blobPutJson('analytics/recent.json',recentCache);
   }
  }catch(e){console.error('analytics persist',e.message)}
 }
 return json(res,200,{tracked:true})}
function topOf(obj,n){return Object.entries(obj||{}).sort((a,b)=>b[1]-a[1]).slice(0,n||10).map(([name,count])=>({name,count}))}
async function analyticsSummary(days){
 const now=Date.now(),rows=[];
 for(let i=days-1;i>=0;i--){const d=new Date(now-i*864e5).toISOString().slice(0,10);
  rows.push(d===today()?await loadAnalyticsDay(d):(storageReady()?await blobGetJson('analytics/day-'+d+'.json'):null)||emptyDay(d))}
 const agg=(list)=>{const vids=new Set(),sids=new Set();let pv=0,nv=0,rv=0,pricing=0,clicks=0,attempts=0;
  for(const r of list){pv+=r.pageViews||0;nv+=r.newVisitors||0;rv+=r.returningVisitors||0;pricing+=r.pricingViews||0;clicks+=r.buyClicks||0;attempts+=r.buyAttempts||0;
   Object.keys(r.visitors||{}).forEach(v=>vids.add(v));Object.keys(r.sessions||{}).forEach(v=>sids.add(v))}
  return{visitors:vids.size,sessions:sids.size,pageViews:pv,newVisitors:nv,returningVisitors:rv,pricingViews:pricing,buyClicks:clicks,buyAttempts:attempts}};
 const merge=(field)=>{const o={};for(const r of rows)for(const[k,v]of Object.entries(r[field]||{}))o[k]=(o[k]||0)+v;return o};
 const meta=storageReady()?await blobGetJson('analytics/meta.json'):null;
 return{trackingSince:meta?meta.since:null,
  note:'Visitor history before tracking started is unknown. Counts are best-effort on serverless (concurrent instances may overwrite daily aggregates); IPs and visitor IDs are stored hashed only.',
  today:agg(rows.slice(-1)),last7d:agg(rows.slice(-7)),last30d:agg(rows),
  chart:rows.map(r=>({date:r.date,visitors:Object.keys(r.visitors||{}).length,pageViews:r.pageViews||0})),
  topPages:topOf(merge('pages')),topReferrers:topOf(merge('referrers')),topCountries:topOf(merge('countries')),
  topCities:topOf(merge('cities')),topDevices:topOf(merge('devices')),topBrowsers:topOf(merge('browsers')),topOs:topOf(merge('oses'))}}

// ---- Buyer accounts, promos, audit/alerts, status (Blob-backed) ----
let _sessionSecretCache='';
function sessionSecret(){
 const env=process.env.BERA_SESSION_SECRET||adminSecret()||process.env.BLOB_READ_WRITE_TOKEN;
 if(env)return env;
 // Stable fallback derived from DATABASE_URL so sessions survive restarts
 // even if BERA_SESSION_SECRET was never set (previously a fresh random
 // secret per call invalidated every login immediately).
 if(process.env.DATABASE_URL)return bcrypto.createHash('sha256').update('bera-session:'+process.env.DATABASE_URL).digest('hex');
 if(!_sessionSecretCache)_sessionSecretCache=bcrypto.randomBytes(32).toString('hex');
 return _sessionSecretCache}
const SESSION_MAX_AGE=30*86400; // 30 days, sliding — only logout ends it
function cookieDomain(req){const h=String((req&&req.headers&&req.headers.host)||'').split(':')[0].toLowerCase();return(h==='beratech.loc.cc'||h.endsWith('.beratech.loc.cc'))?'; Domain=.beratech.loc.cc':''}
function sessionCookie(req,value,maxAge){return 'bera_session='+encodeURIComponent(value)+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age='+maxAge+'; Expires='+new Date(Date.now()+maxAge*1000).toUTCString()+cookieDomain(req)}
function hashPassword(pw){const salt=bcrypto.randomBytes(16).toString('hex');const h=bcrypto.scryptSync(String(pw),salt,64).toString('hex');return salt+':'+h}
function verifyPassword(pw,stored){try{const[salt,h]=String(stored).split(':');const x=bcrypto.scryptSync(String(pw),salt,64);return bcrypto.timingSafeEqual(x,Buffer.from(h,'hex'))}catch(e){return false}}
function userIdFor(email){return bcrypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0,24)}
async function loadUser(id){return id?await blobGetJson('users/'+id+'.json'):null}
async function saveUser(u){await blobPutJson('users/'+u.id+'.json',u)}
function sessionSig(userId,exp,ver){return bcrypto.createHmac('sha256',sessionSecret()).update(userId+'.'+exp+(ver?'.v'+ver:'')).digest('hex')}
function sessionToken(userId,ver){const exp=Date.now()+30*864e5;return userId+'.'+exp+'.'+sessionSig(userId,exp,ver||0)}
function sessionCookies(req,value,maxAge){
 // Domain + host-only twins with the same token: a stale cookie of either
 // kind can never shadow the fresh login (the /account login loop).
 const base='bera_session='+encodeURIComponent(value)+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age='+maxAge+'; Expires='+new Date(Date.now()+maxAge*1000).toUTCString();
 const dom=cookieDomain(req);return dom?[base+dom,base]:[base]}
function setSession(res,userId,ver,req){res.setHeader('set-cookie',sessionCookies(req,sessionToken(userId,ver),SESSION_MAX_AGE))}
async function sessionUser(req){
 const all=[...String(req.headers.cookie||'').matchAll(/bera_session=([^;]+)/g)].map(m=>m[1]);
 for(const raw of all){
  let parts;try{parts=decodeURIComponent(raw).split('.')}catch(e){continue}
  if(parts.length!==3)continue;
  const[id,exp,sig]=parts;if(Date.now()>+exp)continue;
  const u=await loadUser(id);if(!u||u.disabled)continue;
  if(!safeEq(sig,sessionSig(id,exp,u.sessionVersion||0)))continue;
  if(activeBlock(await loadBlocks(),'user',u.id))return null;return u}
 return null}
function publicUser(u){return{id:u.id,email:u.email,phone:u.phone,name:u.name||null,providers:Object.keys(u.oauth||{}),hasPassword:!!u.passHash,createdAt:u.createdAt,lastLoginAt:u.lastLoginAt||null}}
async function audit(actor,action,detail){
 const ev={id:Date.now().toString(36)+Math.random().toString(36).slice(2,8),at:new Date().toISOString(),actor,action,detail:String(detail||'').slice(0,200)};
 if(storageReady()){try{const old=await blobGetJson('admin/audit.json')||[];old.unshift(ev);await blobPutJson('admin/audit.json',old.slice(0,500))}catch(e){}}
 return ev}
function alertId(type,detail,at){return 'al-'+bcrypto.createHash('sha256').update(type+'|'+detail+'|'+(at||'')).digest('hex').slice(0,16)}
async function addAlert(type,detail){
 const ev={id:Date.now().toString(36)+Math.random().toString(36).slice(2,8),at:new Date().toISOString(),type,detail:String(detail||'').slice(0,200),read:false};
 if(storageReady()){try{const old=await blobGetJson('admin/alerts.json')||[];old.unshift(ev);await blobPutJson('admin/alerts.json',old.slice(0,200))}catch(e){}}
 if(process.env.BERA_ALERT_WEBHOOK_URL){try{fetch(process.env.BERA_ALERT_WEBHOOK_URL,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'BERA API',...ev}),signal:AbortSignal.timeout(5000)}).catch(()=>{})}catch(e){}}
 return ev}
const loginFailsUser=new Map();
async function userKeys(u){
 const out=[];
 for(const h of u.keyHashes||[]){const rec=await blobGetJson('keys/'+h+'.json');if(rec)out.push(rec)}
 return out}
function keyView(rec,st){
 const now=Date.now();
 return{key:displayKey(rec.key),keyReadable:!!readableKey(rec.key),masked:maskKey(rec.key),plan:rec.plan,label:rec.label||(rec.plan==='test'?'Test key':rec.plan),
  status:rec.revoked?'revoked':rec.suspended?'suspended':Date.parse(rec.expiresAt)<=now?'expired':'active',
  expiresAt:rec.expiresAt,daysLeft:Math.max(0,Math.ceil((Date.parse(rec.expiresAt)-now)/864e5)),
  quotaPerDay:effectiveQuota(rec)||'unlimited',usedToday:st&&readableKey(rec.key)?(st.byKey[rec.key]||st.byKey[maskKey(rec.key)]||0):0,
  ipAllowlist:rec.ipAllowlist||[],ipLimit:rec.ipLimit||null,bonusCredits:rec.bonusCredits||0,createdAt:rec.createdAt}}
// Premium subscription = the account's best usable key. One key covers
// Movies + Sports + TV (movieGate is category-agnostic), so Try-it and the
// header/session state all derive from this single source of truth.
async function bestAccountKey(user){
 if(!user)return null;
 const keys=await userKeys(user),now=Date.now();
 const usable=keys.filter(k=>k&&!k.revoked&&!k.suspended&&(Date.parse(k.expiresAt)>now||k.bonusCredits>0));
 usable.sort((a,b)=>((b.plan!=='test')-(a.plan!=='test'))||(Date.parse(b.expiresAt)-Date.parse(a.expiresAt)));
 return usable[0]||null}
async function subscriptionSummary(user){
 const coverage=['Movies','Sports','TV'];
 if(!user)return{active:false,premium:false,coverage};
 const rec=await bestAccountKey(user);
 if(!rec)return{active:false,premium:false,hasKey:!!(user.keyHashes&&user.keyHashes.length),coverage};
 const now=Date.now();
 return{active:true,premium:rec.plan!=='test',plan:rec.plan,
  label:rec.plan==='starter'?'Starter':rec.plan==='unlimited'?'Unlimited':rec.plan==='test'?'Test key':rec.plan,
  status:Date.parse(rec.expiresAt)>now?'active':'credits',expiresAt:rec.expiresAt,
  daysLeft:Math.max(0,Math.ceil((Date.parse(rec.expiresAt)-now)/864e5)),
  quotaPerDay:effectiveQuota(rec)||'unlimited',bonusCredits:rec.bonusCredits||0,coverage}}

// ---- Referral system: free credits/days for sharing, no payment needed ----
// Rules (Bera approved 2026-12-21): valid referred signup +100 credits;
// referred active use (50 requests or 7 active days) +500 credits once;
// 5 valid referrals = 7 days Starter free, 10 = 30 days Starter free;
// referred first payment: referrer +7 days, referred 10% off that payment.
// Credits spend automatically after the daily free quota (or on an expired
// key) at 1 credit per movie request. Self-referral (same phone/IP/device)
// is flagged and earns nothing.
const REFERRAL={signupCredits:100,activityCredits:500,activityRequests:50,activityDays:7,milestones:{5:7,10:30},paidDays:7,discountPct:10};
function newReferralCode(){let s='';const b=bcrypto.randomBytes(8);for(let i=0;i<8;i++)s+=KEY_ALPHA[b[i]%KEY_ALPHA.length];return s}
async function ensureReferralCode(user){
 if(user.referralCode)return user.referralCode;
 for(let i=0;i<8;i++){const code=newReferralCode();
  if(await blobGetJson('refcodes/'+code+'.json'))continue;
  await blobPutJson('refcodes/'+code+'.json',{code,userId:user.id,email:user.email,createdAt:new Date().toISOString()});
  user.referralCode=code;await saveUser(user);return code}
 return null}
async function referralByCode(code){
 const c=String(code||'').trim().toUpperCase();if(!/^[A-Z2-9]{8}$/.test(c))return null;
 const rec=await blobGetJson('refcodes/'+c+'.json');if(!rec)return null;
 return await loadUser(rec.userId)}
function maskEmail(e){const p=String(e||'').split('@')[0];return (p.slice(0,2)||'?')+'•••'}
async function ensureCreditsKey(user){
 const keys=await userKeys(user);
 let rec=keys.find(k=>!k.revoked&&k.plan!=='test')||keys.find(k=>!k.revoked);
 if(!rec){rec=await issueKey('test',user.phone,'REFERRAL-'+Date.now().toString(36).toUpperCase());
  rec.label='Referral credits key';rec.userId=user.id;rec.bonusCredits=0;
  await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
  if(!user.keyHashes.includes(recHash(rec)))user.keyHashes.push(recHash(rec))}
 return rec}
function rewardHistory(user,entry){user.rewardsHistory=user.rewardsHistory||[];user.rewardsHistory.unshift({at:new Date().toISOString(),...entry});user.rewardsHistory=user.rewardsHistory.slice(0,100)}
async function addCredits(user,n,type,detail){
 const rec=await ensureCreditsKey(user);
 user.credits=(user.credits||0)+n;user.creditsEarned=(user.creditsEarned||0)+n;
 rewardHistory(user,{type,credits:n,detail});
 rec.bonusCredits=(rec.bonusCredits||0)+n;
 await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
 await saveUser(user);return rec}
async function grantFreeDays(user,days,type,detail){
 const keys=await userKeys(user);
 let rec=keys.find(k=>!k.revoked&&k.plan!=='test');
 if(rec){rec.expiresAt=new Date(Math.max(Date.now(),Date.parse(rec.expiresAt)||0)+days*864e5).toISOString();rec.revoked=false;rec.suspended=false}
 else{rec=await issueKey('starter',user.phone,'REFERRAL-'+Date.now().toString(36).toUpperCase());
  rec.expiresAt=new Date(Date.now()+days*864e5).toISOString();rec.userId=user.id;rec.label='Referral free Starter';
  if(!user.keyHashes.includes(recHash(rec)))user.keyHashes.push(recHash(rec))}
 await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
 user.freeDaysEarned=(user.freeDaysEarned||0)+days;
 rewardHistory(user,{type,days,detail});
 await saveUser(user);return rec}
async function checkReferralMilestones(referrer){
 referrer.milestonesClaimed=referrer.milestonesClaimed||{};
 for(const[n,days]of Object.entries(REFERRAL.milestones)){
  if((referrer.referralCount||0)>=+n&&!referrer.milestonesClaimed[n]){
   referrer.milestonesClaimed[n]=new Date().toISOString();
   await grantFreeDays(referrer,days,'referral-milestone',n+' valid referrals = '+days+' days Starter free');
   audit(referrer.email,'referral-milestone',n+' referrals, +'+days+' days Starter');
   addAlert('referral-milestone',referrer.email+' reached '+n+' referrals (+'+days+' days Starter)')}}}
async function processReferralSignup(newUser,code,req){
 const c=String(code||'').trim().toUpperCase();if(!c)return null;
 const referrer=await referralByCode(c);
 if(!referrer)return{status:'invalid',code:c};
 const reasons=[];
 if(referrer.id===newUser.id)reasons.push('same account');
 if(referrer.phone&&referrer.phone===newUser.phone)reasons.push('same phone');
 const ipH=ipHash(ipOf(req)),fp=deviceFp(req);
 if(referrer.signupIpHash&&referrer.signupIpHash===ipH)reasons.push('same IP');
 if(referrer.lastIpHash&&referrer.lastIpHash===ipH)reasons.push('same IP');
 if(referrer.signupFp&&referrer.signupFp===fp)reasons.push('same device');
 if(referrer.lastFp&&referrer.lastFp===fp)reasons.push('same device');
 const record={id:newUser.id,referrerId:referrer.id,referrerEmail:referrer.email,
  referredId:newUser.id,referredEmail:newUser.email,code:c,
  status:reasons.length?'flagged':'valid',flagReasons:[...new Set(reasons)],
  createdAt:new Date().toISOString(),ipHash:ipH,deviceFp:fp,rewards:{}};
 await blobPutJson('referrals/'+newUser.id+'.json',record);
 newUser.referredBy=referrer.id;newUser.referredByCode=c;newUser.referralStatus=record.status;
 if(record.status==='flagged'){
  await addFraud('referral-self','Flagged referral '+newUser.email+' via '+referrer.email+': '+record.flagReasons.join(', '),req);
  audit(newUser.email,'referral-flagged',record.flagReasons.join(', '));
  return record}
 referrer.referralCount=(referrer.referralCount||0)+1;
 record.rewards.signupCredits=REFERRAL.signupCredits;
 await blobPutJson('referrals/'+newUser.id+'.json',record);
 await addCredits(referrer,REFERRAL.signupCredits,'referral-signup','Friend registered with your link');
 await checkReferralMilestones(referrer);
 audit(referrer.email,'referral-signup','+'+REFERRAL.signupCredits+' credits, referred '+maskEmail(newUser.email));
 addAlert('referral-signup',referrer.email+' earned +'+REFERRAL.signupCredits+' credits (referral)');
 return record}
async function trackReferralActivity(rec){
 if(!rec.userId)return;
 const user=await loadUser(rec.userId);
 if(!user||!user.referredBy||user.referralStatus!=='valid'||user.referralActivityRewarded)return;
 user.apiRequestsTotal=(user.apiRequestsTotal||0)+1;
 user.apiActiveDays=user.apiActiveDays||{};user.apiActiveDays[today()]=(user.apiActiveDays[today()]||0)+1;
 const dayKeys=Object.keys(user.apiActiveDays).sort();
 while(dayKeys.length>60)delete user.apiActiveDays[dayKeys.shift()];
 const active=user.apiRequestsTotal>=REFERRAL.activityRequests||Object.keys(user.apiActiveDays).length>=REFERRAL.activityDays;
 if(!active){await saveUser(user);return}
 user.referralActivityRewarded=true;await saveUser(user);
 const referrer=await loadUser(user.referredBy);if(!referrer)return;
 const record=await blobGetJson('referrals/'+user.id+'.json');
 if(record&&record.status==='valid'){record.rewards=record.rewards||{};record.rewards.activityCredits=REFERRAL.activityCredits;
  await blobPutJson('referrals/'+user.id+'.json',record)}
 await addCredits(referrer,REFERRAL.activityCredits,'referral-activity','Referred friend became an active API user');
 audit(referrer.email,'referral-activity','+'+REFERRAL.activityCredits+' credits');
 addAlert('referral-activity',referrer.email+' earned +'+REFERRAL.activityCredits+' credits (active referral)')}
async function referralPaidReward(order){
 if(!order||!order.userId)return;
 const buyer=await loadUser(order.userId);if(!buyer||buyer.firstPaidAt)return;
 buyer.firstPaidAt=new Date().toISOString();
 if(order.referralDiscount)buyer.referralDiscountUsed=true;
 await saveUser(buyer);
 if(!buyer.referredBy||buyer.referralStatus!=='valid')return;
 const referrer=await loadUser(buyer.referredBy);if(!referrer)return;
 const record=await blobGetJson('referrals/'+buyer.id+'.json');
 if(record&&record.status==='valid'){record.rewards=record.rewards||{};record.rewards.paidDays=REFERRAL.paidDays;
  await blobPutJson('referrals/'+buyer.id+'.json',record)}
 await grantFreeDays(referrer,REFERRAL.paidDays,'referral-paid','Referred friend made their first payment');
 audit(referrer.email,'referral-paid','+'+REFERRAL.paidDays+' days Starter');
 addAlert('referral-paid',referrer.email+' earned +'+REFERRAL.paidDays+' days (referral paid)')}
async function deductCredit(rec){
 rec.bonusCredits=Math.max(0,(rec.bonusCredits||0)-1);
 await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
 if(rec.userId){const u=await loadUser(rec.userId);
  if(u){u.credits=Math.max(0,(u.credits||0)-1);await saveUser(u)}}}
async function referralLeaderboard(n){
 const users=await listBlobJson('users/');
 return users.filter(u=>(u.referralCount||0)>0)
  .sort((a,b)=>(b.referralCount||0)-(a.referralCount||0)||(b.creditsEarned||0)-(a.creditsEarned||0))
  .slice(0,n||10)
  .map((u,i)=>({rank:i+1,name:maskEmail(u.email),referrals:u.referralCount||0,
   creditsEarned:u.creditsEarned||0,freeDaysEarned:u.freeDaysEarned||0}))}
async function referralView(user){
 const code=await ensureReferralCode(user);
 const records=(await listBlobJson('referrals/')).filter(r=>r.referrerId===user.id)
  .sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
 return{code,link:'https://beratech.loc.cc/register?ref='+code,
  referred:records.filter(r=>r.status==='valid').length,
  flagged:records.filter(r=>r.status==='flagged').length,
  credits:user.credits||0,creditsEarned:user.creditsEarned||0,
  freeDaysEarned:user.freeDaysEarned||0,
  milestones:{claimed:user.milestonesClaimed||{},next:(user.referralCount||0)<5?{at:5,days:7}:(user.referralCount||0)<10?{at:10,days:30}:null},
  discountAvailable:!!(user.referredBy&&user.referralStatus==='valid'&&!user.firstPaidAt&&!user.referralDiscountUsed),
  history:(user.rewardsHistory||[]).slice(0,50),
  referrals:records.slice(0,50).map(r=>({name:maskEmail(r.referredEmail),status:r.status,
   joinedAt:r.createdAt,rewards:r.rewards||{}})),
  leaderboard:await referralLeaderboard(10),
  rules:{signupCredits:REFERRAL.signupCredits,activityCredits:REFERRAL.activityCredits,
   activityRequests:REFERRAL.activityRequests,activityDays:REFERRAL.activityDays,
   milestones:REFERRAL.milestones,paidDays:REFERRAL.paidDays,discountPct:REFERRAL.discountPct,
   note:'Credits spend automatically after the daily free quota, 1 credit per movie request. Self-referrals (same phone, IP or device) earn nothing.'}}}

// ---- Google + GitHub login (OAuth 2.0 authorization code + PKCE) ----
// Env: GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID/GITHUB_CLIENT_SECRET.
// Unconfigured providers are honestly disabled (button hidden, route 503).
// Callback URLs to register: https://beratech.loc.cc/auth/<provider>/callback,
// https://api.beratech.loc.cc/auth/<provider>/callback,
// https://bera-api.vercel.app/auth/<provider>/callback
const OAUTH_HOSTS=['beratech.loc.cc','api.beratech.loc.cc','bera-api.vercel.app'];
let oauthSettingsCache=null,oauthSettingsAt=0;
async function loadOAuthSettings(force){
 if(!force&&oauthSettingsCache&&Date.now()-oauthSettingsAt<15000)return oauthSettingsCache;
 const saved=storageReady()?await blobGetJson('admin/oauth-settings.json'):null;
 oauthSettingsCache=saved&&typeof saved==='object'?{google:{enabled:!saved.google||saved.google.enabled!==false},github:{enabled:!saved.github||saved.github.enabled!==false},updatedAt:saved.updatedAt||null}
  :(oauthSettingsCache||{google:{enabled:true},github:{enabled:true},updatedAt:null});
 oauthSettingsAt=Date.now();return oauthSettingsCache}
async function saveOAuthSettings(v){oauthSettingsCache=v;oauthSettingsAt=Date.now();
 if(storageReady())await blobPutJson('admin/oauth-settings.json',v)}
async function oauthEnabled(provider){return oauthConfigured(provider)&&(await loadOAuthSettings())[provider].enabled}
function oauthConfigured(provider){
 if(provider==='google')return !!(cred('googleClientId')&&cred('googleClientSecret'));
 if(provider==='github')return !!(cred('githubClientId')&&cred('githubClientSecret'));
 return false}
function oauthOrigin(req){
 const host=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim().toLowerCase();
 if(OAUTH_HOSTS.includes(host))return 'https://'+host;
 if(/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host))return 'http://'+host;
 return 'https://beratech.loc.cc'}
function oauthRedirectUri(req,provider){return oauthOrigin(req)+'/auth/'+provider+'/callback'}
function safeNextPath(v){const s=String(v||'');return /^\/(pricing|account|movies)?(#[a-z]+)?$/.test(s)?s:'/account'}
function b64url(buf){return Buffer.from(buf).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function oauthStateCookie(payload){
 const body=b64url(JSON.stringify(payload));
 const sig=bcrypto.createHmac('sha256',sessionSecret()).update('oauth.'+body).digest('hex');
 return body+'.'+sig}
function readOauthState(req,provider){
 const m=String(req.headers.cookie||'').match(/bera_oauth=([^;]+)/);if(!m)return null;
 const parts=decodeURIComponent(m[1]).split('.');if(parts.length!==2)return null;
 const want=bcrypto.createHmac('sha256',sessionSecret()).update('oauth.'+parts[0]).digest('hex');
 if(!safeEq(parts[1],want))return null;
 let payload;try{payload=JSON.parse(Buffer.from(parts[0].replace(/-/g,'+').replace(/_/g,'/'),'base64').toString('utf8'))}catch(e){return null}
 if(!payload||payload.provider!==provider||Date.now()>payload.exp)return null;
 return payload}
function redirectTo(res,location,cookies){
 secHeaders(res);
 const all=[...(cookies||[])];
 if(all.length)res.setHeader('set-cookie',all);
 res.writeHead(302,{location,'cache-control':'private, no-store'});res.end()}
function oauthFail(res,provider,msg){
 return redirectTo(res,'/login?oauth_error='+enc(msg||(provider+' login failed — try again or use email + password')),
  ['bera_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/auth; Max-Age=0'])}
async function oauthFetchJson(url,opts={}){
 const r=await fetch(url,{method:opts.method||'GET',headers:{accept:'application/json','user-agent':'BeraAPI/1.0',...(opts.headers||{})},
  body:opts.body,signal:AbortSignal.timeout(20000)});
 const t=await r.text();let d;try{d=JSON.parse(t)}catch(e){d={}}
 if(!r.ok)throw new Error('oauth upstream HTTP '+r.status+' '+String(d.error_description||d.error||d.message||'').slice(0,120));
 return d}
async function oauthProfile(provider,code,verifier,redirectUri,nonce){
 if(provider==='google'){
  const tok=await oauthFetchJson('https://oauth2.googleapis.com/token',{method:'POST',
   headers:{'content-type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({code,client_id:cred('googleClientId'),client_secret:cred('googleClientSecret'),
    redirect_uri:redirectUri,grant_type:'authorization_code',code_verifier:verifier})});
  if(!tok.id_token)throw new Error('google returned no id_token');
  // Google's tokeninfo endpoint verifies the id_token signature + expiry.
  const info=await oauthFetchJson('https://oauth2.googleapis.com/tokeninfo?id_token='+enc(tok.id_token));
  if(info.aud!==cred('googleClientId'))throw new Error('google id_token audience mismatch');
  if(!['accounts.google.com','https://accounts.google.com'].includes(info.iss))throw new Error('google id_token issuer mismatch');
  if(+info.exp*1000<Date.now())throw new Error('google id_token expired');
  if(nonce&&info.nonce!==nonce)throw new Error('google nonce mismatch');
  if(String(info.email_verified)!=='true'||!info.email)throw new Error('google email is not verified');
  return{providerId:String(info.sub),email:String(info.email).trim().toLowerCase(),name:info.name||'',avatar:info.picture||''}}
 if(provider==='github'){
  const tok=await oauthFetchJson('https://github.com/login/oauth/access_token',{method:'POST',
   headers:{'content-type':'application/x-www-form-urlencoded'},
   body:new URLSearchParams({code,client_id:cred('githubClientId'),client_secret:cred('githubClientSecret'),
    redirect_uri:redirectUri,code_verifier:verifier})});
  if(!tok.access_token)throw new Error('github returned no access token');
  const auth={authorization:'Bearer '+tok.access_token,'x-github-api-version':'2022-11-28'};
  const me=await oauthFetchJson('https://api.github.com/user',{headers:auth});
  const emails=await oauthFetchJson('https://api.github.com/user/emails',{headers:auth});
  const primary=(Array.isArray(emails)?emails:[]).find(e=>e.primary&&e.verified)
   ||(Array.isArray(emails)?emails:[]).find(e=>e.verified);
  if(!primary||!primary.email)throw new Error('github account has no verified email');
  return{providerId:String(me.id),email:String(primary.email).trim().toLowerCase(),
   name:me.name||me.login||'',login:me.login||'',avatar:me.avatar_url||''}}
 throw new Error('unknown provider')}
async function oauthLoginUser(req,provider,profile,refCode){
 const email=profile.email,id=userIdFor(email);
 let user=await loadUser(id),isNew=false;
 if(user&&user.disabled)throw new Error('account disabled — contact support');
 if(!user){
  isNew=true;
  user={id,email,phone:'',passHash:null,createdAt:new Date().toISOString(),lastLoginAt:new Date().toISOString(),
   disabled:false,keyHashes:[],signupIpHash:ipHash(ipOf(req)),signupFp:deviceFp(req),
   lastIp:ipOf(req),lastIpHash:ipHash(ipOf(req)),lastFp:deviceFp(req),
   credits:0,creditsEarned:0,freeDaysEarned:0,referralCount:0,rewardsHistory:[]};
  await ensureReferralCode(user);
  try{await processReferralSignup(user,refCode,req)}catch(e){console.error('oauth referralSignup',e.message)}}
 user.oauth=user.oauth||{};
 user.oauth[provider]={id:profile.providerId,email,login:profile.login||undefined,
  name:profile.name||undefined,avatar:profile.avatar||undefined,linkedAt:(user.oauth[provider]&&user.oauth[provider].linkedAt)||new Date().toISOString(),lastLoginAt:new Date().toISOString()};
 if(!user.name&&profile.name)user.name=profile.name;
 user.lastLoginAt=new Date().toISOString();user.lastIp=ipOf(req);user.lastIpHash=ipHash(ipOf(req));
 user.lastDevice=uaInfo(req.headers['user-agent']);user.lastFp=deviceFp(req);
 await saveUser(user);
 audit(email,isNew?'register-'+provider:'login-'+provider,(isNew?'new buyer account via ':'buyer login via ')+provider);
 if(isNew)addAlert('new-buyer','New buyer registered via '+provider+': '+email);
 return user}
async function oauthRoute(req,res,u,p){await loadCredSettings();
 const m=p.match(/^\/auth\/(google|github)(\/callback)?$/);
 if(p==='/api/account/oauth/status'){const st=await loadOAuthSettings();
  return json(res,200,{google:{configured:oauthConfigured('google'),enabled:oauthConfigured('google')&&st.google.enabled,loginUrl:'/auth/google'},
   github:{configured:oauthConfigured('github'),enabled:oauthConfigured('github')&&st.github.enabled,loginUrl:'/auth/github'}})}
 if(!m)return null;
 const provider=m[1],isCallback=!!m[2];
 if(req.method!=='GET')return json(res,405,{error:'GET only'});
 if(!oauthConfigured(provider))
  return oauthFail(res,provider,provider==='google'?'Google login is not set up yet — use email + password':'GitHub login is not set up yet — use email + password');
 if(!(await loadOAuthSettings())[provider].enabled)
  return oauthFail(res,provider,(provider==='google'?'Google':'GitHub')+' login is currently disabled — use email + password');
 if(!storageReady())return oauthFail(res,provider,'Account storage not connected — try again later');
 const redirectUri=oauthRedirectUri(req,provider);
 if(!isCallback){
  const state=b64url(bcrypto.randomBytes(24)),nonce=b64url(bcrypto.randomBytes(16));
  const verifier=b64url(bcrypto.randomBytes(32));
  const challenge=b64url(bcrypto.createHash('sha256').update(verifier).digest());
  const payload={provider,state,nonce,verifier,next:safeNextPath(u.searchParams.get('next')),
   ref:String(u.searchParams.get('ref')||'').trim().toUpperCase().slice(0,16),exp:Date.now()+600000};
  const cookie='bera_oauth='+encodeURIComponent(oauthStateCookie(payload))+'; HttpOnly; Secure; SameSite=Lax; Path=/auth; Max-Age=600';
  let url;
  if(provider==='google'){
   url='https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
    client_id:cred('googleClientId'),redirect_uri:redirectUri,response_type:'code',
    scope:'openid email profile',state,nonce,code_challenge:challenge,code_challenge_method:'S256',
    access_type:'online',prompt:'select_account'})}
  else{
   url='https://github.com/login/oauth/authorize?'+new URLSearchParams({
    client_id:cred('githubClientId'),redirect_uri:redirectUri,scope:'read:user user:email',
    state,code_challenge:challenge,code_challenge_method:'S256',allow_signup:'true'})}
  return redirectTo(res,url,[cookie])}
 // callback
 const saved=readOauthState(req,provider);
 if(u.searchParams.get('error'))return oauthFail(res,provider,'Login cancelled — use email + password or try again');
 if(!saved||!safeEq(u.searchParams.get('state')||'',saved.state))
  return oauthFail(res,provider,'Login session expired — try again');
 const code=u.searchParams.get('code');if(!code)return oauthFail(res,provider,'Login failed — no code returned, try again');
 try{
  const profile=await oauthProfile(provider,code,saved.verifier,redirectUri,saved.nonce);
  const user=await oauthLoginUser(req,provider,profile,saved.ref);
  const clear='bera_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/auth; Max-Age=0';
  const session=sessionCookies(req,sessionToken(user.id,user.sessionVersion||0),SESSION_MAX_AGE);
  return redirectTo(res,safeNextPath(saved.next),[clear,...session]);
 }catch(e){
  console.error('oauth callback',provider,e.message);
  return oauthFail(res,provider,/disabled/.test(e.message)?e.message:/verified email/.test(e.message)?'Your '+provider+' email is not verified — verify it there, or use email + password':'Login failed — try again or use email + password')}}


async function accountRoute(req,res,u,p){
 if(!p.startsWith('/api/account/'))return null;
 if(p==='/api/account/session'){
  const u0=await sessionUser(req);
  if(u0)setSession(res,u0.id,u0.sessionVersion||0,req); // sliding 30-day refresh
  return json(res,200,u0?{loggedIn:true,user:{email:u0.email,initial:String(u0.email||'?').charAt(0).toUpperCase()},subscription:await subscriptionSummary(u0)}:{loggedIn:false})}
 if(p==='/api/account/turnstile'){const c=await turnstileConfig();return json(res,200,{enabled:c.enabled,siteKey:c.enabled?c.siteKey:null})}
 if(p==='/api/account/register'&&req.method==='POST'){
  // Email OTP required: step 1 sends the code, step 2 creates the account.
  if(rateHit(registerHits,ipHash(ipOf(req)),10,3600000))return json(res,429,{error:'too many registrations — wait an hour'});
  const b=await readBody(req),email=String(b.email||'').trim().toLowerCase(),phone=normPhone(b.phone);
  const tsReg=await verifyTurnstile(req,b.turnstileToken,'register');
  if(!tsReg.ok)return json(res,400,{error:tsReg.error,turnstile:true});
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return json(res,400,{error:'valid email required'});
  if(String(b.password||'').length<8)return json(res,400,{error:'password must be at least 8 characters'});
  if(!phone)return json(res,400,{error:'valid Kenyan M-Pesa phone required, e.g. 0712345678'});
  if(!storageReady())return json(res,503,{error:'account storage not connected'});
  if(await loadUser(userIdFor(email)))return json(res,409,{error:'account already exists — log in'});
  await loadCredSettings();
  if(!emailConfigured())return json(res,503,{error:'email verification is not set up yet — use Continue with Google, or contact support on WhatsApp +254 116 763 755'});
  if(rateHit(otpHits,'e:'+otpPath(email),5,3600000)||rateHit(otpHits,'i:'+ipHash(ipOf(req)),10,3600000))
   return json(res,429,{error:'too many codes requested — wait an hour'});
  const code=String(bcrypto.randomInt(0,1000000)).padStart(6,'0');
  const rec={codeHash:otpHash(email,code),exp:Date.now()+10*60000,attempts:0,createdAt:new Date().toISOString(),
   pending:{email,phone,passHash:hashPassword(b.password),ref:b.ref||b.referralCode||null,
    signupIpHash:ipHash(ipOf(req)),signupFp:deviceFp(req),lastIp:ipOf(req)}};
  try{await sendOtpEmail(email,code)}
  catch(e){const t=errText(e);audit(email,'otp-send-failed',t.slice(0,160));addAlert('email-failed','OTP email failed: '+t.slice(0,180));
   return json(res,503,{error:'could not send the verification code to that email right now — try Continue with Google, or contact support on WhatsApp +254 116 763 755'})}
  await blobPutJson(otpPath(email),rec);
  audit(email,'otp-sent','verification code emailed');
  return json(res,200,{otpRequired:true,email,message:'We emailed a 6-digit code to '+email+'. Enter it within 10 minutes to finish creating your account.'})}
 if(p==='/api/account/register/verify'&&req.method==='POST'){
  const b=await readBody(req),email=String(b.email||'').trim().toLowerCase(),code=String(b.code||'').replace(/\D/g,'');
  if(!storageReady())return json(res,503,{error:'account storage not connected'});
  const rec=await blobGetJson(otpPath(email));
  if(!rec||Date.now()>rec.exp)return json(res,400,{error:'code expired — request a new code'});
  if((rec.attempts||0)>=5){try{await kvDel(otpPath(email))}catch(e){}
   return json(res,429,{error:'too many wrong codes — request a new code'})}
  if(otpHash(email,code)!==rec.codeHash){rec.attempts=(rec.attempts||0)+1;await blobPutJson(otpPath(email),rec);
   return json(res,400,{error:'wrong code — check the email and try again'})}
  const pend=rec.pending||{};
  const id=userIdFor(email);if(await loadUser(id))return json(res,409,{error:'account already exists — log in'});
  const user={id,email,phone:pend.phone,passHash:pend.passHash,emailVerified:true,emailVerifiedAt:new Date().toISOString(),
   createdAt:new Date().toISOString(),lastLoginAt:new Date().toISOString(),disabled:false,keyHashes:[],
   signupIpHash:pend.signupIpHash,signupFp:pend.signupFp,lastIp:pend.lastIp,lastIpHash:ipHash(pend.lastIp||''),
   lastFp:pend.signupFp,credits:0,creditsEarned:0,freeDaysEarned:0,referralCount:0,rewardsHistory:[]};
  await ensureReferralCode(user);
  let referral=null;try{referral=await processReferralSignup(user,pend.ref,req)}catch(e){console.error('referralSignup',e.message)}
  await saveUser(user);
  try{await kvDel(otpPath(email))}catch(e){}
  setSession(res,id,user.sessionVersion||0,req);audit(email,'register','new buyer account (email verified by OTP)');
  addAlert('new-buyer','New buyer registered: '+email);
  return json(res,200,{user:publicUser(user),referral:referral?{status:referral.status,code:referral.code||null}:null,referralCode:user.referralCode})}
 if(p==='/api/account/login'&&req.method==='POST'){
  const b=await readBody(req),email=String(b.email||'').trim().toLowerCase();
  const tsLogin=await verifyTurnstile(req,b.turnstileToken,'login');
  if(!tsLogin.ok)return json(res,400,{error:tsLogin.error,turnstile:true});
  const lockKey=email+'|'+ipHash(ipOf(req)),now=Date.now();
  const fails=(loginFailsUser.get(lockKey)||[]).filter(t=>now-t<900000);
  if(fails.length>=5)return json(res,429,{error:'too many failed logins — wait 15 minutes'});
  const user=await loadUser(userIdFor(email));
  if(!user||!verifyPassword(b.password||'',user.passHash)){fails.push(now);loginFailsUser.set(lockKey,fails);return json(res,401,{error:user&&!user.passHash&&user.oauth?'This account uses Google/GitHub login — use that button, or set a password in your account':'wrong email or password'})}
  if(user.disabled)return json(res,403,{error:'account disabled — contact support'});
  loginFailsUser.delete(lockKey);user.lastLoginAt=new Date().toISOString();user.lastIp=ipOf(req);user.lastIpHash=ipHash(ipOf(req));user.lastDevice=uaInfo(req.headers['user-agent']);user.lastFp=deviceFp(req);await saveUser(user);setSession(res,user.id,user.sessionVersion||0,req);
  audit(email,'login','buyer login');
  return json(res,200,{user:publicUser(user)})}
 if(p==='/api/account/forgot-password'&&req.method==='POST'){
  const b=await readBody(req),email=String(b.email||'').trim().toLowerCase();
  const generic={message:'If an account exists for that email, a password reset link has been sent. Check your inbox (and spam). The link works once and expires in 30 minutes.',emailConfigured:emailConfigured()};
  if(rateHit(forgotHits,'u:'+ipHash(ipOf(req)),3,3600000)||rateHit(forgotHits,'e:'+resetTokenHash(email).slice(0,16),3,3600000))
   return json(res,429,{error:'too many reset requests — wait an hour'});
  const user=/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)?await loadUser(userIdFor(email)):null;
  if(user&&!user.disabled){
   // Account exists: any failure from here MUST be visible in /api/status
   // lastSend + admin alerts, never a silent generic success. (No-account
   // case stays silent to avoid email enumeration.)
   if(!emailConfigured()||!storageReady()){
    lastEmail={ok:false,at:new Date().toISOString(),provider:emailProvider(),error:'reset not sent: '+(emailConfigured()?'storage not ready':'email not configured')};
    audit(user.email,'forgot-password','reset NOT sent: '+lastEmail.error);addAlert('email-failed','Password reset not sent: '+lastEmail.error)}
   else try{
    const token=newResetToken(),h=resetTokenHash(token);
    await blobPutJson('resets/'+h+'.json',{userId:user.id,exp:Date.now()+30*60000,createdAt:new Date().toISOString()});
    await sendResetEmail(user.email,'https://beratech.loc.cc/login?reset='+token,'account');
    audit(user.email,'forgot-password','reset link emailed')}
   catch(e){const t=errText(e);console.error('reset email',t);
    if(!lastEmail.at||lastEmail.ok!==false)lastEmail={ok:false,at:new Date().toISOString(),provider:emailProvider(),error:t.slice(0,300)};
    audit(user.email,'forgot-password','reset email FAILED: '+t.slice(0,160));addAlert('email-failed','Password reset email failed: '+t.slice(0,180))}}
  return json(res,200,generic)}
 if(p==='/api/account/reset-password'&&req.method==='POST'){
  const b=await readBody(req);
  if(String(b.next||'').length<8)return json(res,400,{error:'new password must be at least 8 characters'});
  if(rateHit(forgotHits,'r:'+ipHash(ipOf(req)),10,3600000))return json(res,429,{error:'too many attempts — wait an hour'});
  const h=resetTokenHash(b.token||'');
  const rec=storageReady()?await blobGetJson('resets/'+h+'.json'):null;
  if(!rec||Date.now()>rec.exp)return json(res,400,{error:'reset link invalid or expired — request a new one'});
  const user=await loadUser(rec.userId);
  if(!user)return json(res,400,{error:'reset link invalid or expired — request a new one'});
  user.passHash=hashPassword(b.next);user.sessionVersion=(user.sessionVersion||0)+1;
  await saveUser(user);
  try{await kvDel('resets/'+h+'.json')}catch(e){await blobPutJson('resets/'+h+'.json',{userId:user.id,exp:0,used:true})}
  audit(user.email,'reset-password','password reset via email link; sessions invalidated');
  return json(res,200,{reset:true,message:'Password updated. Log in with your new password.'})}
 if(p==='/api/account/logout'&&req.method==='POST'){
  res.setHeader('set-cookie',sessionCookies(req,'',0));
  return json(res,200,{loggedIn:false})}
 const user=await sessionUser(req);
 if(!user)return json(res,401,{error:'login required',login:'/login'});
 if(p==='/api/account/me'){
  await loadTestLimit();
  const st=await loadStats();const keys=await userKeys(user);
  const payments=(await listBlobJson('orders/')).filter(o=>isRealPaidOrder(o)&&(o.userId===user.id||keys.some(k=>k.key===o.key)));
  return json(res,200,{user:publicUser(user),referral:await referralView(user),keys:keys.map(k=>keyView(k,st)),
   payments:payments.map(o=>({ref:o.ref,plan:o.plan,amount:o.amount||PLANS[o.plan].price,paidAt:o.paidAt,provider:o.provider||null,receipt:o.receipt||null,invoiceNumber:invoiceNumber(o.ref,o.paidAt),invoicePdf:'/api/account/invoice?ref='+encodeURIComponent(o.ref)})),
   usageNote:'Used today is from today\'s request stats; long-term totals are best-effort.'})}
 if(p==='/api/account/invoice'){
  const ref=u.searchParams.get('ref')||'';
  const order=ref?await blobGetJson('orders/'+ref+'.json'):null;
  const keys=await userKeys(user);
  if(!order||!isRealPaidOrder(order)||!(order.userId===user.id||keys.some(k=>k.key===order.key)))
   return json(res,404,{error:'invoice not found'});
  const rec=await lookupKey(order.key);
  const inv=await ensureInvoice(order,rec,user.email);
  return sendInvoicePdf(res,inv)}
 if(p==='/api/account/referrals')return json(res,200,{referral:await referralView(user)});
 if(p==='/api/account/claim'&&req.method==='POST'){
  const b=await readBody(req),rec=await lookupKeyOrTest(b.key||'');
  if(!rec)return json(res,404,{error:'key not found'});
  if(rec.plan==='test')return json(res,400,{error:'the site Test key cannot be claimed'});
  if(rec.userId&&rec.userId!==user.id)return json(res,409,{error:'key already linked to another account'});
  rec.userId=user.id;await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
  const h=recHash(rec);if(!user.keyHashes.includes(h)){user.keyHashes.push(h);await saveUser(user)}
  audit(user.email,'claim-key','claimed '+rec.plan+' key');
  return json(res,200,{claimed:true,plan:rec.plan,expiresAt:rec.expiresAt})}
 if(p==='/api/account/regenerate'&&req.method==='POST'){
  const b=await readBody(req);if(b.confirm!==true)return json(res,400,{error:'confirm:true required — old key stops immediately'});
  const keys=await userKeys(user);const old=keys.find(k=>!k.revoked)||keys[0];
  if(!old)return json(res,400,{error:'no key to regenerate — buy or claim one first'});
  const rec=await issueKey(old.plan,user.phone,'REGEN-'+Date.now().toString(36).toUpperCase());
  rec.expiresAt=old.expiresAt;rec.userId=user.id;rec.ipAllowlist=old.ipAllowlist||[];rec.ipLimit=old.ipLimit||null;
  await blobPutJson(keyPath(rec),rec);
  old.revoked=true;old.revokedAt=new Date().toISOString();old.replacedBy=recHash(rec);
  await blobPutJson('keys/'+recHash(old)+'.json',old);keyCache.delete(old.key);keyCache.delete(rec.key);
  user.keyHashes=user.keyHashes.filter(h=>h!==recHash(old));user.keyHashes.push(recHash(rec));await saveUser(user);
  audit(user.email,'regenerate-key','old key revoked, new key issued');
  return json(res,200,{apiKey:rec.key,plan:rec.plan,expiresAt:rec.expiresAt,note:'Save your new key now. The old key is revoked.'})}
 if(p==='/api/account/key-controls'&&req.method==='POST'){
  const b=await readBody(req);const keys=await userKeys(user);const rec=keys.find(k=>!k.revoked);
  if(!rec)return json(res,400,{error:'no active key'});
  if(Array.isArray(b.ipAllowlist))rec.ipAllowlist=b.ipAllowlist.map(x=>String(x).trim()).filter(x=>/^[0-9a-fA-F:.]{3,45}$/.test(x)).slice(0,20);
  if(b.ipLimit!==undefined)rec.ipLimit=b.ipLimit?Math.max(1,Math.min(100,+b.ipLimit||0)):null;
  await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
  audit(user.email,'key-controls','IP allowlist/limit updated');
  return json(res,200,{ipAllowlist:rec.ipAllowlist||[],ipLimit:rec.ipLimit||null})}

 if(p==='/api/account/recover-key'&&req.method==='POST'){
  const b=await readBody(req),parsed=parseMpesaMessage(b.message||b.receipt||'');
  if(!parsed||!parsed.receipt)return json(res,400,{error:'Could not find an M-Pesa confirmation code in that message. Paste the full M-Pesa message you received after paying.'});
  const rHash=receiptHash(parsed.receipt);
  const attKey=user.id+'|'+ipHash(ipOf(req)),now=Date.now();
  const atts=(recoveryAttempts.get(attKey)||[]).filter(t=>now-t<3600000);
  if(atts.length>=5)return json(res,429,{error:'Too many recovery attempts - wait an hour or contact support.'});
  atts.push(now);recoveryAttempts.set(attKey,atts);
  const ordersList=await listBlobJson('orders/');
  const match=ordersList.find(o=>isRealPaidOrder(o)&&(o.receiptHash===rHash||String(o.receipt||'').toUpperCase()===parsed.receipt));
  if(match){
   const amount=match.amount||PLANS[match.plan].price;
   if(parsed.amount&&parsed.amount!==amount){
    await addFraud('recovery-amount-mismatch','Receipt amount KES '+parsed.amount+' != order KES '+amount+' for '+user.email,req);
    return json(res,422,{error:'That M-Pesa code matches a payment of a different amount, so it cannot be claimed automatically. Contact support for review.',savedForReview:false})}
   if(match.claimedByUserId&&match.claimedByUserId!==user.id)
    return json(res,409,{error:'This payment has already been claimed by another account. Contact support if this is your payment.'});
   if(match.userId&&match.userId!==user.id&&match.phone&&normPhone(match.phone)!==user.phone)
    return json(res,409,{error:'This payment belongs to a different account/phone. Contact support if this is your payment.'});
   let rec=match.key?await lookupKey(match.key):null;
   if(rec&&rec.userId&&rec.userId!==user.id)
    return json(res,409,{error:'The key from this payment is already linked to another account. Contact support if this is your payment.'});
   if(!rec){
    const out=await issueOrExtendForUser(user,match.plan,match.ref,amount,parsed.receipt);rec=out.rec;
   }else{
    rec.userId=user.id;await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
    const h=recHash(rec);if(!user.keyHashes.includes(h)){user.keyHashes.push(h);await saveUser(user)}
    match.claimedByUserId=user.id;match.recoveryClaimedAt=new Date().toISOString();match.receipt=parsed.receipt;match.receiptHash=rHash;
    await blobPutJson('orders/'+match.ref+'.json',match);
   }
   audit(user.email,'recover-key','M-Pesa receipt matched '+match.plan+' order '+match.ref);
   return json(res,200,{recovered:true,plan:rec.plan,apiKey:rec.key,expiresAt:rec.expiresAt,
    message:'Payment verified. Your key is now on your account - see My account.'})}
  const pending=await listBlobJson('pending/');
  const pend=pending.find(o=>o.receiptHash===rHash||String(o.receipt||'').toUpperCase()===parsed.receipt);
  if(pend&&PLANS[pend.plan]&&paymentsConfigured()&&(!parsed.amount||parsed.amount===(pend.amount||PLANS[pend.plan].price))){
   try{
    if(!pend.userId){pend.userId=user.id;pend.email=user.email;await blobPutJson('pending/'+pend.ref+'.json',pend)}
    const v=await verifyAndFulfill(pend.ref);
    if(v.state==='paid'){
     const ord=await blobGetJson('orders/'+pend.ref+'.json');
     if(ord&&!ord.receipt){ord.receipt=parsed.receipt;ord.receiptHash=rHash}
     if(ord){ord.claimedByUserId=user.id;ord.recoveryClaimedAt=new Date().toISOString();
      await blobPutJson('orders/'+pend.ref+'.json',ord)}
     audit(user.email,'recover-key','Provider-verified pending payment '+pend.plan+' ref '+pend.ref);
     return json(res,200,{recovered:true,plan:v.plan,apiKey:v.apiKey,expiresAt:v.expiresAt,
      message:'Payment verified. Your key is now on your account - see My account.'})}
   }catch(e){}
  }
  const existing=(await listBlobJson('recovery/')).find(x=>x.receiptHash===rHash&&x.status==='pending');
  if(existing&&existing.userId!==user.id)
   return json(res,409,{error:'A recovery request for this M-Pesa code is already under review by another account. Contact support if this is your payment.'});
  let reqId=existing?existing.id:null;
  if(!existing){
   reqId='REC-'+Date.now().toString(36).toUpperCase()+'-'+bcrypto.randomBytes(2).toString('hex').toUpperCase();
   await blobPutJson('recovery/'+reqId+'.json',{id:reqId,userId:user.id,email:user.email,phone:user.phone,
    receipt:parsed.receipt,receiptHash:rHash,amount:parsed.amount,mpesaDate:parsed.date,payee:parsed.payee,
    messageHash:parsed.messageHash,status:'pending',createdAt:new Date().toISOString()});
   addAlert('key-recovery','Recovery request '+reqId+' from '+user.email+' amount '+(parsed.amount?'KES '+parsed.amount:'unknown'));
   audit(user.email,'recover-key-request','No stored payment match; saved for admin review '+reqId);
  }
  if(atts.length>=3)await addFraud('recovery-invalid','Repeated unmatched M-Pesa recovery codes from '+user.email,req);
  return json(res,202,{recovered:false,savedForReview:true,requestId:reqId,paymentsConfigured:paymentsConfigured(),paymentProvider:paymentProvider(),
   message:'We could not match that M-Pesa code to a stored payment yet'+(paymentsConfigured()?'':' (payments are not configured on the server yet, so automatic verification is limited)')+'. Your request is saved for admin review - do not pay again. We will issue your key once the payment is confirmed.'})}
 if(p==='/api/account/change-password'&&req.method==='POST'){
  const b=await readBody(req);
  if(user.passHash&&!verifyPassword(b.current||'',user.passHash))return json(res,401,{error:'current password wrong'});
  if(String(b.next||'').length<8)return json(res,400,{error:'new password must be at least 8 characters'});
  user.passHash=hashPassword(b.next);user.sessionVersion=(user.sessionVersion||0)+1;
  await saveUser(user);setSession(res,user.id,user.sessionVersion,req);
  audit(user.email,'change-password','password changed; other sessions invalidated');
  return json(res,200,{changed:true,message:'Password changed. Other devices have been logged out.'})}
 return json(res,404,{error:'unknown account route'})}
async function promoFor(code,planId){
 if(!code)return null;
 const promo=await blobGetJson('promos/'+String(code).trim().toUpperCase()+'.json');
 if(!promo||promo.disabled)return{error:'promo code not valid'};
 if(promo.expiresAt&&Date.now()>Date.parse(promo.expiresAt))return{error:'promo code expired'};
 if(promo.maxUses&&(promo.uses||0)>=promo.maxUses)return{error:'promo code fully used'};
 if(promo.plans&&promo.plans.length&&!promo.plans.includes(planId))return{error:'promo code not valid for this plan'};
 return promo}
function promoAmount(price,promo){
 if(!promo)return price;
 const off=promo.type==='percent'?Math.round(price*promo.value/100):promo.value;
 return Math.max(1,price-off)}
let statusCache=null,statusCacheAt=0;
async function statusRoute(req,res){
 if(statusCache&&Date.now()-statusCacheAt<60000){
  // Email lastSend must never be served stale from the 60s cache — a reset
  // attempt right after a status check otherwise looks like "nothing sent".
  statusCache.checks.email={configured:emailConfigured(),provider:emailProvider(),lastSend:lastEmail};
  return json(res,200,statusCache)}
 const checks={};
 checks.api={ok:true};
 const storage=await storageStatus();const blobOk=storage.ok;
 checks.storage=storage;checks.blob={ok:blobOk,provider:storage.provider};
 await loadDarajaSettings();await loadCredSettings();checks.payments={provider:paymentProvider(),configured:paymentsConfigured(),daraja:{configured:darajaConfigured()},payhero:{configured:payheroConfigured()},paystack:{configured:paystackConfigured(),card:true},note:darajaConfigured()?('Daraja direct configured ('+(darajaCache?.source||'env')+')'):(payheroConfigured()?'PayHero fallback configured; Daraja env not filled yet':'not configured — buy returns 503, no fake success')};
 checks.daraja={configured:darajaConfigured()};checks.payhero={configured:payheroConfigured()};
 checks.email={configured:emailConfigured(),provider:emailProvider(),lastSend:lastEmail};
 let upstreamOk=false,upstreamMs=null,upstreamError=null;
 const t0=Date.now();
 try{const r=await fetch('https://h5-api.aoneroom.com/wefeed-h5api-bff/home?host=moviebox.ph',
   {headers:{'user-agent':UA,referer:'https://moviebox.ph/'},signal:AbortSignal.timeout(8000)});
  upstreamMs=Date.now()-t0;upstreamOk=r.ok;if(!r.ok)upstreamError='HTTP '+r.status;
 }catch(e){upstreamMs=Date.now()-t0;upstreamError=String(e.message||e).slice(0,120)}
 checks.movieUpstream={ok:upstreamOk,ms:upstreamMs,...(upstreamError?{error:upstreamError}:{})};
 const overall=checks.api.ok&&checks.blob.ok&&upstreamOk;
 let history=[];
 if(storageReady()){try{history=await blobGetJson('status/history.json')||[];
  history.unshift({at:new Date().toISOString(),ok:overall,upstreamOk,blobOk});
  history=history.slice(0,200);await blobPutJson('status/history.json',history)}catch(e){}}
 const uptimePct=history.length?+(history.filter(h=>h.ok).length/history.length*100).toFixed(1):null;
 statusCache={status:overall?'operational':'degraded',checks,lastChecked:new Date().toISOString(),
  uptime:{checks:history.length,percentOk:uptimePct,note:'From real /api/status checks stored in '+(storage.provider==='postgres'?'Postgres':'Blob')+' (cached 60s); not a third-party monitor.'},
  incidents:history.filter(h=>!h.ok).slice(0,10)};
 statusCacheAt=Date.now();
 return json(res,200,statusCache)}
function csvCell(v){return '"'+String(v??'').replace(/"/g,'""')+'"'}
function maskKey(k){const rk=readableKey(k);return rk?'BERA-••••'+rk.slice(-2):(k?'BERA-••••••':'')}

async function adminRoute(req,res,u,p){
 if(p==='/api/admin/login'&&req.method==='POST'){
  const auth=await loadAdminAuth(true);
  if(!adminSecret()&&!auth.passHash)return ajson(res,503,{error:'Admin password not set. Add BERA_ADMIN_PASSWORD in Vercel project bera-api env, then redeploy.'});
  const ip=ipHash(ipOf(req)),now=Date.now();
  const fails=(loginFails.get(ip)||[]).filter(t=>now-t<900000);
  if(fails.length>=5){await addFraud('admin-login','Admin login blocked after 5 failed attempts, IP '+ip,req);return ajson(res,429,{error:'too many failed logins, wait 15 minutes'})}
  const b=await readBody(req);
  if(!verifyAdminPassword(b.password||'',auth)){fails.push(now);loginFails.set(ip,fails);return ajson(res,401,{error:'wrong password'})}
  loginFails.delete(ip);
  res.setHeader('set-cookie','bera_admin='+encodeURIComponent(adminToken(auth))+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=43200');
  return ajson(res,200,{loggedIn:true})}
 if(p==='/api/admin/forgot-password'&&req.method==='POST'){
  if(rateHit(forgotHits,'a:'+ipHash(ipOf(req)),3,3600000))
   return ajson(res,429,{error:'too many reset requests — wait an hour'});
  const auth=await loadAdminAuth(true),to=adminEmail(auth);
  if(!emailConfigured()||!to)
   return ajson(res,503,{error:'Email reset is not set up yet. Add GMAIL_USER, GMAIL_APP_PASSWORD and BERA_ADMIN_EMAIL in the VPS .env, then restart bera-api.',emailConfigured:false});
  const token=newResetToken();
  auth.resetHash=resetTokenHash(token);auth.resetExp=Date.now()+30*60000;
  await saveAdminAuth(auth);
  try{await sendResetEmail(to,'https://beratech.loc.cc/admin?reset='+token,'admin');
   audit('admin','forgot-password','admin reset link emailed to '+maskEmailFull(to))}
  catch(e){console.error('admin reset email',e.message);
   return ajson(res,502,{error:'Could not send the reset email — check Gmail app password in the VPS .env (or set BREVO_API_KEY for HTTPS email).'})}
  return ajson(res,200,{message:'Reset link sent to the admin email ('+maskEmailFull(to)+'). It works once and expires in 30 minutes.'})}
 if(p==='/api/admin/reset-password'&&req.method==='POST'){
  const b=await readBody(req);
  if(String(b.next||'').length<10)return ajson(res,400,{error:'new admin password must be at least 10 characters'});
  if(rateHit(forgotHits,'ar:'+ipHash(ipOf(req)),10,3600000))return ajson(res,429,{error:'too many attempts — wait an hour'});
  const auth=await loadAdminAuth(true);
  if(!auth.resetHash||Date.now()>(auth.resetExp||0)||!safeEq(resetTokenHash(b.token||''),auth.resetHash))
   return ajson(res,400,{error:'reset link invalid or expired — request a new one'});
  auth.passHash=hashPassword(b.next);auth.tokenVersion=(auth.tokenVersion||0)+1;
  delete auth.resetHash;delete auth.resetExp;auth.updatedAt=new Date().toISOString();
  await saveAdminAuth(auth);
  res.setHeader('set-cookie','bera_admin=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
  audit('admin','reset-password','admin password reset via email link; sessions invalidated');
  addAlert('admin-password','Admin password was reset via email link');
  return ajson(res,200,{reset:true,message:'Admin password updated. Log in with your new password.'})}
 if(p==='/api/admin/logout'&&req.method==='POST'){res.setHeader('set-cookie','bera_admin=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');return ajson(res,200,{loggedIn:false})}
 if(!p.startsWith('/api/admin/'))return null;
 if(!(await isAdmin(req)))return ajson(res,401,{error:'admin login required',login:'/admin'});
 if(p==='/api/admin/security'&&req.method==='GET'){
  const auth=await loadAdminAuth(true);
  return ajson(res,200,{email:maskEmailFull(adminEmail(auth)),emailSet:!!adminEmail(auth),
   emailConfigured:emailConfigured(),gmailConfigured:gmailConfigured(),gmail:gmailDiag(),
   passwordSource:auth.passHash?'custom (changed in panel)':'BERA_ADMIN_PASSWORD env',
   updatedAt:auth.updatedAt||null})}
 if(p==='/api/admin/security/email-test'&&req.method==='POST'){
  const auth=await loadAdminAuth(true),to=adminEmail(auth),diag=gmailDiag();
  if(!diag.configured)return ajson(res,503,{sent:false,gmail:diag,error:'Email not configured in VPS .env (BREVO_API_KEY or GMAIL_USER + GMAIL_APP_PASSWORD)'});
  if(!to)return ajson(res,400,{sent:false,gmail:diag,error:'Admin email not set — save it above or set ADMIN_EMAIL'});
  try{await sendEmail(to,'Bera API email test ✅','Hello,\n\nGmail sending from Bera API works. Gift keys and password-reset emails will be delivered.\n\nBera API — beratech.loc.cc');
   audit('admin','email-test','test email sent to '+maskEmailFull(to));
   return ajson(res,200,{sent:true,to:maskEmailFull(to),gmail:diag,message:'Test email sent to '+maskEmailFull(to)+' — check inbox/spam.'})}
  catch(e){audit('admin','email-test-failed',String(e.message||e).slice(0,160));
   return ajson(res,502,{sent:false,to:maskEmailFull(to),gmail:diag,error:String(e.message||e).slice(0,220),
    hint:diag.appPasswordLengthOk?'Length is 16, so the app password value/account mismatch or it was revoked — create a NEW app password on the same account as GMAIL_USER and replace GMAIL_APP_PASSWORD in the VPS .env, then restart bera-api with env -u GMAIL_USER -u GMAIL_APP_PASSWORD so pm2 does not keep the old value.':'App password is '+diag.appPasswordLength+' characters after removing spaces/quotes, not 16 — replace GMAIL_APP_PASSWORD with the 16-character app password (not the normal Google password), then restart bera-api.'})}}
 if(p==='/api/admin/change-password'&&req.method==='POST'){
  const b=await readBody(req),auth=await loadAdminAuth(true);
  if(!verifyAdminPassword(b.current||'',auth))return ajson(res,401,{error:'current password wrong'});
  if(String(b.next||'').length<10)return ajson(res,400,{error:'new admin password must be at least 10 characters'});
  if(b.next===b.current)return ajson(res,400,{error:'new password must be different'});
  auth.passHash=hashPassword(b.next);auth.tokenVersion=(auth.tokenVersion||0)+1;
  delete auth.resetHash;delete auth.resetExp;auth.updatedAt=new Date().toISOString();
  await saveAdminAuth(auth);
  res.setHeader('set-cookie','bera_admin='+encodeURIComponent(adminToken(auth))+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=43200');
  audit('admin','change-password','admin password changed in panel; other sessions invalidated');
  addAlert('admin-password','Admin password was changed in the panel');
  return ajson(res,200,{changed:true,message:'Admin password changed. Other admin sessions have been logged out.'})}
 if(p==='/api/admin/security/email'&&req.method==='POST'){
  const b=await readBody(req),auth=await loadAdminAuth(true);
  if(!verifyAdminPassword(b.current||'',auth))return ajson(res,401,{error:'current password wrong'});
  const email=String(b.email||'').trim().toLowerCase();
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return ajson(res,400,{error:'valid email required'});
  auth.email=email;auth.updatedAt=new Date().toISOString();await saveAdminAuth(auth);
  audit('admin','security-email','admin reset email set to '+maskEmailFull(email));
  return ajson(res,200,{email:maskEmailFull(email),message:'Admin reset email saved.'})}
 if(p==='/api/admin/daraja-settings'&&req.method==='GET')return ajson(res,200,darajaPublic(await loadDarajaSettings(true)));
 if(p==='/api/admin/daraja-settings'&&req.method==='POST'){const b=await readBody(req);
  try{const d=await saveDarajaSettings(b);audit('admin','daraja-settings','Daraja credentials saved in database (source '+d.source+')');
  return ajson(res,200,{...darajaPublic(d),message:'Daraja credentials saved in database. Env is fallback only.'})}
  catch(e){return ajson(res,503,{error:e.message})}}
 if(p==='/api/admin/credentials'&&req.method==='GET')return ajson(res,200,credPublic(await loadCredSettings(true)));
 if(p==='/api/admin/cloudflare'&&req.method==='GET'){
  try{return ajson(res,200,await cloudflareSummary())}
  catch(e){return ajson(res,200,{configured:true,error:e.message,zone:'beratech.loc.cc'})}}
 if(p==='/api/admin/credentials'&&req.method==='POST'){const b=await readBody(req);
  try{const c=await saveCredSettings(b);audit('admin','credentials','Credentials saved in database: '+Object.keys(CRED_FIELDS).filter(k=>b[k]).join(', '));
  return ajson(res,200,{...credPublic(c),message:'Credentials saved encrypted in database. Blank fields kept existing values. Env is fallback only.'})}
  catch(e){return ajson(res,503,{error:e.message})}}
 if(p==='/api/admin/test-key-settings'&&req.method==='GET'){
  return ajson(res,200,{dailyLimit:await loadTestLimit(true),defaultDailyLimit:TEST_PLAN.quotaPerDay,
   note:'Applies to the site test key (per IP) and every claimed/issued test key. Paid Starter/Yearly keys stay unlimited.'})}
 if(p==='/api/admin/test-key-settings'&&req.method==='POST'){
  const b=await readBody(req),n=Math.floor(+b.dailyLimit);
  if(!(n>=1&&n<=1000000))return ajson(res,400,{error:'dailyLimit must be a whole number from 1 to 1000000'});
  await saveTestLimit(n);audit('admin','test-key-limit','test key daily limit set to '+n);
  return ajson(res,200,{dailyLimit:n,message:'Test key limit saved: '+n+' requests/day. It applies now to the site test key and claimed test keys.'})}
 if(p==='/api/admin/me')return ajson(res,200,{admin:true,paymentsConfigured:paymentsConfigured(),paymentProvider:paymentProvider(),darajaConfigured:darajaConfigured(),blob:!!blob});
 if(p==='/api/admin/analytics'){
  const st=await loadStats();
  const lat=[...(st.lat||[])].sort((a,b)=>a-b);
  const paidOrders=(await listBlobJson('orders/')).filter(isRealPaidOrder);
  const sum=await analyticsSummary(30);
  const recent=recentCache||(storageReady()?await blobGetJson('analytics/recent.json')||[]:[]);
  return ajson(res,200,{...sum,
   conversion:{paidOrders:paidOrders.length,pricingViews30d:sum.last30d.pricingViews,buyAttempts30d:sum.last30d.buyAttempts,
    paidPerPricingView:sum.last30d.pricingViews?+(paidOrders.length/sum.last30d.pricingViews).toFixed(4):null},
   apiToday:{requests:st.total,uniqueIps:Object.keys(st.byIp).length,byCategory:st.byCategory,byStatus:st.byStatus,byPlan:st.byPlan,
    topEndpoints:topOf(st.endpoints,15),movieKinds:st.movieKinds,sportsKinds:st.sportsKinds||{},topSearchTerms:topOf(st.searchTerms,15),
    latencyMs:{samples:lat.length,avg:lat.length?Math.round(lat.reduce((a,b)=>a+b,0)/lat.length):null,
     p95:lat.length?lat[Math.min(lat.length-1,Math.floor(lat.length*0.95))]:null}},
   recentVisits:recent.slice(0,50)})}
 if(p==='/api/admin/overview'){
  const st=await loadStats();await flushStats(true);
  const keys=await listBlobJson('keys/'),ordersList=await listBlobJson('orders/'),pending=await listBlobJson('pending/');
  const now=Date.now();
  const series=[];
  for(let i=13;i>=0;i--){const d=new Date(now-i*864e5).toISOString().slice(0,10);
   if(d===st.date){series.push({date:d,total:st.total});continue}
   const s=storageReady()?await blobGetJson('admin/stats-'+d+'.json'):null;series.push({date:d,total:s?s.total:0})}
  const paidOrders=ordersList.filter(isRealPaidOrder);const manualOrders=await listBlobJson('manual/');const revenue=paidOrders.reduce((a,o)=>a+(o.amount||PLANS[o.plan].price),0);
  const fraudSaved=storageReady()?await blobGetJson('admin/fraud.json')||[]:[];
  return ajson(res,200,{
   today:{date:st.date,total:st.total,byCategory:st.byCategory,byStatus:st.byStatus,byPlan:st.byPlan,hours:st.hours,
    topKeys:Object.entries(st.byKey).sort((a,b)=>b[1]-a[1]).slice(0,10).map(([key,count])=>({key,count})),
    uniqueIps:Object.keys(st.byIp).length},
   chart14d:series,
   keys:{total:keys.length,active:keys.filter(k=>!k.revoked&&Date.parse(k.expiresAt)>now).length,
    expired:keys.filter(k=>!k.revoked&&Date.parse(k.expiresAt)<=now).length,revoked:keys.filter(k=>k.revoked).length,
    starter:keys.filter(k=>k.plan==='starter').length,unlimited:keys.filter(k=>k.plan==='unlimited').length,test:keys.filter(k=>k.plan==='test').length},
   payments:{paid:paidOrders.length,manual:ordersList.length-paidOrders.length+manualOrders.length,pending:pending.filter(x=>!paidOrders.some(o=>o.ref===x.ref)).length,revenueKES:revenue,configured:paymentsConfigured(),paymentProvider:paymentProvider(),note:'Revenue counts only real paid orders (Daraja/PayHero); manual/test keys are KES 0.'},
   fraud:{total:Math.max(fraudSaved.length,fraudEvents.length),recent:(fraudEvents.length?fraudEvents:fraudSaved).slice(0,10)},
   analytics:await analyticsSummary(30),
   uptimeSeconds:Math.floor(process.uptime()),note:'Usage counters persist daily to Blob; per-instance bursts are best-effort on serverless.'})}
 if(p==='/api/admin/keys'){
  await loadTestLimit();
  const st=await loadStats();const keys=await listBlobJson('keys/');const now=Date.now();
  return ajson(res,200,{count:keys.length,keys:keys.map(k=>{const rk=readableKey(k.key);const{_path,_hash,...rest}=k;return{...rest,key:rk||maskKey(k.key),keyReadable:!!rk,keyHash:recHash(k),label:k.plan==='test'?'Test key':(k.manual?'manual':undefined),quotaPerDay:effectiveQuota(k)||'unlimited',status:k.revoked?'revoked':Date.parse(k.expiresAt)<=now?'expired':'active',
   usedToday:rk?((st.keyInfo&&st.keyInfo[rk]?st.keyInfo[rk].count:0)||st.byKey[maskKey(rk)]||0):0,
   lastIp:rk&&st.keyInfo&&st.keyInfo[rk]?st.keyInfo[rk].lastIp:null,
   ipList:rk&&st.keyInfo&&st.keyInfo[rk]?Object.entries(st.keyInfo[rk].ips).map(([ip,v])=>({ip,...v})).sort((a,b)=>b.count-a.count):[],
   deviceList:rk&&st.keyInfo&&st.keyInfo[rk]?Object.entries(st.keyInfo[rk].devices).map(([fp,v])=>({fp,...v})).sort((a,b)=>b.count-a.count):[],
   ipsToday:rk&&keyIps.get(rk)?keyIps.get(rk).size:0,
   usersToday:rk&&st.keyInfo&&st.keyInfo[rk]?Object.keys(st.keyInfo[rk].ips||{}).length:0}}).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))})}
 if(p==='/api/admin/keys/issue'&&req.method==='POST'){
  const b=await readBody(req),plan=ALL_PLANS[b.plan];
  if(!plan)return ajson(res,400,{error:'plan must be starter, unlimited or test'});
  const rec=await issueKey(plan.id,normPhone(b.phone)||b.phone||'',(plan.id==='test'?'TEST-':'ADMIN-')+Date.now().toString(36).toUpperCase());audit('admin','issue-key',plan.id+' key issued');
  return ajson(res,200,{apiKey:rec.key,plan:rec.plan,expiresAt:rec.expiresAt,quotaPerDay:effectiveQuota(rec)||'unlimited'})}
 if((p==='/api/admin/keys/revoke'||p==='/api/admin/keys/reactivate')&&req.method==='POST'){
  const b=await readBody(req),key=String(b.key||'').trim().toUpperCase();
  const hash=/^[a-f0-9]{64}$/.test(String(b.hash||''))?b.hash:(readableKey(key)?keyHash(key):null);
  if(!hash)return ajson(res,400,{error:'key or hash required'});
  const rec=await blobGetJson('keys/'+hash+'.json');
  if(!rec)return ajson(res,404,{error:'key not found'});
  rec.revoked=p.endsWith('revoke');rec.revokedAt=rec.revoked?new Date().toISOString():null;
  await blobPutJson(keyPath(rec),rec);if(readableKey(rec.key))keyCache.delete(rec.key);
  return ajson(res,200,{apiKey:displayKey(rec.key),revoked:rec.revoked})}
 if(p==='/api/admin/keys/delete'&&req.method==='POST'){
  const b=await readBody(req),key=String(b.key||'').trim().toUpperCase();
  if(b.confirm!==true)return ajson(res,400,{error:'confirm:true required to delete a key permanently'});
  const hash=/^[a-f0-9]{64}$/.test(String(b.hash||''))?b.hash:(readableKey(key)?keyHash(key):null);
  if(!hash)return ajson(res,400,{error:'key or hash required'});
  const rec=await blobGetJson('keys/'+hash+'.json');
  if(!rec)return ajson(res,404,{error:'key not found'});
  await kvDel('keys/'+hash+'.json');if(readableKey(rec.key))keyCache.delete(rec.key);
  audit('admin','delete-key',maskKey(rec.key)+' ('+(rec.plan||'')+') deleted permanently');
  return ajson(res,200,{apiKey:displayKey(rec.key),deleted:true})}
 if(p==='/api/admin/payments/test'&&req.method==='POST'){
  const b=await readBody(req);const phone=normPhone(b.phone);
  if(b.confirm!==true)return ajson(res,400,{error:'Confirm the number first — tick confirm to send the KES 1 test prompt.'});
  if(!phone)return ajson(res,400,{error:'Type the M-Pesa number for the test, e.g. 0712345678'});
  await loadPaymentSettings();
  if(!darajaConfigured())return ajson(res,503,{error:'Daraja not configured: add keys in Admin > Payments'});
  const pendings=storageReady()?await listBlobJson('pending/'):[];
  const recent=pendings.filter(o=>o&&o.testPayment&&o.phone===phone&&(o.status==='pending'||o.status==='sending')&&Date.now()-Date.parse(o.createdAt)<10*60*1000)
   .sort((a,c)=>Date.parse(c.createdAt)-Date.parse(a.createdAt))[0];
  if(recent)return ajson(res,200,{reference:recent.ref,amount:1,phone,testPayment:true,duplicate:true,
   message:'A KES 1 test prompt was already sent to this number — no new prompt sent.',statusUrl:'/api/keys/status?reference='+recent.ref});
  const ref='BERA-TESTPAY-'+Date.now().toString(36).toUpperCase()+'-'+bcrypto.randomBytes(2).toString('hex').toUpperCase();
  const pendRec={ref,plan:'starter',phone,amount:1,provider:'daraja',testPayment:true,createdAt:new Date().toISOString(),status:'sending',accountReference:darajaAccountRef(ref)};
  if(storageReady())await blobPutJson('pending/'+ref+'.json',pendRec);
  let out;try{out=await darajaStkPush({amount:1,phone,ref})}catch(e){out={ok:false,data:{error:String(e.message||e)}}}
  const d=out.data||{};
  if(!out.ok||String(d.ResponseCode)!=='0'||!d.CheckoutRequestID){
   pendRec.status='failed';pendRec.failedAt=new Date().toISOString();
   pendRec.darajaError=String(d.errorMessage||d.ResponseDescription||d.error||('HTTP '+out.status)).slice(0,200);
   if(storageReady())try{await blobPutJson('pending/'+ref+'.json',pendRec)}catch(e){}
   audit('admin','test-payment-failed','KES 1 test prompt failed ref '+ref);
   return ajson(res,502,{error:'M-Pesa test prompt could not be sent.',detail:pendRec.darajaError,reference:ref})}
  pendRec.checkoutRequestId=d.CheckoutRequestID;pendRec.merchantRequestId=d.MerchantRequestID||null;
  pendRec.status='pending';pendRec.stkSentAt=new Date().toISOString();
  if(storageReady())try{await blobPutJson('pending/'+ref+'.json',pendRec)}catch(e){}
  audit('admin','test-payment-sent','KES 1 Daraja test prompt sent ref '+ref+' to '+phone.slice(0,6)+'***'+phone.slice(-3));
  return ajson(res,200,{reference:ref,amount:1,phone,testPayment:true,message:'KES 1 test prompt sent — enter PIN on the phone.',statusUrl:'/api/keys/status?reference='+ref})}
 if(p==='/api/admin/invoice'){
  const ref=u.searchParams.get('ref')||'';
  const order=ref?await blobGetJson('orders/'+ref+'.json'):null;
  if(!order||!isRealPaidOrder(order))return ajson(res,404,{error:'invoice not found'});
  const rec=await lookupKey(order.key);
  let email=order.email||null;
  if(!email&&order.userId){const bu=await loadUser(order.userId);if(bu)email=bu.email}
  const inv=await ensureInvoice(order,rec,email);
  return sendInvoicePdf(res,inv)}
 if(p==='/api/admin/invoice/resend'&&req.method==='POST'){
  const b=await readBody(req),ref=String(b.ref||'');
  const order=ref?await blobGetJson('orders/'+ref+'.json'):null;
  if(!order||!isRealPaidOrder(order))return ajson(res,404,{error:'invoice not found'});
  const rec=await lookupKey(order.key);
  let email=String(b.email||order.email||'').trim().toLowerCase()||null;
  if(!email&&order.userId){const bu=await loadUser(order.userId);if(bu)email=bu.email}
  if(!email)return ajson(res,400,{error:'buyer email not known — pass email to resend'});
  const inv=await ensureInvoice(order,rec,email);
  try{await sendInvoiceEmail(inv,{to:email})}catch(e){return ajson(res,502,{error:String(e.message||e).slice(0,200)})}
  inv.email=email;inv.emailedAt=new Date().toISOString();inv.resentAt=inv.emailedAt;
  await blobPutJson('invoices/'+inv.ref+'.json',inv);
  audit('admin','invoice-resend',inv.number+' to '+maskEmailFull(email));
  return ajson(res,200,{sent:true,invoiceNumber:inv.number,to:maskEmailFull(email)})}
 if(p==='/api/admin/invoice/test'&&req.method==='POST'){
  const b=await readBody(req);
  const to=String(b.email||'beratech00@gmail.com').trim().toLowerCase();
  const inv={number:'BERA-'+new Date().getUTCFullYear()+'-TEST01',ref:'TEST-INVOICE',plan:'starter',amount:200,
   provider:'daraja',receipt:'QK7SAMPLE1',phone:'254116763755',email:to,maskedKey:'BERA-••••••',
   expiresAt:new Date(Date.now()+30*864e5).toISOString(),paidAt:new Date().toISOString()};
  try{await sendInvoiceEmail(inv,{to,test:true})}catch(e){return ajson(res,502,{error:String(e.message||e).slice(0,200)})}
  audit('admin','invoice-test','[TEST] invoice sent to '+maskEmailFull(to));
  return ajson(res,200,{sent:true,test:true,to:maskEmailFull(to),invoiceNumber:inv.number})}
 if(p==='/api/admin/payments'){
  const allOrders=await listBlobJson('orders/'),manual=await listBlobJson('manual/'),pending=await listBlobJson('pending/');
  const paid=allOrders.filter(isRealPaidOrder);
  const manualRows=[...allOrders.filter(o=>!isRealPaidOrder(o)),...manual];
  const doneRefs=new Set([...paid,...manualRows].map(o=>o.ref));
  const rows=[...paid.map(o=>({...o,status:'paid',kind:'paid',amount:o.amount||PLANS[o.plan].price})),
   ...manualRows.map(o=>({...o,status:o.testPayment?'test':orderKind(o),kind:o.testPayment?'test':orderKind(o),amount:o.testPayment?1:0})),
   ...pending.filter(x=>!doneRefs.has(x.ref)).map(x=>({...x,status:x.testPayment?'test-pending':'pending',kind:x.testPayment?'test':'pending',amount:x.testPayment?1:(PLANS[x.plan]?PLANS[x.plan].price:0)}))]
   .sort((a,b)=>String(b.paidAt||b.createdAt).localeCompare(String(a.paidAt||a.createdAt))).map(x=>{const{_path,_hash,...r}=x;if(r.key)r.key=displayKey(r.key);return r});
  return ajson(res,200,{count:rows.length,paidCount:paid.length,manualCount:manualRows.length,revenueKES:paid.reduce((a,o)=>a+(o.amount||PLANS[o.plan].price),0),configured:paymentsConfigured(),paymentProvider:paymentProvider(),note:'Revenue counts only real paid orders (Daraja/PayHero); manual/test entries are KES 0.',payments:rows})}
 if(p==='/api/admin/abuse'){
  const st=await loadStats();const list=await loadBlocks(true);
  // Owner self-heal: an authenticated admin visit auto-unblocks their own
  // current IP/device, so a mistaken self-block can never lock the owner out.
  const myIp=ipOf(req),myFp=deviceFp(req);let healed=0;
  for(const b of list){if(b.active&&((b.type==='ip'&&sameIp(b.value,myIp))||(b.type==='device'&&b.value===myFp))){
   b.active=false;b.unblockedAt=new Date().toISOString();b.unblockedBy='owner-self-heal';healed++}}
  if(healed){await saveBlocks(list);audit('admin','unblock-self','auto-unblocked owner ip/device x'+healed)}
  const keySignals=Object.entries(st.keyInfo||{}).map(([key,v])=>({key,requests:v.count,lastAt:v.lastAt,lastIp:v.lastIp,
   distinctIps:Object.keys(v.ips).length,distinctDevices:Object.keys(v.devices).length,
   ips:Object.entries(v.ips).map(([ip,x])=>({ip,...x})).sort((a,b)=>b.count-a.count),
   devices:Object.entries(v.devices).map(([fp,x])=>({fp,...x})).sort((a,b)=>b.count-a.count)}))
   .sort((a,b)=>(b.distinctIps+b.distinctDevices)-(a.distinctIps+a.distinctDevices));
  const ipSignals=Object.values(st.ipInfo||{}).sort((a,b)=>b.count-a.count).slice(0,100);
  return ajson(res,200,{blocklist:list,keySignals,ipSignals,you:{ip:myIp,device:myFp,autoUnblocked:healed},
   note:'IPs/devices shown only in admin. Device = hashed browser fingerprint (user-agent + language). Sharing signal = many distinct IPs/devices on one key.'})}
 if((p==='/api/admin/abuse/block'||p==='/api/admin/abuse/unblock')&&req.method==='POST'){
  const b=await readBody(req);const list=await loadBlocks(true);
  if(p.endsWith('/unblock')){
   if(b.mine){const myIp=ipOf(req),myFp=deviceFp(req);let n=0;
    for(const x of list){if(x.active&&((x.type==='ip'&&sameIp(x.value,myIp))||(x.type==='device'&&x.value===myFp))){
     x.active=false;x.unblockedAt=new Date().toISOString();n++}}
    if(n)await saveBlocks(list);audit('admin','unblock-mine','owner ip/device x'+n);
    return ajson(res,200,{unblockedMine:n,ip:myIp,device:myFp})}
   const blk=list.find(x=>x.id===b.id)||list.find(x=>x.active&&x.type===b.type&&x.value===String(b.value||'').trim());if(!blk)return ajson(res,404,{error:'block not found'});
   blk.active=false;blk.unblockedAt=new Date().toISOString();await saveBlocks(list);
   audit('admin','unblock',blk.type+' '+blk.value);return ajson(res,200,{unblocked:blk})}
  const type=['ip','device','key','user'].includes(b.type)?b.type:null;
  const value=String(b.value||'').trim();if(!type||!value)return ajson(res,400,{error:'type and value required'});
  const norm=type==='key'?value.toUpperCase():value;
  if(type==='ip'&&!/^(\d{1,3}\.){3}\d{1,3}$/.test(norm)&&!/^[0-9a-fA-F:]{3,45}$/.test(norm))return ajson(res,400,{error:'enter a real IP address to block'});
  if(type==='device'&&!/^[0-9a-f]{16}$/.test(norm))return ajson(res,400,{error:'device fingerprint not recognised'});
  if(type==='key'&&!/^BERA-[A-Z2-9]{6}$/.test(norm))return ajson(res,400,{error:'enter a full BERA-XXXXXX key to block'});
  if((type==='ip'&&sameIp(norm,ipOf(req)))||(type==='device'&&norm===deviceFp(req)))
   return ajson(res,400,{error:'That is your own '+(type==='ip'?'IP':'device')+' — blocking it would lock you out, so it was not blocked.'});
  const existing=activeBlock(list,type,norm);if(existing)return ajson(res,200,{block:existing,already:true});
  const blk={id:Date.now().toString(36)+Math.random().toString(36).slice(2,7),type,value:norm,
   label:String(b.label||'').slice(0,120),reason:String(b.reason||'abuse').slice(0,200),
   expiresAt:b.days?new Date(Date.now()+Math.min(365,+b.days)*864e5).toISOString():null,
   createdAt:new Date().toISOString(),active:true};
  list.unshift(blk);await saveBlocks(list.slice(0,500));
  audit('admin','block',type+' '+norm+' — '+blk.reason);
  return ajson(res,200,{block:blk})}
 if(p==='/api/admin/fraud'){
  const saved=storageReady()?await blobGetJson('admin/fraud.json')||[]:[];
  const seen=new Set(),all=[];
  for(const e of [...fraudEvents,...saved]){const id=e.type+e.detail+e.at;if(!seen.has(id)){seen.add(id);all.push(e)}}
  return ajson(res,200,{count:all.length,events:all.slice(0,100),
   rules:['Key used from more than 3 IPs in a day = possible sharing','Over 60 requests/minute from one key/IP = burst','6+ invalid key tries from one IP','Repeated invalid-key / no-key hits from one IP','5 failed admin logins = 15 min block']})}

 if(p==='/api/admin/users'){
  const users=await listBlobJson('users/');const st=await loadStats();const now=Date.now();
  const rows=[];
  for(const usr of users){const ks=await userKeys(usr);const k=ks.find(x=>!x.revoked)||ks[0];
   rows.push({id:usr.id,email:usr.email,phone:usr.phone,disabled:!!usr.disabled,createdAt:usr.createdAt,lastLoginAt:usr.lastLoginAt||null,
    plan:k?k.plan:null,keyStatus:k?(k.revoked?'revoked':k.suspended?'suspended':Date.parse(k.expiresAt)<=now?'expired':'active'):null,
    expiresAt:k?k.expiresAt:null,maskedKey:k?maskKey(k.key):null,keyCount:ks.length,lastIp:usr.lastIp||null,lastDevice:usr.lastDevice||null,lastFp:usr.lastFp||null,providers:Object.keys(usr.oauth||{}),hasPassword:!!usr.passHash,providerDetails:Object.fromEntries(Object.entries(usr.oauth||{}).map(([pr,v])=>[pr,{login:v.login||null,name:v.name||null,linkedAt:v.linkedAt||null,lastLoginAt:v.lastLoginAt||null}]))})}
  return ajson(res,200,{count:rows.length,users:rows.sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))})}
 if(p.startsWith('/api/admin/users/')&&req.method==='POST'){
  const b=await readBody(req);const usr=await loadUser(b.userId||'');
  if(!usr)return ajson(res,404,{error:'user not found'});
  if(p==='/api/admin/users/disable'){usr.disabled=true;await saveUser(usr);audit('admin','disable-user',usr.email);return ajson(res,200,{email:usr.email,disabled:true})}
  if(p==='/api/admin/users/enable'){usr.disabled=false;await saveUser(usr);audit('admin','enable-user',usr.email);return ajson(res,200,{email:usr.email,disabled:false})}
  if(p==='/api/admin/users/reset-password'){
   const temp='Bera-'+bcrypto.randomBytes(4).toString('hex');
   usr.passHash=hashPassword(temp);await saveUser(usr);audit('admin','reset-password',usr.email);
   return ajson(res,200,{email:usr.email,temporaryPassword:temp,note:'Shown once — give it to the buyer securely; they should change it after login.'})}
  if(p==='/api/admin/users/extend'){
   const days=Math.max(1,Math.min(730,+b.days||0));const ks=await userKeys(usr);let n=0;
   for(const k of ks){if(k.revoked)continue;k.expiresAt=new Date(Math.max(Date.now(),Date.parse(k.expiresAt)||0)+days*864e5).toISOString();
    await blobPutJson(keyPath(k),k);keyCache.delete(k.key);n++}
   audit('admin','extend-days',usr.email+' +'+days+'d on '+n+' key(s)');
   return ajson(res,200,{email:usr.email,extendedKeys:n,days})}
  return ajson(res,404,{error:'unknown user action'})}
 if(p==='/api/admin/keys/controls'&&req.method==='POST'){
  const b=await readBody(req);const chash=/^[a-f0-9]{64}$/.test(String(b.hash||''))?b.hash:(readableKey(String(b.key||'').toUpperCase())?keyHash(String(b.key).toUpperCase()):null);const rec=chash?await blobGetJson('keys/'+chash+'.json'):null;
  if(!rec)return ajson(res,404,{error:'key not found'});
  if(b.suspend!==undefined)rec.suspended=!!b.suspend;
  if(b.extendDays)rec.expiresAt=new Date(Math.max(Date.now(),Date.parse(rec.expiresAt)||0)+Math.min(730,+b.extendDays)*864e5).toISOString();
  if(Array.isArray(b.ipAllowlist))rec.ipAllowlist=b.ipAllowlist.map(x=>String(x).trim()).filter(x=>/^[0-9a-fA-F:.]{3,45}$/.test(x)).slice(0,20);
  if(b.ipLimit!==undefined)rec.ipLimit=b.ipLimit?Math.max(1,Math.min(100,+b.ipLimit||0)):null;
  await blobPutJson(keyPath(rec),rec);if(readableKey(rec.key))keyCache.delete(rec.key);
  audit('admin','key-controls',rec.plan+' key controls updated');
  return ajson(res,200,{plan:rec.plan,suspended:!!rec.suspended,expiresAt:rec.expiresAt,ipAllowlist:rec.ipAllowlist||[],ipLimit:rec.ipLimit||null})}

 if(p==='/api/admin/referrals'&&req.method==='GET'){
  const records=(await listBlobJson('referrals/')).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
  const users=await listBlobJson('users/');
  const top=users.filter(u=>(u.referralCount||0)>0||(u.creditsEarned||0)>0)
   .sort((a,b)=>(b.referralCount||0)-(a.referralCount||0)).slice(0,20)
   .map(u=>({email:u.email,code:u.referralCode||null,referrals:u.referralCount||0,
    credits:u.credits||0,creditsEarned:u.creditsEarned||0,freeDaysEarned:u.freeDaysEarned||0}));
  return ajson(res,200,{totals:{referrals:records.length,
    valid:records.filter(r=>r.status==='valid').length,
    flagged:records.filter(r=>r.status==='flagged').length,
    revoked:records.filter(r=>r.status==='revoked').length,
    creditsIssued:records.reduce((a,r)=>a+((r.rewards&&r.rewards.signupCredits)||0)+((r.rewards&&r.rewards.activityCredits)||0),0),
    freeDaysIssued:records.reduce((a,r)=>a+((r.rewards&&r.rewards.paidDays)||0),0)},
   top,records:records.slice(0,200),rules:REFERRAL})}
 if(p==='/api/admin/referrals/revoke'&&req.method==='POST'){
  const b=await readBody(req);
  const record=await blobGetJson('referrals/'+String(b.referredId||'')+'.json');
  if(!record)return ajson(res,404,{error:'referral not found'});
  if(record.status==='revoked')return ajson(res,200,{revoked:true,already:true});
  const referrer=await loadUser(record.referrerId);
  const creditsBack=((record.rewards&&record.rewards.signupCredits)||0)+((record.rewards&&record.rewards.activityCredits)||0);
  if(referrer&&record.status==='valid'){
   referrer.referralCount=Math.max(0,(referrer.referralCount||0)-1);
   referrer.credits=Math.max(0,(referrer.credits||0)-creditsBack);
   rewardHistory(referrer,{type:'referral-revoked',credits:-creditsBack,detail:'Admin revoked abusive referral rewards'});
   const keys=await userKeys(referrer);
   const rec=keys.find(k=>!k.revoked&&(k.bonusCredits||0)>0);
   if(rec){rec.bonusCredits=Math.max(0,(rec.bonusCredits||0)-creditsBack);
    await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key)}
   await saveUser(referrer)}
  record.status='revoked';record.revokedAt=new Date().toISOString();
  record.revokeReason=String(b.reason||'admin review').slice(0,200);
  await blobPutJson('referrals/'+record.id+'.json',record);
  const referred=await loadUser(record.referredId);
  if(referred){referred.referralStatus='revoked';await saveUser(referred)}
  audit('admin','referral-revoke',record.referredEmail+' via '+record.referrerEmail+', -'+creditsBack+' credits');
  return ajson(res,200,{revoked:true,creditsRevoked:creditsBack,
   note:'Credits revoked. Free days already granted are not clawed back.'})}

 if(p==='/api/admin/email'&&req.method==='GET'){
  const settings=await emailSettings();
  const campaigns=(await listBlobJson('email-campaigns/')).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).slice(0,20)
   .map(c=>({id:c.id,type:c.type,subject:c.subject,audience:c.audience,sent:c.sent,skipped:c.skipped,failed:c.failed,createdAt:c.createdAt}));
  const counts={};for(const kind of['all','active','buyers'])counts[kind]=(await audienceEmails(kind)).length;
  return ajson(res,200,{settings,counts,campaigns,emailConfigured:emailConfigured(),provider:emailProvider()})}
 if(p==='/api/admin/email/settings'&&req.method==='POST'){
  const b=await readBody(req),cur=await emailSettings();
  const days=Array.isArray(b.reminderDays)?[...new Set(b.reminderDays.map(Number).filter(d=>Number.isFinite(d)&&d>=0&&d<=60))].sort((a,b2)=>b2-a):cur.reminderDays;
  const settings={...cur,autoReminders:b.autoReminders!==false,reminderDays:days.length?days:[7,3,1]};
  await blobPutJson('admin/email-settings.json',settings);audit('admin','email-settings','autoReminders='+settings.autoReminders+' days='+settings.reminderDays.join(','));
  return ajson(res,200,{settings})}
 if(p==='/api/admin/email/reminders/run'&&req.method==='POST'){
  const b=await readBody(req);const r=await runExpiryReminders({dryRun:!!b.dryRun,force:true});
  audit('admin','email-reminders',(b.dryRun?'dry-run due='+(r.due||[]).length:'sent='+r.sent+' skipped='+r.skipped));
  return ajson(res,200,r)}
 if(p==='/api/admin/email/send'&&req.method==='POST'){
  const b=await readBody(req);
  const type=['promo','terms','notice'].includes(b.type)?b.type:'notice';
  const subject=String(b.subject||'').trim().slice(0,140),title=String(b.title||subject).trim().slice(0,140),body=String(b.body||'').trim().slice(0,4000);
  if(!subject||!body)return ajson(res,400,{error:'subject and message required'});
  const ctaUrl=String(b.ctaUrl||(type==='terms'?'https://beratech.loc.cc/terms':'https://beratech.loc.cc/pricing')).trim();
  if(!/^https:\/\/beratech\.loc\.cc(\/|$)/.test(ctaUrl))return ajson(res,400,{error:'button link must be on beratech.loc.cc'});
  let targets;
  if(b.audience==='test'){const e=String(b.testEmail||'').trim().toLowerCase();if(!e.includes('@'))return ajson(res,400,{error:'test email required'});targets=[e]}
  else targets=await audienceEmails(['all','active','buyers'].includes(b.audience)?b.audience:'all');
  if(!targets.length)return ajson(res,400,{error:'no recipients for that audience'});
  if(targets.length>300)return ajson(res,400,{error:'audience too large for one send ('+targets.length+') — split it'});
  let sent=0,skipped=0,failed=0;
  for(const email of targets){try{const r=await sendBrandedEmail(email,{category:type==='promo'?'promo':'notice',subject,title,body,
    highlight:b.highlight?String(b.highlight).slice(0,80):null,highlightLabel:b.highlightLabel?String(b.highlightLabel).slice(0,40):'',
    ctaLabel:String(b.ctaLabel||(type==='terms'?'Read the updated terms':'View pricing')).slice(0,40),ctaUrl});
   if(r.sent)sent++;else skipped++}catch(e){failed++;console.error('campaign',maskEmailFull(email),e.message)}}
  const campaign={id:'camp-'+Date.now().toString(36),type,subject,audience:b.audience||'all',sent,skipped,failed,createdAt:new Date().toISOString()};
  await blobPutJson('email-campaigns/'+campaign.id+'.json',campaign);
  audit('admin','email-'+type,subject+' audience='+campaign.audience+' sent='+sent+' skipped='+skipped+' failed='+failed);
  return ajson(res,200,{campaign})}
 if(p==='/api/admin/promos'&&req.method==='GET'){
  const promos=await listBlobJson('promos/');return ajson(res,200,{count:promos.length,promos})}
 if(p==='/api/admin/promos'&&req.method==='POST'){
  const b=await readBody(req);const code=String(b.code||'').trim().toUpperCase();
  if(!/^[A-Z0-9-]{3,24}$/.test(code))return ajson(res,400,{error:'code 3-24 chars A-Z 0-9 -'});
  const type=b.type==='amount'?'amount':'percent';const value=+b.value||0;
  if(value<=0||(type==='percent'&&value>90))return ajson(res,400,{error:'value must be >0 (percent max 90)'});
  const promo={code,type,value,expiresAt:b.expiresAt||null,maxUses:b.maxUses?+b.maxUses:null,uses:0,
   plans:Array.isArray(b.plans)?b.plans.filter(x=>PLANS[x]):[],disabled:false,createdAt:new Date().toISOString()};
  await blobPutJson('promos/'+code+'.json',promo);audit('admin','promo-create',code);
  return ajson(res,200,{promo})}
 if(p==='/api/admin/promos/disable'&&req.method==='POST'){
  const b=await readBody(req);const code=String(b.code||'').trim().toUpperCase();
  const promo=await blobGetJson('promos/'+code+'.json');if(!promo)return ajson(res,404,{error:'promo not found'});
  promo.disabled=b.disabled!==false;await blobPutJson('promos/'+code+'.json',promo);audit('admin','promo-disable',code);
  return ajson(res,200,{code,disabled:promo.disabled})}
 if(p==='/api/admin/alerts'||p.startsWith('/api/admin/alerts/')){
  const loadState=async()=>{const st=storageReady()?await blobGetJson('admin/alert-state.json'):null;return{deleted:(st&&st.deleted)||[],read:(st&&st.read)||[]}};
  const saveState=async(st)=>{st.deleted=[...new Set(st.deleted)].slice(-1000);st.read=[...new Set(st.read)].slice(-1000);if(storageReady())await blobPutJson('admin/alert-state.json',st)};
  const collect=async()=>{
   const stored=(storageReady()?await blobGetJson('admin/alerts.json')||[]:[]).map(x=>({read:false,...x,id:x.id||alertId(x.type,x.detail,x.at),source:'stored'}));
   const st=await loadStats();const derived=[];
   const fivexx=st.byStatus['5xx']||0;
   if(fivexx>=20)derived.push({at:new Date().toISOString(),type:'error-spike',detail:fivexx+' 5xx responses today',id:alertId('error-spike',st.date),source:'derived',read:false});
   const keys=await listBlobJson('keys/');const now=Date.now();
   for(const k of keys){const left=Date.parse(k.expiresAt)-now;
    if(!k.revoked&&left>0&&left<3*864e5)derived.push({at:new Date().toISOString(),type:'key-expiring',detail:k.plan+' key '+maskKey(k.key)+' expires in '+Math.ceil(left/864e5)+'d',id:alertId('key-expiring',k.key+k.expiresAt),source:'derived',read:false})}
   const fraudSaved=storageReady()?await blobGetJson('admin/fraud.json')||[]:[];
   for(const f of fraudSaved.slice(0,50))derived.push({at:f.at,type:'fraud',detail:f.type+': '+f.detail,id:alertId('fraud',f.type+f.detail,f.at),source:'derived',read:false});
   const state=await loadState();const del=new Set(state.deleted),rd=new Set(state.read);
   const seen=new Set(),all=[];
   for(const x of [...derived,...stored]){if(del.has(x.id)||seen.has(x.id))continue;seen.add(x.id);all.push({...x,read:!!x.read||rd.has(x.id)})}
   all.sort((x,y)=>String(y.at).localeCompare(String(x.at)));
   return{all,stored,state}};
  if(req.method==='POST'){
   const b=await readBody(req);const action=String(b.action||'');
   const{all,stored,state}=await collect();
   const persistStored=async(list)=>{if(storageReady())await blobPutJson('admin/alerts.json',list.slice(0,200))};
   if(action==='delete-all'){
    const ids=all.map(x=>x.id);state.deleted.push(...ids);state.read=[];
    await persistStored([]);await saveState(state);
    audit('admin','alerts-delete-all',ids.length+' alerts deleted');
    return ajson(res,200,{deleted:ids.length,alerts:[],total:0,unread:0})}
   if(action==='mark-all-read'){
    state.read.push(...all.map(x=>x.id));
    await persistStored(stored.map(x=>({...x,read:true})));await saveState(state);
    audit('admin','alerts-mark-all-read',all.length+' alerts marked read');
    return ajson(res,200,{marked:all.length,unread:0})}
   const ids=(Array.isArray(b.ids)?b.ids:[b.id]).map(x=>String(x||'')).filter(Boolean).slice(0,500);
   if(!ids.length)return ajson(res,400,{error:'alert id required'});
   if(action==='delete'){
    state.deleted.push(...ids);
    await persistStored(stored.filter(x=>!ids.includes(x.id)));await saveState(state);
    audit('admin','alert-delete',ids.length+' alert(s) deleted');
    return ajson(res,200,{deleted:ids.length})}
   if(action==='read'||action==='unread'){
    if(action==='read')state.read.push(...ids);else state.read=state.read.filter(x=>!ids.includes(x));
    await persistStored(stored.map(x=>ids.includes(x.id)?{...x,read:action==='read'}:x));await saveState(state);
    return ajson(res,200,{updated:ids.length,read:action==='read'})}
   return ajson(res,400,{error:'action must be delete, delete-all, read, unread or mark-all-read'})}
  const{all}=await collect();
  const filter=String(u.searchParams.get('filter')||'all'),type=String(u.searchParams.get('type')||''),q=String(u.searchParams.get('q')||'').toLowerCase();
  const page=Math.max(1,+u.searchParams.get('page')||1),limit=Math.min(100,Math.max(5,+u.searchParams.get('limit')||25));
  let rows=all;
  if(filter==='unread')rows=rows.filter(x=>!x.read);else if(filter==='read')rows=rows.filter(x=>x.read);
  if(type)rows=rows.filter(x=>x.type===type);
  if(q)rows=rows.filter(x=>(x.type+' '+x.detail).toLowerCase().includes(q));
  return ajson(res,200,{alerts:rows.slice((page-1)*limit,page*limit),total:rows.length,allTotal:all.length,
   unread:all.filter(x=>!x.read).length,page,pages:Math.max(1,Math.ceil(rows.length/limit)),limit,
   types:[...new Set(all.map(x=>x.type))].sort(),
   webhookConfigured:!!process.env.BERA_ALERT_WEBHOOK_URL,
   note:'Alerts show in admin'+(process.env.BERA_ALERT_WEBHOOK_URL?' and POST to BERA_ALERT_WEBHOOK_URL.':'. No webhook/email/WhatsApp channel configured — set BERA_ALERT_WEBHOOK_URL for external alerts.')})}

 if(p==='/api/admin/oauth'){
  if(req.method==='POST'){
   const b=await readBody(req),provider=['google','github'].includes(b.provider)?b.provider:null;
   if(!provider||typeof b.enabled!=='boolean')return ajson(res,400,{error:'provider (google|github) and enabled (true|false) required'});
   if(b.enabled&&!oauthConfigured(provider))return ajson(res,400,{error:provider+' OAuth is not configured in Vercel env yet — add client ID/secret first'});
   const st=await loadOAuthSettings(true);st[provider]={enabled:b.enabled};st.updatedAt=new Date().toISOString();
   await saveOAuthSettings(st);
   audit('admin','oauth-toggle',provider+' login '+(b.enabled?'enabled':'disabled'));
   return ajson(res,200,{provider,enabled:b.enabled,configured:oauthConfigured(provider),updatedAt:st.updatedAt})}
  const st=await loadOAuthSettings(true),users=await listBlobJson('users/');
  const auditRows=storageReady()?await blobGetJson('admin/audit.json')||[]:[];
  const prov=name=>{
   const linked=users.filter(u=>u.oauth&&u.oauth[name]);
   const events=auditRows.filter(e=>['login-'+name,'register-'+name].includes(e.action));
   const last=[...linked.map(u=>u.oauth[name].lastLoginAt||u.oauth[name].linkedAt),...events.map(e=>e.at)].filter(Boolean).sort().pop()||null;
   return{configured:oauthConfigured(name),enabled:oauthConfigured(name)&&st[name].enabled,settingEnabled:st[name].enabled,
    users:linked.length,logins7d:events.filter(e=>Date.now()-Date.parse(e.at)<7*864e5).length,
    logins30d:events.filter(e=>Date.now()-Date.parse(e.at)<30*864e5).length,
    signups30d:events.filter(e=>e.action==='register-'+name&&Date.now()-Date.parse(e.at)<30*864e5).length,lastLoginAt:last}};
  const recent=auditRows.filter(e=>/^(login|register)-(google|github)$/.test(e.action)).slice(0,30)
   .map(e=>({at:e.at,email:e.actor,action:e.action,provider:e.action.split('-')[1],detail:e.detail}));
  return ajson(res,200,{providers:{google:prov('google'),github:prov('github')},updatedAt:st.updatedAt,
   totals:{users:users.length,google:users.filter(u=>u.oauth&&u.oauth.google).length,
    github:users.filter(u=>u.oauth&&u.oauth.github).length,
    both:users.filter(u=>u.oauth&&u.oauth.google&&u.oauth.github).length,
    passwordOnly:users.filter(u=>u.passHash&&!(u.oauth&&(u.oauth.google||u.oauth.github))).length,
    oauthOnly:users.filter(u=>!u.passHash&&u.oauth&&(u.oauth.google||u.oauth.github)).length},
   recent,note:'Client secrets stay in Vercel env and are never shown here. Disabling hides the button and blocks the login route.'})}
 if(p==='/api/admin/gifts/revoke'&&req.method==='POST'){
  const b=await readBody(req),gift=await blobGetJson('gifts/'+String(b.id||'')+'.json');
  if(!gift)return ajson(res,404,{error:'gift not found'});
  const rec=await blobGetJson('keys/'+gift.keyHash+'.json');
  if(rec){rec.revoked=true;rec.revokedAt=new Date().toISOString();await blobPutJson('keys/'+gift.keyHash+'.json',rec);keyCache.delete(rec.key)}
  gift.status='revoked';gift.revokedAt=new Date().toISOString();
  await blobPutJson('gifts/'+gift.id+'.json',gift);
  audit('admin','gift-revoke','gift '+gift.maskedKey+' for '+gift.email+' revoked');
  return ajson(res,200,{id:gift.id,status:'revoked',maskedKey:gift.maskedKey,email:gift.email})}
 if(p==='/api/admin/gifts'){
  if(req.method==='POST'){
   const b=await readBody(req);
   const email=String(b.email||'').trim().toLowerCase();
   if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return ajson(res,400,{error:'valid recipient email required'});
   const plan=['starter','unlimited'].includes(b.plan)?b.plan:null;
   if(!plan)return ajson(res,400,{error:'plan must be starter or unlimited'});
   const quota=b.quotaPerDay===undefined||b.quotaPerDay===null||b.quotaPerDay===''?0:Math.floor(+b.quotaPerDay);
   if(!(quota>=0&&quota<=1000000))return ajson(res,400,{error:'quotaPerDay must be 0 (unlimited) to 1000000'});
   let expiresAt=null;
   if(b.expiresAt){const t=Date.parse(b.expiresAt);if(!t)return ajson(res,400,{error:'invalid expiry date/time'});expiresAt=new Date(t)}
   else{const hours=b.durationHours!==undefined&&b.durationHours!==''?+b.durationHours:(+b.durationDays||0)*24;
    if(!(hours>0))return ajson(res,400,{error:'set an expiry date/time or a duration in hours/days'});
    expiresAt=new Date(Date.now()+hours*3600e3)}
   if(expiresAt.getTime()<=Date.now()+60000)return ajson(res,400,{error:'expiry must be in the future'});
   if(expiresAt.getTime()>Date.now()+5*365*864e5)return ajson(res,400,{error:'expiry max 5 years'});
   const note=String(b.note||'').trim().slice(0,300),mode=b.mode==='extend'?'extend':'issue';
   let user=b.userId?await loadUser(b.userId):await loadUser(userIdFor(email)),isNewUser=false;
   if(!user){isNewUser=true;user={id:userIdFor(email),email,phone:normPhone(b.phone)||'',passHash:null,
     createdAt:new Date().toISOString(),lastLoginAt:null,disabled:false,keyHashes:[],oauth:{},
     credits:0,creditsEarned:0,freeDaysEarned:0,referralCount:0,rewardsHistory:[]};
    await ensureReferralCode(user);await saveUser(user)}
   if(user.disabled)return ajson(res,400,{error:'that buyer account is disabled — enable it first'});
   const giftId='gift-'+Date.now().toString(36)+bcrypto.randomBytes(3).toString('hex');
   let rec=null;
   if(mode==='extend'){
    const ks=await userKeys(user);rec=ks.filter(k=>!k.revoked).sort((a,c)=>Date.parse(c.expiresAt)-Date.parse(a.expiresAt))[0]||null;
    if(!rec)return ajson(res,400,{error:'no existing key to extend — use Issue new gift key'});
    rec.plan=plan;rec.quotaPerDay=quota;rec.expiresAt=expiresAt.toISOString();
    rec.gift=true;rec.giftId=giftId;rec.giftNote=note||undefined;rec.email=email;rec.userId=user.id;rec.manual=true;
    await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
    await blobPutJson('manual/GIFT-'+giftId+'.json',{ref:'GIFT-'+giftId,plan,phone:user.phone||'',key:rec.key,amount:0,kind:'gift',gift:true,giftId,email,expiresAt:rec.expiresAt,createdAt:new Date().toISOString()});
   }else{
    rec=await issueKey(plan,user.phone||'', 'GIFT-'+giftId,{kind:'gift',expiresAt:expiresAt.toISOString(),quotaPerDay:quota,
     extra:{gift:true,giftId,giftNote:note||undefined,email,userId:user.id}});
    rec.userId=user.id;await blobPutJson(keyPath(rec),rec);keyCache.delete(rec.key);
    user.keyHashes=[...new Set([...(user.keyHashes||[]),recHash(rec)])];await saveUser(user)}
   const gift={id:giftId,email,userId:user.id,isNewUser,mode,plan,quotaPerDay:quota,note,
    maskedKey:maskKey(rec.key),keyHash:recHash(rec),expiresAt:expiresAt.toISOString(),
    status:'active',amountKES:0,createdAt:new Date().toISOString(),emailed:false,emailError:null};
   if(b.sendEmail!==false){
    if(!emailConfigured())gift.emailError='Gmail email not configured in Vercel env';
    else try{await sendBrandedEmail(email,{category:'gift',subject:'Your Bera API gift key 🎁',title:'You have been gifted a Bera API key 🎁',
      body:'Hello,\n\nPlan: '+(plan==='starter'?'Starter':'Unlimited')+'\nRequests: '+(quota?quota+' per day':'unlimited')+'\nExpires: '+expiresAt.toISOString().replace('T',' ').slice(0,16)+' UTC'+(note?'\n\nNote: '+note:'')+'\n\nUse your key in the x-api-key header.',
      highlightLabel:'YOUR API KEY',highlight:rec.key,copyUrl:'https://beratech.loc.cc/account',copyLabel:'Copy key in my account',ctaLabel:'Open my account',ctaUrl:'https://beratech.loc.cc/account'});
     gift.emailed=true}catch(e){gift.emailError=e.message.slice(0,160)}}
   await blobPutJson('gifts/'+giftId+'.json',gift);
   audit('admin','gift-key','gift '+gift.maskedKey+' '+plan+' for '+email+' expires '+gift.expiresAt.slice(0,16)+' mode='+mode+' emailed='+gift.emailed+' KES 0');
   return ajson(res,200,{gift:{...gift,keyHash:undefined},apiKey:rec.key,
    message:'Gift key '+(mode==='extend'?'extended':'issued')+' for '+email+', expires '+gift.expiresAt+(gift.emailed?'. Email sent.':'. Email NOT sent: '+(gift.emailError||'disabled'))})}
  const gifts=(await listBlobJson('gifts/')).map(g=>{const{_path,_hash,...gr}=g;return{...gr,keyHash:undefined,
    status:g.status==='revoked'?'revoked':Date.parse(g.expiresAt)<=Date.now()?'expired':'active',
    daysLeft:Math.max(0,Math.ceil((Date.parse(g.expiresAt)-Date.now())/864e5))}})
   .sort((a,b)=>Date.parse(a.expiresAt)-Date.parse(b.expiresAt));
  return ajson(res,200,{count:gifts.length,active:gifts.filter(g=>g.status==='active').length,
   expiring7d:gifts.filter(g=>g.status==='active'&&Date.parse(g.expiresAt)-Date.now()<7*864e5).length,
   revenueKES:0,gifts,note:'Gift keys are KES 0 revenue. Full key is emailed to the recipient and shown once here; lists show it masked.'})}
 if(p==='/api/admin/regions'){
  if(req.method==='POST'){
   const b=await readBody(req);const scope=['global','key','user'].includes(b.scope)?b.scope:null;
   const mode=['off','allow','block'].includes(b.mode)?b.mode:null;
   const countries=[...new Set((Array.isArray(b.countries)?b.countries:[]).map(x=>String(x).trim().toUpperCase()).filter(x=>/^[A-Z]{2}$/.test(x)))].slice(0,300);
   if(!scope||!mode)return ajson(res,400,{error:'scope (global|key|user) and mode (off|allow|block) required'});
   if(mode!=='off'&&!countries.length)return ajson(res,400,{error:'select at least one country'});
   const r=await loadRegions(true);let label='All API traffic';
   if(scope==='global'){r.global=mode==='off'?null:{mode,countries,updatedAt:new Date().toISOString()}}
   else if(scope==='key'){
    const key=String(b.target||'').trim().toUpperCase();
    if(!/^BERA-[A-Z2-9]{6}$/.test(key))return ajson(res,400,{error:'enter a full BERA-XXXXXX key'});
    label=maskKey(key);
    if(mode==='off')delete r.keys[keyHash(key)];else r.keys[keyHash(key)]={mode,countries,label,updatedAt:new Date().toISOString()}}
   else{
    const target=String(b.target||'').trim();
    let usr=await loadUser(target);
    if(!usr&&target.includes('@'))usr=await loadUser(userIdFor(target));
    if(!usr)return ajson(res,404,{error:'buyer not found — use their email or user id'});
    label=usr.email;
    if(mode==='off')delete r.users[usr.id];else r.users[usr.id]={mode,countries,label,updatedAt:new Date().toISOString()}}
   await saveRegions(r);
   audit('admin','region-restriction',scope+' '+label+' mode='+mode+(countries.length?' countries='+countries.join(','):''));
   return ajson(res,200,{saved:true,scope,label,mode,countries,regions:r})}
  const r=await loadRegions(true);
  return ajson(res,200,{regions:r,currentCountry:countryOf(req),
   note:'Country from Vercel geo headers. Block = listed countries denied. Allow only = everyone else denied (unknown country denied). Applies to API, Movies, Sports and try-it; admin, status and payment callbacks are exempt.'})}
 if(p==='/api/admin/activity/clear'&&req.method==='POST'){
  // Clears ONLY the recent-activity log sources: audit events, alerts and
  // recent visits. Keys, buyers, payments and analytics totals untouched.
  const auditRows=storageReady()?await blobGetJson('admin/audit.json')||[]:[];
  const alertRows=storageReady()?await blobGetJson('admin/alerts.json')||[]:[];
  const visitRows=recentCache||(storageReady()?await blobGetJson('analytics/recent.json')||[]:[]);
  // Suppress currently-derived alerts too, else error-spike/key-expiring
  // would reappear in the feed immediately after clearing.
  const derivedIds=[];const stA=await loadStats();
  if((stA.byStatus['5xx']||0)>=20)derivedIds.push(alertId('error-spike',stA.date));
  const nowA=Date.now();
  for(const k of await listBlobJson('keys/')){const left=Date.parse(k.expiresAt)-nowA;
   if(!k.revoked&&left>0&&left<3*864e5)derivedIds.push(alertId('key-expiring',k.key+k.expiresAt))}
  const fraudSaved=storageReady()?await blobGetJson('admin/fraud.json')||[]:[];
  for(const f of fraudSaved.slice(0,50))derivedIds.push(alertId('fraud',f.type+f.detail,f.at));
  if(storageReady()){
   const state=await blobGetJson('admin/alert-state.json')||{deleted:[],read:[]};
   state.deleted=[...new Set([...(state.deleted||[]),...alertRows.map(x=>x.id||alertId(x.type,x.detail,x.at)),...derivedIds])].slice(-1000);
   state.read=[];
   await blobPutJson('admin/alert-state.json',state);
   await blobPutJson('admin/audit.json',[]);
   await blobPutJson('admin/alerts.json',[]);
   await blobPutJson('analytics/recent.json',[])}
  recentCache=[];
  return ajson(res,200,{cleared:{audit:auditRows.length,alerts:alertRows.length+derivedIds.length,visits:visitRows.length},
   message:'Recent activity cleared'})}
 if(p==='/api/admin/audit/clear'&&req.method==='POST'){
  const rows=storageReady()?await blobGetJson('admin/audit.json')||[]:[];
  if(storageReady())await blobPutJson('admin/audit.json',[]);
  audit('admin','audit-clear',rows.length+' audit events cleared');
  return ajson(res,200,{cleared:rows.length})}
 if(p==='/api/admin/audit'){
  const rows=storageReady()?await blobGetJson('admin/audit.json')||[]:[];
  return ajson(res,200,{count:rows.length,events:rows.slice(0,200)})}
 if(p==='/api/admin/recovery'&&req.method==='GET'){
  const rows=(await listBlobJson('recovery/')).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
  return ajson(res,200,{count:rows.length,pending:rows.filter(x=>x.status==='pending').length,requests:rows})}
 if((p==='/api/admin/recovery/approve'||p==='/api/admin/recovery/reject')&&req.method==='POST'){
  const b=await readBody(req),rq=await blobGetJson('recovery/'+String(b.id||'')+'.json');
  if(!rq)return ajson(res,404,{error:'recovery request not found'});
  if(rq.status!=='pending')return ajson(res,409,{error:'request already '+rq.status});
  if(p.endsWith('reject')){rq.status='rejected';rq.decidedAt=new Date().toISOString();
   await blobPutJson('recovery/'+rq.id+'.json',rq);audit('admin','recovery-reject',rq.id+' '+rq.email);
   return ajson(res,200,{id:rq.id,status:'rejected'})}
  const planId=PLANS[b.plan]?b.plan:(rq.amount>=1000?'unlimited':'starter');
  const usr=await loadUser(rq.userId);if(!usr)return ajson(res,404,{error:'buyer account not found'});
  const dup=(await listBlobJson('orders/')).find(o=>o.receiptHash===rq.receiptHash&&o.claimedByUserId&&o.claimedByUserId!==usr.id);
  if(dup)return ajson(res,409,{error:'receipt already claimed by another account'});
  const ref='BERA-'+planId.toUpperCase()+'-REC-'+rq.id.replace(/^REC-/,'');
  const {rec}=await issueOrExtendForUser(usr,planId,ref,rq.amount||PLANS[planId].price,rq.receipt);
  rq.status='approved';rq.plan=planId;rq.decidedAt=new Date().toISOString();rq.orderRef=ref;
  await blobPutJson('recovery/'+rq.id+'.json',rq);
  audit('admin','recovery-approve',rq.id+' '+usr.email+' '+planId);addAlert('key-recovery-approved','Recovery '+rq.id+' approved for '+usr.email);
  return ajson(res,200,{id:rq.id,status:'approved',plan:planId,email:usr.email,expiresAt:rec.expiresAt})}
 if(p==='/api/admin/export'){
  const type=u.searchParams.get('type')||'keys';let rows=[];
  if(type==='keys'){const keys=await listBlobJson('keys/');
   rows=[['key_masked','plan','status','phone','expires','created'],...keys.map(k=>[maskKey(k.key),k.plan,k.revoked?'revoked':k.suspended?'suspended':'active',k.phone||'',k.expiresAt,k.createdAt])]}
  else if(type==='users'){const users=await listBlobJson('users/');
   rows=[['email','phone','disabled','joined','last_login'],...users.map(x=>[x.email,x.phone,x.disabled?'yes':'no',x.createdAt,x.lastLoginAt||''])]}
  else if(type==='payments'){const paid=(await listBlobJson('orders/')).filter(isRealPaidOrder);
   rows=[['ref','plan','amount_kes','phone','paid_at'],...paid.map(o=>[o.ref,o.plan,o.amount||PLANS[o.plan].price,o.phone||'',o.paidAt])]}
  else if(type==='visitors'){const recent=storageReady()?await blobGetJson('analytics/recent.json')||[]:[];
   rows=[['time','page','country','city','device','browser','referrer','visitor'],...recent.map(v=>[v.at,v.page,v.country,v.city||'',v.device,v.browser,v.referrer,v.newVisitor?'new':'returning'])]}
  else if(type==='audit'){const ev=storageReady()?await blobGetJson('admin/audit.json')||[]:[];
    rows=[['time','actor','action','detail'],...ev.map(x=>[x.at,x.actor,x.action,x.detail])]}
   else if(type==='alerts'){const ev=storageReady()?await blobGetJson('admin/alerts.json')||[]:[];
    rows=[['time','type','detail','read'],...ev.map(x=>[x.at,x.type,x.detail,x.read?'yes':'no'])]}
   else return ajson(res,400,{error:'type must be keys|users|payments|visitors|audit|alerts'});
  res.writeHead(200,{'content-type':'text/csv','content-disposition':'attachment; filename="bera-'+type+'.csv"','cache-control':'no-store'});
  return res.end(rows.map(r=>r.map(csvCell).join(',')).join('\n'))}

 if(p==='/api/admin/requests')return ajson(res,200,{count:reqLog.length,requests:reqLog.slice(0,100),note:'Recent requests on this serverless instance; daily totals persist in overview.'});
 return ajson(res,404,{error:'unknown admin route'})}

// Bera API favicon set (navy rounded square, white B, red play mark), embedded so icons ship with the code.
const FAVICONS={"favicon.ico": ["image/x-icon", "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"], "favicon-16x16.png": ["image/png", "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAACf0lEQVR4nIWTSWhTURiFv3vvy3svL000qXNtHVqKKAXFqog4IK6Ugu5cGBRFRERXFqQFh4UTVBCkogtxoSKKoFDciCCIojiA4MaFqKCtUmmNSZs27+Xe6yKx2BLw7O7wH845/EcArLz6Jvbj2omj4XixA4tDBYLJsNXbsusHfXP2nep5e6A9Eht3X/c/vLvRN5bPbdE6qjE3FRalYsRT0x8vWZ7tEA3t27ryQ99Pl8NSJJVSUkqEEBOfjbFYaydRGK2143qxVP3cbicsFXcYHRmplAJkYWQUjAFrQQhcz8XzPIwxEwRSKYyOTFgq7qj6FRIwABvWrqIuEaCUohSGfPz0hS9f+wni8SlKhAQqgQkhJh6vXzrH4gWNaK1RSvErl+dg53HuPXhIIlmH1oZ/ISfFYy1hGFEsjuE3LGPz9izp6SkO7N6JLmtUjYidfw9CCCwW13M5d7yTlkULCKOIW3cfgJTkhMTF4AG6FsFfFUpKtm7ZRCKIg7FMa2xglpSsDku8E5JvUpKsWnamDkuhKIyMsrRtHSD4/OMD51sWks0N0FzWDPoJuqfVc8ePU1fLQhD4pJJ19F7uoT6TZmHMYWDXHloPH2I8lSLTc4Ez+SGeu/MYEVNCBHjy7CVPX7xm/ZqVLGpt5tHFy1AcJmpsInOyG3X7JrN9h7awREHKigJrjfmb794jxypLU9YgBJmYwyvlMbO/n+ELl3B6exkMLe8Trkkag+N6wf1xFWuvrjKJIJhQo4DfQtAtmjh75RozRn/xU8XpSs/Q3z0/1uT69/9bJgkUhGC+1rRZw3upGHA9ZidSj90V2Q4B/6+zg2VMSFsQkqQ15bQb78vsr9T5D1i1CDnxkZmcAAAAAElFTkSuQmCC"], "favicon-32x32.png": ["image/png", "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"], "apple-touch-icon.png": ["image/png", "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"], "icon-192.png": ["image/png", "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"], "icon-512.png": ["image/png", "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"]};
async function servePublic(req,res,file){
 const candidates=[path.join(__dirname,'public',file),path.join(process.cwd(),'public',file),path.join(process.cwd(),'bera-api','public',file),path.join('/var/task','public',file),path.join('/var/task','bera-api','public',file)];
 for(const c of candidates){try{const html=fs.readFileSync(c);secHeaders(res);res.writeHead(200,{'content-type':'text/html','content-length':html.length,'cache-control':'no-store'});return res.end(html)}catch(e){}}
 const host=String(req.headers.host||'');
 if(/^[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/i.test(host)||host==='api.beratech.loc.cc'){
  const r=await fetch('https://'+host+'/'+file,{signal:AbortSignal.timeout(15000)});
  if(r.ok){const html=Buffer.from(await r.arrayBuffer());res.writeHead(200,{'content-type':'text/html','content-length':html.length,'cache-control':'no-store'});return res.end(html)}
 }
 throw new Error('public file not found: '+file);
}
async function handler(req,res){try{await loadCredSettings()}catch(e){}
 const u=new URL(req.url,'http://x');let p=u.pathname;if(u.searchParams.get('__path')){const pp=u.searchParams.get('__path');p=pp==='playground'?'/playground':'/api/'+pp;u.searchParams.delete('__path')}
 secHeaders(res);
 const sensitive=p.startsWith('/api/admin/')||p.startsWith('/api/account/')||p.startsWith('/auth/')||p.startsWith('/api/keys/')||p.startsWith('/api/payments/');
 if(!sensitive){res.setHeader('access-control-allow-origin','*');res.setHeader('access-control-allow-headers','content-type,range,x-api-key,authorization')}
 if(p.startsWith('/api/movies')||p.startsWith('/api/sports')||p.startsWith('/api/tv')||p.startsWith('/api/novels')||p.startsWith('/api/tryit')||p.startsWith('/api/keys')||p.startsWith('/api/payments')||p.startsWith('/api/account')||p.startsWith('/api/admin'))res.__auth=true;
 // CSRF: cookie-authenticated POSTs must come from our own origin when Origin is sent.
 if(req.method==='POST'&&(p.startsWith('/api/account/')||p.startsWith('/api/admin/')||p==='/api/keys/buy'||p==='/api/keys/cancel')){
  const origin=String(req.headers.origin||'');
  if(origin){let oh='';try{oh=new URL(origin).host}catch(e){}
   // Custom domain arrives via Cloudflare Worker: Host is the Vercel origin,
   // real host is in x-forwarded-host. Allow our own domains only.
   const allowed=new Set(['beratech.loc.cc','api.beratech.loc.cc','bera-api.vercel.app',
    String(req.headers.host||''),String(req.headers['x-forwarded-host']||'').split(',')[0].trim()]);
   if(!allowed.has(oh))return json(res,403,{error:'cross-origin request blocked'})}}
 // General abuse cap per IP (movies unlimited plans keep a high ceiling).
 if(p.startsWith('/api/')&&p!=='/api/track'){
  const limit=(p.startsWith('/api/movies/')||p.startsWith('/api/sports/')||p.startsWith('/api/tv')||p.startsWith('/api/novels'))?600:180;
  if(rateHit(ipRate,ipHash(ipOf(req))+':'+(p.startsWith('/api/movies/')?'m':'a'),limit,60000))return json(res,429,{error:'rate limit — slow down and retry in a minute'})}
 logRequest(req,res,p,u);
 if(p.startsWith('/api/')&&!p.startsWith('/api/admin/')&&p!=='/api/status'&&p!=='/api/track'&&!p.startsWith('/api/payments/')){
  const blk=await blockCheck(req,{});
   if(blk)return json(res,403,{error:'Access blocked ('+blk.type+') — contact support if this is a mistake'})}
  if(p.startsWith('/api/')&&!p.startsWith('/api/admin/')&&p!=='/api/status'&&p!=='/api/track'&&!p.startsWith('/api/payments/')){
   const rd=await regionCheck(req,{globalOnly:true});
   if(rd)return region403(res,rd)}
 if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
 try{
  const iconName=p.replace(/^\//,'').replace(/^api\//,'');
  if(FAVICONS[iconName]){const [ct,b64]=FAVICONS[iconName];const buf=Buffer.from(b64,'base64');res.writeHead(200,{'content-type':ct,'content-length':buf.length,'cache-control':'public, max-age=604800, immutable'});return res.end(buf)}
  if(p==='/'||p==='/index.html'||p==='/playground')return servePublic(req,res,'index.html');
  if(p==='/admin'||p==='/admin.html')return servePublic(req,res,'admin.html');

  if(p==='/api/email/unsubscribe'){
   const email=String(u.searchParams.get('e')||'').trim().toLowerCase(),cat=u.searchParams.get('c')==='reminders'?'reminders':'promo',t=String(u.searchParams.get('t')||'');
   const ok=email.includes('@')&&t.length===32&&safeEq(t,unsubToken(email,cat));
   if(ok){const cur=await blobGetJson(emailPrefPath(email)).catch(()=>null)||{email};cur[cat]=false;cur.updatedAt=new Date().toISOString();await blobPutJson(emailPrefPath(email),cur)}
   res.writeHead(ok?200:400,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
   return res.end(brandedEmailHtml({title:ok?'You are unsubscribed':'Link not valid',body:ok?'You will no longer receive '+(cat==='reminders'?'renewal reminder':'promotional')+' emails from Bera API. Account, gift, security and terms emails will still reach you.':'This unsubscribe link is not valid. Contact us on WhatsApp and we will remove you manually.',ctaLabel:'Back to Bera API',ctaUrl:'https://beratech.loc.cc'}))}
  if(p==='/api/cron/email-reminders'){
   const secret=process.env.CRON_SECRET||'';
   if(secret&&req.headers.authorization!=='Bearer '+secret)return json(res,401,{error:'cron auth required'});
   const r=await runExpiryReminders({});return json(res,200,{ok:true,...r,due:(r.due||[]).length})}
  if(p==='/api/track')return trackRoute(req,res);
  if(p.startsWith('/api/admin/')){const r=await adminRoute(req,res,u,p);if(r!==null)return r}
  if(p==='/pricing'||p==='/pricing.html')return servePublic(req,res,'pricing.html');
  if(p==='/register'||p==='/login'||p==='/account')return servePublic(req,res,'account.html');
  if(p==='/status')return servePublic(req,res,'status.html');
  if(p==='/privacy'||p==='/privacy.html')return servePublic(req,res,'privacy.html');
  if(p==='/terms'||p==='/terms.html')return servePublic(req,res,'terms.html');
  if(p==='/api/status')return statusRoute(req,res);
  if(p.startsWith('/auth/')||p==='/api/account/oauth/status'){const r=await oauthRoute(req,res,u,p);if(r!==null)return r}
  if(p.startsWith('/api/account/')){const r=await accountRoute(req,res,u,p);if(r!==null)return r}
  if(p==='/robots.txt'){res.writeHead(200,{'content-type':'text/plain'});return res.end('User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /account\nSitemap: https://beratech.loc.cc/sitemap.xml\n')}
  if(p==='/sitemap.xml'){res.writeHead(200,{'content-type':'application/xml'});return res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['/','/docs','/movies','/pricing','/status','/register','/login','/privacy','/terms'].map(x=>'<url><loc>https://beratech.loc.cc'+x+'</loc></url>').join('')+'</urlset>')}
  if(p==='/movies'||p==='/movies.html')return servePublic(req,res,'movies.html');
  if(p==='/docs'||p==='/docs.html')return servePublic(req,res,'docs.html');
  if(p==='/api/tryit/status'){
   const own=req.headers['x-api-key']||'';
   if(own){const rec=await lookupKeyOrTest(own);if(rec&&rec.plan==='test')await loadTestLimit();
    if(!rec||rec.revoked||Date.now()>Date.parse(rec.expiresAt))return json(res,401,{error:'key not accepted',status:!rec?'invalid':rec.revoked?'revoked':'expired',pricing:'https://beratech.loc.cc/pricing'});
    const quota=effectiveQuota(rec),used=rec.plan==='test'?peekUsage('test:'+ipHash(ipOf(req))):peekUsage('key:'+rec.key);
    return json(res,200,{mode:'own-key',plan:rec.plan,label:rec.plan==='test'?'Test key':rec.plan,limit:quota||'unlimited',usedToday:used,remainingToday:quota?Math.max(0,quota-used):'unlimited',expiresAt:rec.expiresAt})}
   const sessUser=await sessionUser(req),acctRec=sessUser?await bestAccountKey(sessUser):null;
   if(acctRec){const quota=effectiveQuota(acctRec),usedA=peekUsage('key:'+acctRec.key);
    return json(res,200,{mode:'account-key',plan:acctRec.plan,label:'Your account key ('+acctRec.plan+')',testKeyConfigured:true,limit:quota||'unlimited',usedToday:usedA,remainingToday:quota?Math.max(0,quota-usedA):'unlimited',expiresAt:acctRec.expiresAt,coverage:['Movies','Sports','TV','Novels'],note:'Try-it uses the key on your logged-in account for Movies + Sports + TV + Novels. No need to paste it.'})}
   let used=peekUsage('test:'+ipHash(ipOf(req)));
   if(!used&&blob){const cur=await blobGetJson('usage/test-'+today()+'-'+ipHash(ipOf(req))+'.json');if(cur)used=cur.used||0}
   const tl=await loadTestLimit();return json(res,200,{mode:'test-key',plan:'test',label:'Test key · '+tl+' requests/day',testKeyConfigured:!!(await siteTestKey()),limit:tl,usedToday:used,remainingToday:Math.max(0,tl-used),note:'Try-it uses the site Test key by default ('+tl+' requests/day per IP). Paste a Starter/Yearly key for unlimited.',pricing:'https://beratech.loc.cc/pricing'})}
  if(p==='/api/tryit'){
   if(req.method!=='GET'&&req.method!=='HEAD')return json(res,405,{error:'GET only'});
   const target=u.searchParams.get('target')||u.searchParams.get('path')||'';
   let tu;try{tu=new URL(target,'http://x')}catch(e){return json(res,400,{error:'bad path'})}
   if((!tu.pathname.startsWith('/api/movies')&&!tu.pathname.startsWith('/api/sports')&&!tu.pathname.startsWith('/api/tv')&&!tu.pathname.startsWith('/api/novels'))||tu.pathname.includes('..'))return json(res,400,{error:'Try-it proxy only serves /api/movies/*, /api/sports/*, /api/tv/* and /api/novels/* paths'});
   const own=req.headers['x-api-key']||'';
   let acctKey='';
   if(!own){const sessUser=await sessionUser(req),acctRec=sessUser?await bestAccountKey(sessUser):null;if(acctRec)acctKey=acctRec.key}
   const siteKey=(!own&&!acctKey)?await siteTestKey():'';
   if(!own&&!acctKey&&!siteKey)return json(res,503,{error:'Test key not configured on server',pricing:'https://beratech.loc.cc/pricing'});
   req.headers['x-api-key']=own||acctKey||siteKey;
   res.setHeader('x-bera-tryit',own?'own-key':acctKey?'account-key':'test-key');
   req.url=tu.pathname+tu.search;
   return handler(req,res)}
  if(p.startsWith('/api/keys/')||p.startsWith('/api/payments/')){const r=await keysRoute(req,res,u,p);if(r!==null)return r}
  // One-hop HLS segments: playlist stays key-gated; the segment token is a
  // 36-hex capability expiring in 30min, so browsers fetch segments direct
  // from this project instead of via the Cinemax proxy (halves Vercel
  // Fast Origin Transfer: bytes counted once, not in both projects).
  const hlsSegCap=(req.method==='GET'||req.method==='HEAD')&&/^\/api\/movies\/hls-seg\/[a-f0-9]{36}\/(\d+|init)\.ts$/.test(p);
  if(!hlsSegCap&&(p==='/api/movies'||p.startsWith('/api/movies/')||p==='/api/sports'||p.startsWith('/api/sports/')||p==='/api/tv'||p.startsWith('/api/tv/')||p==='/api/novels'||p.startsWith('/api/novels/'))){if(!(await movieGate(req,res,u)))return}
  if(p==='/api/health')return json(res,200,{status:'ok',blob:!!blob,uptime_seconds:Math.floor(process.uptime())});
  if(p==='/api/music/search'){const q=u.searchParams.get('q')||'';const d=await cached('s:'+q,600000,()=>innertube('search',{query:q}));const items=parseItems(d);return json(res,200,{query:q,count:items.length,topResult:items[0]||null,results:items})}
  if(p==='/api/music/suggestions'){const q=u.searchParams.get('q')||'';const d=await innertube('music/get_search_suggestions',{input:q});const s=[];(function w(o){if(!o||typeof o!=='object')return;if(o.searchSuggestionRenderer)s.push(runs(o.searchSuggestionRenderer.suggestion));for(const v of Object.values(o))w(v)})(d);return json(res,200,{query:q,suggestions:[...new Set(s)]})}
  if(p==='/api/music/home'){const d=await browse('FEmusic_home');return json(res,200,{shelves:shelves(d)})}
  if(p==='/api/music/charts'){const d=await browse('FEmusic_charts');return json(res,200,{shelves:shelves(d),results:parseItems(d)})}
  if(p==='/api/music/explore'){const d=await browse('FEmusic_explore');return json(res,200,{shelves:shelves(d),results:parseItems(d)})}
  if(p==='/api/music/new-releases'){const d=await browse('FEmusic_new_releases');return json(res,200,{shelves:shelves(d),results:parseItems(d)})}
  if(p==='/api/music/moods'){const d=await browse('FEmusic_moods_and_genres');return json(res,200,{results:parseItems(d)})}
  const m=p.match(/^\/api\/music\/(artist|album|playlist)\/(.+)$/);
  if(m){const d=await browse(decodeURIComponent(m[2]));return json(res,200,{type:m[1],id:decodeURIComponent(m[2]),shelves:shelves(d),results:parseItems(d)})}
  if(p==='/api/video/search'){const q=u.searchParams.get('q')||'';const d=await cached('v:'+q,600000,()=>innertube('search',{query:q},false));const items=parseItems(d);return json(res,200,{query:q,count:items.length,results:items})}
  if(p==='/api/lyrics'){const title=u.searchParams.get('title')||'',artist=u.searchParams.get('artist')||'';
   const d=await cached('l:'+title+artist,3600000,async()=>{const r=await fetch(`https://lrclib.net/api/get?track_name=${enc(title)}&artist_name=${enc(artist)}`,{headers:{'user-agent':'BeraAPI/1.0'},signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error('lyrics not found');return r.json()});
   const lines=(d.syncedLyrics||'').split('\n').map(l=>{const mm=l.match(/\[(\d+):([\d.]+)\]\s*(.*)/);return mm?{time:+mm[1]*60+ +mm[2],text:mm[3]}:null}).filter(Boolean);
   return json(res,200,{title:d.trackName,artist:d.artistName,album:d.albumName,duration:d.duration,source:'lrclib',synced:lines,plain:d.plainLyrics})}
  const dl=p.match(/^\/api\/(download|stream)\/([A-Za-z0-9_-]{11})$/);
  if(dl)return streamAudio(req,res,dl[2],dl[1]==='download',u.searchParams.get('title'),u.searchParams.get('artist'));
  if(p==='/api/ai/chat'){const q=u.searchParams.get('q')||u.searchParams.get('prompt')||'';if(!q)return json(res,400,{error:'q required'});
   const r=await fetch('https://text.pollinations.ai/'+enc(q),{signal:AbortSignal.timeout(15000)});const t=await r.text();if(!r.ok)throw new Error('AI HTTP '+r.status);return json(res,200,{prompt:q,response:t.trim()})}

  const q=u.searchParams.get('q')||u.searchParams.get('query')||'';
  // ---- Music more ----
  if(p==='/api/music/trending'){const d=await browse('FEmusic_charts');return json(res,200,{results:parseItems(d).slice(0,50)})}
  const radio=p.match(/^\/api\/music\/(radio|next|related)\/([A-Za-z0-9_-]{11})$/);
  if(radio){const d=await innertube('next',{videoId:radio[2],playlistId:'RDAMVM'+radio[2]});return json(res,200,{id:radio[2],results:parseItems(d)})}
  if(p==='/api/deezer/search'){const d=await getJson(`https://api.deezer.com/search?q=${enc(q)}&limit=25`);return json(res,200,{query:q,results:(d.data||[]).map(x=>({id:x.id,title:x.title,artist:x.artist?.name,album:x.album?.title,cover:x.album?.cover_xl,duration:x.duration,preview:x.preview,link:x.link}))})}
  if(p==='/api/deezer/chart'){const d=await getJson('https://api.deezer.com/chart/0/tracks?limit=25');return json(res,200,{results:(d.data||[]).map(x=>({id:x.id,title:x.title,artist:x.artist?.name,cover:x.album?.cover_xl,preview:x.preview}))})}
  if(p==='/api/itunes/search'){const d=await getJson(`https://itunes.apple.com/search?term=${enc(q)}&media=music&limit=25`);return json(res,200,{query:q,results:(d.results||[]).map(x=>({id:x.trackId,title:x.trackName,artist:x.artistName,album:x.collectionName,cover:(x.artworkUrl100||'').replace('100x100','600x600'),preview:x.previewUrl,genre:x.primaryGenreName}))})}
  // ---- Video ----
  if(p==='/api/video/trending'){const d=await cached('vt',600000,()=>innertube('search',{query:'trending music kenya'},false));return json(res,200,{results:parseItems(d)})}
  const vinfo=p.match(/^\/api\/video\/info\/([A-Za-z0-9_-]{11})$/);
  if(vinfo){const m=await videoMeta(vinfo[1]);return json(res,200,{id:vinfo[1],...m,thumbnail:`https://i.ytimg.com/vi/${vinfo[1]}/maxresdefault.jpg`,qualities:[144,240,360,480,720,1080]})}
  const vdl=p.match(/^\/api\/video\/download\/([A-Za-z0-9_-]{11})$/);
  if(vdl){const quality=u.searchParams.get('quality')||'720',fmt=u.searchParams.get('format')||'mp4';const name=await fileName(vdl[1],u.searchParams.get('title'),u.searchParams.get('artist'));
   if(fmt==='mp3')return streamAudio(req,res,vdl[1],true,u.searchParams.get('title'),u.searchParams.get('artist'));
   return proxyBinary(res,`https://ytv.xcasper.tech/api/download/${vdl[1]}?format=mp4&quality=${enc(quality)}`,'video/mp4',name+'.mp4')}
  // ---- Lyrics more ----
  if(p==='/api/lyrics/search'){const d=await getJson(`https://lrclib.net/api/search?track_name=${enc(u.searchParams.get('title')||q)}&artist_name=${enc(u.searchParams.get('artist')||'')}`);return json(res,200,{count:d.length,results:d.slice(0,10).map(x=>({id:x.id,title:x.trackName,artist:x.artistName,album:x.albumName,duration:x.duration,hasSynced:!!x.syncedLyrics}))})}
  if(p==='/api/lyrics/plain'||p==='/api/lyrics/synced'){const title=u.searchParams.get('title')||'',artist=u.searchParams.get('artist')||'';
   const d=await getJson(`https://lrclib.net/api/get?track_name=${enc(title)}&artist_name=${enc(artist)}`);
   if(p.endsWith('plain'))return json(res,200,{title:d.trackName,artist:d.artistName,plain:d.plainLyrics});
   const lines=(d.syncedLyrics||'').split('\n').map(l=>{const mm=l.match(/\[(\d+):([\d.]+)\]\s*(.*)/);return mm?{time:+mm[1]*60+ +mm[2],text:mm[3]}:null}).filter(Boolean);
   return json(res,200,{title:d.trackName,artist:d.artistName,synced:lines})}
  // ---- AI ----
  if(p==='/api/ai/models'){const d=await getJson('https://text.pollinations.ai/models');return json(res,200,{models:d})}
  if(p==='/api/ai/image'){const prompt=u.searchParams.get('prompt')||q;if(!prompt)return json(res,400,{error:'prompt required'});
   return proxyBinary(res,`https://image.pollinations.ai/prompt/${enc(prompt)}?width=${enc(u.searchParams.get('width')||'1024')}&height=${enc(u.searchParams.get('height')||'1024')}&nologo=true`,'image/jpeg')}
  // ---- Social downloaders ----
  if(p==='/api/download/tiktok'){const url=u.searchParams.get('url')||'';if(!/tiktok\.com\//i.test(url))return json(res,400,{error:'valid TikTok url required'});
   const d=await getJson('https://www.tikwm.com/api/?url='+enc(url));if(d.code!==0)throw new Error(d.msg||'tiktok failed');
   const x=d.data;return json(res,200,{title:x.title,author:x.author?.unique_id,cover:x.cover,video:x.play,video_hd:x.hdplay,audio:x.music,duration:x.duration})}
  if(p==='/api/download/instagram'){const url=u.searchParams.get('url')||'';if(!/instagram\.com\//i.test(url))return json(res,400,{error:'valid Instagram url required'});const d=await getJson('https://ig.xcasper.tech/api/scrape?url='+enc(url));return json(res,200,{result:d})}
  if(p==='/api/download/facebook'){const url=u.searchParams.get('url')||'';if(!/(facebook\.com|fb\.watch)\//i.test(url))return json(res,400,{error:'valid Facebook url required'});const d=await getJson('https://fb.xcasper.tech/scrape-best?url='+enc(url));return json(res,200,{result:d})}
  if(p==='/api/audiomack/search'){const d=await getJson('https://am.xcasper.tech/api/search?q='+enc(q));return json(res,200,{query:q,count:d.count,results:d.results})}
  const amdl=p.match(/^\/api\/audiomack\/download\/(.+)$/);
  if(amdl){const amid=decodeURIComponent(amdl[1]),amname=safeName(u.searchParams.get('title')||'song')||'song';
   if(SEG_BASE){res.writeHead(302,{location:audioWorkerUrl('am-'+bcrypto.createHash('sha256').update(amid).digest('hex').slice(0,16),[`https://am.xcasper.tech/api/download/${enc(amid)}`],true,amname),'x-bera-source':'cloudflare','cache-control':'private, no-store','access-control-allow-origin':'*'});return res.end()}
   return proxyBinary(res,`https://am.xcasper.tech/api/download/${enc(amid)}`,'audio/mpeg',amname+'.mp3')}
  if(p==='/api/spotify/info'){const url=u.searchParams.get('url')||'';const id=(url.match(/track\/([A-Za-z0-9]+)/)||[])[1];if(!id)return json(res,400,{error:'spotify track url required'});
   const r=await fetch('https://open.spotify.com/embed/track/'+id,{headers:{'user-agent':UA},signal:AbortSignal.timeout(15000)});const h=await r.text();
   const title=stripTags((h.match(/<title[^>]*>([^<]+)<\/title>/)||[])[1]||'');return json(res,200,{id,title:title.replace(/\s*\|\s*Spotify$/,''),embed:'https://open.spotify.com/embed/track/'+id})}
  // ---- Search ----
  if(p==='/api/search/web'){const r=await fetch('https://www.bing.com/search?q='+enc(q),{headers:{'user-agent':UA},signal:AbortSignal.timeout(15000)});const h=await r.text();
   const out=[];const re=/<li class="b_algo"[\s\S]*?<h2[^>]*><a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<p[^>]*>([\s\S]*?)<\/p>)?/g;let mm;
   while((mm=re.exec(h))&&out.length<10)out.push({title:stripTags(mm[2]),url:mm[1],snippet:stripTags(mm[3]||'')});
   return json(res,200,{query:q,count:out.length,results:out})}
  if(p==='/api/search/images'){const r=await fetch('https://www.bing.com/images/search?q='+enc(q),{headers:{'user-agent':UA},signal:AbortSignal.timeout(15000)});const h=await r.text();
   const urls=[...h.matchAll(/murl&quot;:&quot;(https?:[^&]+?)&quot;/g)].map(x=>x[1].replace(/\\\//g,'/'));
   return json(res,200,{query:q,count:Math.min(urls.length,20),results:[...new Set(urls)].slice(0,20).map(url=>({url}))})}
  if(p==='/api/search/wiki'){const d=await getJson('https://en.wikipedia.org/api/rest_v1/page/summary/'+enc(q.replace(/ /g,'_')));return json(res,200,{title:d.title,extract:d.extract,thumbnail:d.thumbnail?.source,url:d.content_urls?.desktop?.page})}
  if(p==='/api/search/instant'){const d=await getJson(`https://api.duckduckgo.com/?q=${enc(q)}&format=json&no_html=1`);return json(res,200,{query:q,heading:d.Heading,abstract:d.AbstractText,source:d.AbstractSource,url:d.AbstractURL,related:(d.RelatedTopics||[]).slice(0,8).map(x=>x.Text).filter(Boolean)})}
  // ---- Tools ----
  if(p==='/api/tools/qr'){const data=u.searchParams.get('data')||q||'BERA TECH';return proxyBinary(res,`https://api.qrserver.com/v1/create-qr-code/?size=${enc(u.searchParams.get('size')||'300x300')}&data=${enc(data)}`,'image/png')}
  if(p==='/api/tools/shorten'){const url=u.searchParams.get('url')||'';try{assertPublicUrl(url)}catch(e){return json(res,400,{error:'valid public url required'})}const d=await getJson('https://is.gd/create.php?format=json&url='+enc(url));return json(res,200,{url,short:d.shorturl})}
  if(p==='/api/tools/weather'){const city=u.searchParams.get('city')||q||'Nairobi';const g=await getJson('https://geocoding-api.open-meteo.com/v1/search?name='+enc(city)+'&count=1');const loc=g.results?.[0];if(!loc)throw new Error('city not found');
   const w=await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto`);
   return json(res,200,{city:loc.name,country:loc.country,current:w.current,units:w.current_units})}
  if(p==='/api/tools/translate'){const text=u.searchParams.get('text')||q,from=u.searchParams.get('from')||'auto',to=u.searchParams.get('to')||'sw';
   const d=await getJson(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${enc(from)}&tl=${enc(to)}&dt=t&q=${enc(text)}`);
   return json(res,200,{text,from:d[2]||from,to,translated:(d[0]||[]).map(x=>x[0]).join('')})}
  if(p==='/api/tools/currency'){const base=(u.searchParams.get('base')||'USD').toUpperCase();const d=await getJson('https://open.er-api.com/v6/latest/'+enc(base));return json(res,200,{base,rates:d.rates,updated:d.time_last_update_utc})}
  if(p==='/api/tools/dictionary'){const word=u.searchParams.get('word')||q;const d=await getJson('https://api.dictionaryapi.dev/api/v2/entries/en/'+enc(word));const x=d[0];return json(res,200,{word:x.word,phonetic:x.phonetic,meanings:x.meanings})}
  if(p==='/api/tools/country'){const name=(u.searchParams.get('name')||q||'kenya').toLowerCase();const d=await cached('countries',86400000,()=>getJson('https://api.worldbank.org/v2/country?format=json&per_page=300'));const x=(d[1]||[]).find(c=>c.name.toLowerCase()===name||c.id.toLowerCase()===name||c.iso2Code.toLowerCase()===name);if(!x)throw new Error('country not found');return json(res,200,{name:x.name,code:x.id,iso2:x.iso2Code,capital:x.capitalCity,region:x.region?.value,income:x.incomeLevel?.value,longitude:x.longitude,latitude:x.latitude})}
  const gh=p.match(/^\/api\/tools\/github\/([^/]+)$/);
  if(gh){const d=await getJson('https://api.github.com/users/'+enc(gh[1]));return json(res,200,{login:d.login,name:d.name,avatar:d.avatar_url,bio:d.bio,followers:d.followers,following:d.following,repos:d.public_repos,url:d.html_url})}
  const npm=p.match(/^\/api\/tools\/npm\/(.+)$/);
  if(npm){const d=await getJson('https://registry.npmjs.org/'+enc(decodeURIComponent(npm[1]))+'/latest');return json(res,200,{name:d.name,version:d.version,description:d.description,license:d.license})}
  if(p==='/api/tools/ip'){const d=await getJson('https://api.ipify.org?format=json');return json(res,200,{ip:d.ip})}
  if(p==='/api/tools/time'){return json(res,200,{nairobi:new Date().toLocaleString('en-GB',{timeZone:'Africa/Nairobi'}),utc:new Date().toISOString(),unix:Date.now()})}
  if(p==='/api/tools/uuid')return json(res,200,{uuid:crypto.randomUUID()});
  if(p==='/api/tools/password'){const len=Math.min(64,Math.max(8,+(u.searchParams.get('length')||16)));const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';let pw='';for(let i=0;i<len;i++)pw+=chars[crypto.randomInt(chars.length)];return json(res,200,{password:pw,length:len})}
  if(p==='/api/tools/base64'){const text=u.searchParams.get('text')||q,mode=u.searchParams.get('mode')||'encode';return json(res,200,{mode,result:mode==='decode'?Buffer.from(text,'base64').toString():Buffer.from(text).toString('base64')})}
  if(p==='/api/tools/hash'){const text=u.searchParams.get('text')||q;return json(res,200,{text,sha256:crypto.createHash('sha256').update(text).digest('hex'),md5:crypto.createHash('md5').update(text).digest('hex')})}
  if(p==='/api/news/top'){const ids=await getJson('https://hacker-news.firebaseio.com/v0/topstories.json');const items=await Promise.all(ids.slice(0,10).map(id=>getJson('https://hacker-news.firebaseio.com/v0/item/'+id+'.json').catch(()=>null)));return json(res,200,{results:items.filter(Boolean).map(x=>({title:x.title,url:x.url,score:x.score,by:x.by}))})}
  // ---- Fun / faith ----
  if(p==='/api/fun/quote'){const d=await getJson('https://zenquotes.io/api/random');return json(res,200,{quote:d[0]?.q,author:d[0]?.a})}
  if(p==='/api/fun/advice'){const d=await getJson('https://api.adviceslip.com/advice');return json(res,200,{advice:d.slip?.advice})}
  if(p==='/api/fun/fact'){const d=await getJson('https://uselessfacts.jsph.pl/api/v2/facts/random');return json(res,200,{fact:d.text})}
  if(p==='/api/fun/joke'){const d=await getJson('https://v2.jokeapi.dev/joke/Any?blacklistFlags=nsfw,religious,political,racist,sexist,explicit');return json(res,200,d.type==='single'?{joke:d.joke}:{setup:d.setup,delivery:d.delivery})}
  if(p==='/api/fun/meme'){const d=await getJson('https://meme-api.com/gimme');return json(res,200,{title:d.title,url:d.url,subreddit:d.subreddit,post:d.postLink})}
  if(p==='/api/fun/cat'){const d=await getJson('https://api.thecatapi.com/v1/images/search');return json(res,200,{url:d[0]?.url})}
  if(p==='/api/fun/dog'){const d=await getJson('https://dog.ceo/api/breeds/image/random');return json(res,200,{url:d.message})}
  if(p==='/api/faith/bible'){const ref=u.searchParams.get('ref')||q||'john 3:16';const d=await getJson('https://bible-api.com/'+enc(ref));return json(res,200,{reference:d.reference,text:d.text?.trim(),translation:d.translation_name})}
  const qur=p.match(/^\/api\/faith\/quran\/(\d{1,3})$/);
  if(qur){const d=await getJson(`https://api.alquran.cloud/v1/surah/${qur[1]}/en.asad`);return json(res,200,{number:d.data.number,name:d.data.englishName,translation:d.data.englishNameTranslation,ayahs:d.data.ayahs.map(a=>({number:a.numberInSurah,text:a.text}))})}

  // ---- Bera Sports API: football first, other sports via generic routes ----
  // Data: ESPN site API primary, LiveScore backup, GoalNivo match centre.
  // Streams: Cinemax match feed (host config) + iptv-org sports channels.
  // Upstream names stay out of user-visible copy; source field says bera-sports.
  const COUNTRIES=[
   {code:'ENG',name:'England',flag:'🏴󠁧󠁢󠁥󠁮󠁧󠁿',leagues:{'eng.1':'Premier League','eng.2':'Championship','eng.3':'League One','eng.4':'League Two','eng.fa':'FA Cup','eng.league_cup':'EFL Cup','eng.w.1':"Women's Super League"}},
   {code:'ESP',name:'Spain',flag:'🇪🇸',leagues:{'esp.1':'LaLiga','esp.2':'LaLiga 2','esp.copa_del_rey':'Copa del Rey','esp.w.1':'Liga F'}},
   {code:'ITA',name:'Italy',flag:'🇮🇹',leagues:{'ita.1':'Serie A','ita.2':'Serie B','ita.coppa_italia':'Coppa Italia'}},
   {code:'GER',name:'Germany',flag:'🇩🇪',leagues:{'ger.1':'Bundesliga','ger.2':'2. Bundesliga','ger.dfb_pokal':'DFB Pokal'}},
   {code:'FRA',name:'France',flag:'🇫🇷',leagues:{'fra.1':'Ligue 1','fra.2':'Ligue 2','fra.coupe_de_france':'Coupe de France'}},
   {code:'POR',name:'Portugal',flag:'🇵🇹',leagues:{'por.1':'Primeira Liga'}},
   {code:'TUR',name:'Turkey',flag:'🇹🇷',leagues:{'tur.1':'Super Lig','tur.2':'1. Lig'}},
   {code:'KSA',name:'Saudi Arabia',flag:'🇸🇦',leagues:{'ksa.1':'Saudi Pro League'}},
   {code:'NED',name:'Netherlands',flag:'🇳🇱',leagues:{'ned.1':'Eredivisie','ned.2':'Eerste Divisie'}},
   {code:'SCO',name:'Scotland',flag:'🏴󠁧󠁢󠁳󠁣󠁴󠁿',leagues:{'sco.1':'Scottish Premiership'}},
   {code:'BEL',name:'Belgium',flag:'🇧🇪',leagues:{'bel.1':'Belgian Pro League'}},
   {code:'AUT',name:'Austria',flag:'🇦🇹',leagues:{'aut.1':'Austrian Bundesliga'}},
   {code:'SUI',name:'Switzerland',flag:'🇨🇭',leagues:{'sui.1':'Swiss Super League'}},
   {code:'DEN',name:'Denmark',flag:'🇩🇰',leagues:{'den.1':'Danish Superliga'}},
   {code:'NOR',name:'Norway',flag:'🇳🇴',leagues:{'nor.1':'Eliteserien'}},
   {code:'SWE',name:'Sweden',flag:'🇸🇪',leagues:{'swe.1':'Allsvenskan'}},
   {code:'FIN',name:'Finland',flag:'🇫🇮',leagues:{'fin.1':'Veikkausliiga'}},
   {code:'CZE',name:'Czechia',flag:'🇨🇿',leagues:{'cze.1':'Czech First League'}},
   {code:'GRE',name:'Greece',flag:'🇬🇷',leagues:{'gre.1':'Greek Super League'}},
   {code:'RUS',name:'Russia',flag:'🇷🇺',leagues:{'rus.1':'Russian Premier League'}},
   {code:'ROU',name:'Romania',flag:'🇷🇴',leagues:{'rou.1':'Liga 1'}},
   {code:'ISR',name:'Israel',flag:'🇮🇱',leagues:{'isr.1':'Israeli Premier League'}},
   {code:'IRL',name:'Ireland',flag:'🇮🇪',leagues:{'irl.1':'Irish Premier Division'}},
   {code:'WAL',name:'Wales',flag:'🏴󠁧󠁢󠁷󠁬󠁳󠁿',leagues:{'wal.1':'Welsh Premier League'}},
   {code:'NIR',name:'Northern Ireland',flag:'🇬🇧',leagues:{'nir.1':'Northern Irish Premiership'}},
   {code:'KEN',name:'Kenya',flag:'🇰🇪',leagues:{'ken.1':'Kenya Premier League'}},
   {code:'RSA',name:'South Africa',flag:'🇿🇦',leagues:{'rsa.1':'South African Premiership'}},
   {code:'NGA',name:'Nigeria',flag:'🇳🇬',leagues:{'nga.1':'Nigeria Premier League'}},
   {code:'GHA',name:'Ghana',flag:'🇬🇭',leagues:{'gha.1':'Ghana Premier League'}},
   {code:'ZAM',name:'Zambia',flag:'🇿🇲',leagues:{'zam.1':'Zambian Super League'}},
   {code:'ZIM',name:'Zimbabwe',flag:'🇿🇼',leagues:{'zim.1':'Zimbabwe Premier Soccer League'}},
   {code:'UGA',name:'Uganda',flag:'🇺🇬',leagues:{'uga.1':'Ugandan Premier League'}},
   {code:'USA',name:'USA',flag:'🇺🇸',leagues:{'usa.1':'MLS'}},
   {code:'MEX',name:'Mexico',flag:'🇲🇽',leagues:{'mex.1':'Liga MX'}},
   {code:'BRA',name:'Brazil',flag:'🇧🇷',leagues:{'bra.1':'Brasileirao'}},
   {code:'ARG',name:'Argentina',flag:'🇦🇷',leagues:{'arg.1':'Primera Division'}},
   {code:'CHI',name:'Chile',flag:'🇨🇱',leagues:{'chi.1':'Chilean Primera Division'}},
   {code:'COL',name:'Colombia',flag:'🇨🇴',leagues:{'col.1':'Colombian Primera A'}},
   {code:'PER',name:'Peru',flag:'🇵🇪',leagues:{'per.1':'Peruvian Liga 1'}},
   {code:'URU',name:'Uruguay',flag:'🇺🇾',leagues:{'uru.1':'Uruguayan Primera Division'}},
   {code:'PAR',name:'Paraguay',flag:'🇵🇾',leagues:{'par.1':'Paraguayan Primera Division'}},
   {code:'ECU',name:'Ecuador',flag:'🇪🇨',leagues:{'ecu.1':'LigaPro Ecuador'}},
   {code:'BOL',name:'Bolivia',flag:'🇧🇴',leagues:{'bol.1':'Bolivian Liga Profesional'}},
   {code:'VEN',name:'Venezuela',flag:'🇻🇪',leagues:{'ven.1':'Venezuelan Primera Division'}},
   {code:'CRC',name:'Costa Rica',flag:'🇨🇷',leagues:{'crc.1':'Costa Rican Primera Division'}},
   {code:'HON',name:'Honduras',flag:'🇭🇳',leagues:{'hon.1':'Honduran Liga Nacional'}},
   {code:'GUA',name:'Guatemala',flag:'🇬🇹',leagues:{'gua.1':'Guatemalan Liga Nacional'}},
   {code:'JAM',name:'Jamaica',flag:'🇯🇲',leagues:{'jam.1':'Jamaican Premier League'}},
   {code:'JPN',name:'Japan',flag:'🇯🇵',leagues:{'jpn.1':'J.League'}},
   {code:'CHN',name:'China',flag:'🇨🇳',leagues:{'chn.1':'Chinese Super League'}},
   {code:'AUS',name:'Australia',flag:'🇦🇺',leagues:{'aus.1':'A-League Men'}},
   {code:'IND',name:'India',flag:'🇮🇳',leagues:{'ind.1':'Indian Super League'}},
   {code:'THA',name:'Thailand',flag:'🇹🇭',leagues:{'tha.1':'Thai League 1'}},
   {code:'IDN',name:'Indonesia',flag:'🇮🇩',leagues:{'idn.1':'Indonesian Super League'}},
   {code:'MYS',name:'Malaysia',flag:'🇲🇾',leagues:{'mys.1':'Malaysian Super League'}},
   {code:'INT',name:'International',flag:'🌍',leagues:{'uefa.champions':'UEFA Champions League','uefa.europa':'UEFA Europa League','uefa.europa.conf':'UEFA Conference League','uefa.nations':'UEFA Nations League','uefa.euro':'UEFA Euro','uefa.wchampions':"UEFA Women's Champions League",'fifa.world':'FIFA World Cup','fifa.wwc':"FIFA Women's World Cup",'fifa.friendly':'International Friendly','fifa.worldq.uefa':'World Cup Qualifying UEFA','fifa.worldq.caf':'World Cup Qualifying CAF','fifa.worldq.afc':'World Cup Qualifying AFC','fifa.worldq.concacaf':'World Cup Qualifying Concacaf','fifa.worldq.conmebol':'World Cup Qualifying CONMEBOL','caf.champions':'CAF Champions League','caf.confed':'CAF Confederation Cup','caf.nations':'Africa Cup of Nations','afc.champions':'AFC Champions League Elite','concacaf.gold':'Concacaf Gold Cup','conmebol.libertadores':'Copa Libertadores','conmebol.sudamericana':'Copa Sudamericana'}}
  ];
  // Extra validated leagues (lower divisions, cups, women, youth) — every
  // slug below was live-tested against the scoreboard source before adding.
  const EXTRA_LEAGUES={
   ENG:{'eng.5':'National League','eng.trophy':'EFL Trophy','eng.w.fa':"Women's FA Cup",'eng.w.league_cup':'WSL Players Cup'},
   SCO:{'sco.2':'Scottish Championship','sco.3':'Scottish League One','sco.4':'Scottish League Two'},
   ESP:{'esp.super_cup':'Supercopa de España'},
   ITA:{'ita.3':'Serie C1-A','ita.4':'Serie C1-B','ita.super_cup':'Supercoppa Italiana'},
   GER:{'ger.super_cup':'DFL-Supercup'},
   FRA:{'fra.w.1':'Première Ligue (Women)','fra.super_cup':'Trophée des Champions'},
   NED:{'ned.3':'Tweede Divisie','ned.cup':'KNVB Beker','ned.w.1':'Vrouwen Eredivisie'},
   AUT:{'aut.2':'Austrian Division I'},SUI:{'sui.2':'Swiss Challenge League'},
   DEN:{'den.2':'Danish 1. Division','den.3':'Danish 2. Division'},
   NOR:{'nor.2':'Norwegian 1. Division','nor.3':'Norwegian 2. Division'},
   SWE:{'swe.2':'Superettan'},FIN:{'fin.2':'Finnish 1. Division'},
   RSA:{'rsa.2':'South African First Division'},
   USA:{'usa.nwsl':'NWSL','usa.usl.1':'USL Championship','usa.w.1':"Women's United Soccer Association"},
   MEX:{'mex.2':'Liga de Expansión MX','mex.w.1':'Liga MX Femenil'},
   BRA:{'bra.2':'Brasileirão Série B','bra.3':'Brasileirão Série C','bra.4':'Brasileirão Série D'},
   ARG:{'arg.2':'Nacional B','arg.3':'Primera B'},
   CHI:{'chi.2':'Chilean Segunda División'},COL:{'col.2':'Colombian Primera B'},
   PER:{'per.2':'Peruvian Segunda División'},URU:{'uru.2':'Uruguayan Segunda División'},
   PAR:{'par.2':'Paraguayan Segunda División'},ECU:{'ecu.2':'Ecuador Serie B'},
   VEN:{'ven.2':'Venezuelan Segunda División'},
   AUS:{'aus.w.1':'A-League Women'},IND:{'ind.2':'Indian Football League'},
   INT:{'uefa.champions_qual':'UEFA Champions League Qualifying','uefa.europa_qual':'UEFA Europa League Qualifying',
    'uefa.wchampions_qual':"UEFA Women's Champions League Qualifying",'uefa.super_cup':'UEFA Super Cup',
    'fifa.worldq.ofc':'World Cup Qualifying OFC','concacaf.champions':'Concacaf Champions Cup',
    'concacaf.league':'Concacaf League','concacaf.w.gold':'Concacaf W Gold Cup','conmebol.recopa':'CONMEBOL Recopa',
    'caf.w.nations':"Women's Africa Cup of Nations",'afc.cup':'AFC Champions League Two',
    'afc.asian.cup':'AFC Asian Cup','afc.w.asian.cup':"AFC Women's Asian Cup",
    'club.friendly':'Club Friendly','fifa.friendly.w':"Women's International Friendly"},
  };
  for(const c of COUNTRIES)if(EXTRA_LEAGUES[c.code])Object.assign(c.leagues,EXTRA_LEAGUES[c.code]);
  COUNTRIES.push(
   {code:'CYP',name:'Cyprus',flag:'🇨🇾',leagues:{'cyp.1':'Cypriot First Division'}},
   {code:'MLT',name:'Malta',flag:'🇲🇹',leagues:{'mlt.1':'Maltese Premier League'}},
   {code:'SGP',name:'Singapore',flag:'🇸🇬',leagues:{'sgp.1':'Singapore Premier League'}},
   {code:'SLV',name:'El Salvador',flag:'🇸🇻',leagues:{'slv.1':'Salvadoran Primera Division'}},
  );
  const LEAGUES=Object.assign({},...COUNTRIES.map(c=>c.leagues));
  const LEAGUE_COUNTRY={};for(const c of COUNTRIES)for(const slug of Object.keys(c.leagues))LEAGUE_COUNTRY[slug]={code:c.code,name:c.name,flag:c.flag};
  function findCountry(v){const s=String(v||'').trim().toLowerCase();return COUNTRIES.find(c=>c.code.toLowerCase()===s||c.name.toLowerCase()===s)||null}
  function leagueInfo(slug){return{slug,name:LEAGUES[slug],country:LEAGUE_COUNTRY[slug]||null,fixtures:`/api/sports/fixtures?league=${slug}`,results:`/api/sports/results?league=${slug}`,standings:`/api/sports/standings?league=${slug}`,teams:`/api/sports/teams?league=${slug}`,news:`/api/sports/news?league=${slug}`,highlights:`/api/sports/highlights?league=${slug}`,replays:`/api/sports/replays?league=${slug}`,scorers:`/api/sports/scorers?league=${slug}`}}
  const LEAGUE_ALIAS={epl:'eng.1',premierleague:'eng.1',laliga:'esp.1',seriea:'ita.1',bundesliga:'ger.1',ligue1:'fra.1',ucl:'uefa.champions',championsleague:'uefa.champions',uel:'uefa.europa',europaleague:'uefa.europa',worldcup:'fifa.world',kpl:'ken.1',kenya:'ken.1',mls:'usa.1',eredivisie:'ned.1',saudi:'ksa.1',saudiproleague:'ksa.1',portugal:'por.1',turkey:'tur.1',spain:'esp.1'};
  const SPORTS_GENERIC={basketball:['nba','wnba','mens-college-basketball'],football:['nfl','college-football'],baseball:['mlb'],hockey:['nhl'],tennis:['atp','wta'],mma:['ufc'],rugby:['rugby-union'],cricket:['cricket']};
  function leagueSlug(v){const s=String(v||'eng.1').trim().toLowerCase();return LEAGUE_ALIAS[s.replace(/[^a-z0-9]/g,'')]||s}
  function espnTeam(c){const t=c?.team||c||{};return{id:t.id||c?.id||null,name:t.displayName||t.name||null,shortName:t.shortDisplayName||null,abbreviation:t.abbreviation||null,logo:t.logo||t.logos?.[0]?.href||null,score:c?.score!=null?Number(c.score):null,homeAway:c?.homeAway||null,winner:!!c?.winner,form:c?.form||null,record:c?.records?.[0]?.summary||null}}
  function espnEvent(e,leagueName){
   const comp=e.competitions?.[0]||{},st=comp.status?.type||e.status?.type||{};
   const cs=comp.competitors||[];
   const home=cs.find(c=>c.homeAway==='home')||cs[0],away=cs.find(c=>c.homeAway==='away')||cs[1];
   return{id:e.id,name:e.name||null,shortName:e.shortName||null,date:e.date||comp.date||null,
    league:comp.altGameNote||leagueName||e.league?.name||null,leagueSlug:e.league?.slug||null,
    status:{state:st.state||null,name:st.name||null,detail:st.detail||null,shortDetail:st.shortDetail||null,completed:!!st.completed,clock:comp.status?.displayClock||null},
    live:st.state==='in',finished:st.state==='post',
    venue:comp.venue?{name:comp.venue.fullName||null,city:comp.venue.address?.city||null,country:comp.venue.address?.country||null}:null,
    broadcasts:(comp.broadcasts||[]).flatMap(b=>b.names||[]),
    home:home?espnTeam(home):null,away:away?espnTeam(away):null,
    detail:`/api/sports/match/${e.id}`,streams:`/api/sports/match/${e.id}/streams`};
  }
  async function espn(path,ttl){return cached('espn:'+path,ttl,()=>getJson('https://site.api.espn.com/apis/site/v2/sports/'+path,{timeout:15000}))}
  async function espnScoreboard(sport,league,date){
   const q=date?'?dates='+String(date).replace(/-/g,''):'';
   const d=await espn(`${sport}/${league}/scoreboard${q}`,date?300000:30000);
   return(d.events||[]).map(e=>espnEvent(e,LEAGUES[league]));
  }
  // Full-day world list (Betika-style: Cyprus, Israel, Jamaica, Norway
  // amateur/U21/women, Kenya, Oman...). ESPN only carries ~150 leagues;
  // this feed carries every league playing that day, grouped by country.
  const LS_COUNTRY_ALIAS={turkiye:'Turkey','korea republic':'South Korea','usa':'USA','england':'England'};
  const LS_FLAGS={cameroon:'🇨🇲',oman:'🇴🇲',vietnam:'🇻🇳',azerbaijan:'🇦🇿',cyprus:'🇨🇾',malta:'🇲🇹',singapore:'🇸🇬','el salvador':'🇸🇻',poland:'🇵🇱',ukraine:'🇺🇦',hungary:'🇭🇺',bulgaria:'🇧🇬',serbia:'🇷🇸',croatia:'🇭🇷',slovakia:'🇸🇰',slovenia:'🇸🇮',estonia:'🇪🇪',latvia:'🇱🇻',lithuania:'🇱🇹',belarus:'🇧🇾',georgia:'🇬🇪',armenia:'🇦🇲',kazakhstan:'🇰🇿',uzbekistan:'🇺🇿',qatar:'🇶🇦','united arab emirates':'🇦🇪',iran:'🇮🇷',iraq:'🇮🇶',jordan:'🇯🇴',lebanon:'🇱🇧',kuwait:'🇰🇼',bahrain:'🇧🇭',egypt:'🇪🇬',morocco:'🇲🇦',tunisia:'🇹🇳',algeria:'🇩🇿',libya:'🇱🇾',sudan:'🇸🇩',ethiopia:'🇪🇹',tanzania:'🇹🇿',mozambique:'🇲🇿',angola:'🇦🇴',mali:'🇲🇱',senegal:'🇸🇳','ivory coast':'🇨🇮',canada:'🇨🇦',panama:'🇵🇦',nicaragua:'🇳🇮','south korea':'🇰🇷','new zealand':'🇳🇿',philippines:'🇵🇭','hong kong':'🇭🇰',iceland:'🇮🇸',albania:'🇦🇱','north macedonia':'🇲🇰',montenegro:'🇲🇪','bosnia and herzegovina':'🇧🇦',moldova:'🇲🇩',luxembourg:'🇱🇺',andorra:'🇦🇩',gibraltar:'🇬🇮',fiji:'🇫🇯'};
  // LiveScore Eps is like "12'" / "45+2'" / HT; Esd is Europe/Paris wall time.
  const lsLive=st=>/^\d+(\+\d+)?'?$/.test(st)||['HT','ET','Pen'].includes(st);
  function lsDate(esd){const m=String(esd||'').match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);if(!m)return null;
   const guess=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+m[6]);
   const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Paris',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(new Date(guess));
   const v={};for(const x of parts)v[x.type]=+x.value;
   const offset=Date.UTC(v.year,v.month-1,v.day,v.hour,v.minute,v.second)-guess;
   return new Date(guess-offset).toISOString()}
  async function livescoreStages(date){
   const ymd=String(date||new Date().toISOString().slice(0,10)).replace(/-/g,'');
   return cached('ls-stages:'+ymd,60000,async()=>{
    let d;
    try{d=await getJson(`https://prod-public-api.livescore.com/v1/api/app/date/soccer/${ymd}/1?MD=1`,{timeout:15000,headers:{referer:'https://www.livescore.com/'}})}
    catch(e){d=await getJson(`https://prod-cdn-public-api.livescore.com/v1/api/app/date/soccer/${ymd}/3`,{timeout:15000})}
    return(d.Stages||[]).map(s=>{
     const cname=LS_COUNTRY_ALIAS[String(s.Cnm||'').toLowerCase()]||s.Cnm||'International';
     return{countryName:cname,leagueName:s.Snm||'League',slug:'ls-'+s.Sid,
      matches:(s.Events||[]).map(m=>{
       const st=String(m.Eps||'');
       const live=lsLive(st);
       const hn=m.T1?.[0]?.Nm||'',an=m.T2?.[0]?.Nm||'';
       return{id:'ls-'+m.Eid,name:`${hn} vs ${an}`,
        date:lsDate(m.Esd),
        league:s.Snm||null,leagueSlug:'ls-'+s.Sid,
        status:{state:st==='FT'||st==='AET'||st==='AP'?'post':live?'in':'pre',detail:st,shortDetail:st,completed:st==='FT',clock:live?(st.endsWith("'")?st:st+"'"):null},
        live,finished:st==='FT'||st==='AET'||st==='AP',minute:live?(st.endsWith("'")?st:st+"'"):null,
        home:{id:m.T1?.[0]?.ID||null,name:hn,score:m.Tr1!=null&&m.Tr1!==''?Number(m.Tr1):null,logo:m.T1?.[0]?.Img?'https://storage.livescore.com/images/team/medium/'+m.T1[0].Img:null},
        away:{id:m.T2?.[0]?.ID||null,name:an,score:m.Tr2!=null&&m.Tr2!==''?Number(m.Tr2):null,logo:m.T2?.[0]?.Img?'https://storage.livescore.com/images/team/medium/'+m.T2[0].Img:null},
        detail:`/api/sports/match/ls-${m.Eid}`,streams:`/api/sports/match/ls-${m.Eid}/streams?home=${encodeURIComponent(hn)}&away=${encodeURIComponent(an)}`};
      })};
    }).filter(g=>g.matches.length);
   });
  }
  async function livescoreFixtures(date){
   const stages=await livescoreStages(date);
   return stages.flatMap(g=>g.matches.map(m=>({...m,country:g.countryName})));
  }
  const normTeam=v=>String(v||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\b(fc|cf|sc|afc|fk|sk|if|bk|club|de|the)\b/g,'').replace(/[^a-z0-9]/g,'');
  const matchKey=m=>normTeam(m.home?.name)+'|'+normTeam(m.away?.name);
  const teamTokens=v=>new Set(String(v||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/[^a-z0-9]+/).filter(t=>t&&!['fc','cf','sc','afc','cd','rc','sd','ud','club','de','the','w','u21','u20','u19','u18','ii','b','reserves','women'].includes(t)));
  function teamSimilar(a,b){
   const A=teamTokens(a),B=teamTokens(b);if(!A.size||!B.size)return false;
   const shared=[...A].filter(t=>B.has(t)&&t.length>=3);
   if(!shared.length)return false;
   const sub=[...A].every(t=>B.has(t))||[...B].every(t=>A.has(t));
   return sub||shared.length/Math.max(A.size,B.size)>=0.5||shared.some(t=>t.length>=5);
  }
  function sameMatch(a,b){
   if(matchKey(a)===matchKey(b))return true;
   const da=Date.parse(a.date||''),db=Date.parse(b.date||'');
   if(!isNaN(da)&&!isNaN(db)&&Math.abs(da-db)>3*3600000)return false;
   return teamSimilar(a.home?.name,b.home?.name)&&teamSimilar(a.away?.name,b.away?.name);
  }
  function mergeMatches(primary,extra){
   const out=[...primary];
   for(const m of extra){if(!out.some(x=>sameMatch(x,m)))out.push(m)}
   return out.sort((a,b)=>(b.live-a.live)||String(a.date).localeCompare(String(b.date)));
  }
  async function footballBoard(date,league){
   if(league){try{return{source:'bera-sports',matches:await espnScoreboard('soccer',league,date)}}
    catch(e){return{source:'bera-sports-backup',matches:await livescoreFixtures(date)}}}
   // All leagues today: ESPN top leagues + full world list merged/deduped.
   const [espnM,lsM]=await Promise.all([
    espnScoreboard('soccer','all',date).catch(()=>[]),
    livescoreFixtures(date).catch(()=>[])]);
   if(!espnM.length&&!lsM.length)throw new Error('no matches source');
   return{source:'bera-sports',matches:mergeMatches(espnM,lsM)};
  }
  // GoalNivo match centre (Cinemax-proven upstream)
  async function goalnivo(path,ttl){return cached('gn:'+path,ttl||30000,async()=>{
   const d=await getJson('https://h5-sport-api.aoneroom.com/wefeed-h5api-bff/'+path,{headers:{referer:'https://goalnivo.com/',origin:'https://goalnivo.com'},timeout:15000});
   if(d.code!==undefined&&d.code!==0)throw new Error('match centre HTTP '+d.code);return d.data??d})}
  function gnTeam(t){return t?{id:t.id,name:t.name,abbreviation:t.abbreviation||null,logo:t.avatar||null,score:t.score!==''&&t.score!=null?Number(t.score):null}:null}
  function gnMatch(m,league){return{id:m.id,league:league||m.league||null,date:m.startTime?new Date(+m.startTime).toISOString():null,
   status:m.status||null,live:m.statusLive==='Live'||/playing|live/i.test(m.status||''),clock:m.timeDesc||null,
   home:gnTeam(m.team1),away:gnTeam(m.team2),
   detail:`/api/sports/centre/match/${m.id}`,events:`/api/sports/centre/match/${m.id}/events`,
   lineups:`/api/sports/centre/match/${m.id}/lineups`,stats:`/api/sports/centre/match/${m.id}/stats`,h2h:`/api/sports/centre/match/${m.id}/h2h`}}
  // Sports TV channels (iptv-org sports playlist, parsed + cached)
  async function sportsChannels(){
   return cached('iptv-sports',21600000,async()=>{
    const r=await fetch('https://iptv-org.github.io/iptv/categories/sports.m3u',{headers:{'user-agent':UA},signal:AbortSignal.timeout(20000)});
    if(!r.ok)throw new Error('channels HTTP '+r.status);
    const txt=await r.text(),out=[];let cur=null;
    for(const line of txt.split(/\r?\n/)){
     if(line.startsWith('#EXTINF')){const name=line.split(',').slice(1).join(',').trim();
      const logo=(line.match(/tvg-logo="([^"]*)"/)||[])[1]||null;
      const group=(line.match(/group-title="([^"]*)"/)||[])[1]||'Sports';
      const tvg=(line.match(/tvg-id="([^"]*)"/)||[])[1]||'';
      const country=(tvg.match(/\.([a-z]{2})(?:@|$)/i)||[])[1]?.toUpperCase()||null;
      cur={name,logo,group,country}}
     else if(cur&&/^https?:\/\//.test(line.trim())){const url=line.trim();
      out.push({id:bcrypto.createHash('sha256').update(url).digest('hex').slice(0,12),...cur,stream:url,format:url.includes('.mpd')?'dash':'hls'});cur=null}
    }
    return out;
   });
  }
  async function probeStream(url,headers){
   try{assertPublicUrl(url)}catch(e){return false}
   const hdrs={'user-agent':UA,accept:'*/*',...(headers||{})};
   try{const r=await fetch(url,{headers:hdrs,signal:AbortSignal.timeout(5000),redirect:'follow'});
    if(!r.ok)return false;const t=(await r.text()).slice(0,8000);
    if(t.includes('<MPD'))return true;
    if(!t.includes('#EXTM3U')&&!(r.headers.get('content-type')||'').includes('mpegurl'))return false;
    // Master playlist: a variant must answer too (master 200 + variant 403 = dead).
    const lines=t.split(/\r?\n/);let variant='';
    for(let i=0;i<lines.length;i++){if(!lines[i].startsWith('#EXT-X-STREAM-INF'))continue;
     for(let j=i+1;j<lines.length;j++){const c=lines[j].trim();if(!c)continue;if(c.startsWith('#'))break;
      try{variant=new URL(c,r.url||url).toString()}catch(e){}break}break}
    let mediaUrl=r.url||url,mediaText=t;
    if(variant){const vr=await fetch(variant,{headers:hdrs,signal:AbortSignal.timeout(5000),redirect:'follow'});
     if(!vr.ok)return false;mediaText=(await vr.text()).slice(0,8000);mediaUrl=vr.url||variant;
     if(!mediaText.includes('#EXTM3U')&&!mediaText.includes('#EXTINF'))return false}
    // Playlist 200 is not playable proof: a real segment must answer too
    // (dead/geo-blocked channels often serve playlists with dead segments).
    const segLine=mediaText.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).pop();
    if(!segLine)return true;
    let segUrl;try{segUrl=new URL(segLine,mediaUrl).toString()}catch(e){return false}
    if(/\.m3u8($|\?)/i.test(segUrl))return true; // nested variant already checked above
    const sr=await fetch(segUrl,{headers:{...hdrs,range:'bytes=0-1023'},signal:AbortSignal.timeout(6000),redirect:'follow'});
    try{await sr.body?.cancel()}catch(e){}
    return sr.ok||sr.status===206;
   }catch(e){return false}
  }
  // Cinemax match-stream feed: host from env or Cinemax manifest, AES decode.
  function decodeSportFeed(raw){
   const t=String(raw||'').trim();if(t.startsWith('{')||t.startsWith('['))return t;
   const src='fFgGjJkKaApPbBmMoOzZeEnNcCdDrRqQtTvVuUxXhHiIwWyYlLsS',dst='aAbBcCdDeEfFgGhHiIjJkKlLmMnNoOpPqQrRsStTuUvVwWxXyYzZ';
   const restored=[...t].map(c=>{const i=src.indexOf(c);return i>=0?dst[i]:c}).join('');
   const dec=bcrypto.createDecipheriv('aes-128-cbc',Buffer.from('M8mkKlNL75K4nl15'),Buffer.from('kN7m5Kl1pN5nk4xK'));
   return Buffer.concat([dec.update(Buffer.from(restored,'base64')),dec.final()]).toString('utf8');
  }
  // Feed hosts rotate and die (GitHub-Pages backed). Auto-discovery tries
  // env override, then the Cinemax update manifest, then every known host;
  // first host that answers events.txt wins and is remembered.
  const KNOWN_STREAM_HOSTS=['https://hsueuekaiwhhe.shop/','https://sohsjodhegsiejeh.shop/','https://hshshebegge.store/'];
  async function streamHosts(){
   const out=[];
   const push=h=>{if(!h)return;const v=String(h).trim().replace(/\/?$/,'/');if(/^https:\/\//.test(v)&&!out.includes(v))out.push(v)};
   push(process.env.SPORTS_STREAM_HOST);
   if(global.__sportsStreamHost)push(global.__sportsStreamHost);
   try{const m=await cached('cinemax-manifest',3600000,()=>getJson('https://raw.githubusercontent.com/bera-tech-ai/cinemax-trial/main/cinemax-update.json',{timeout:10000}));
    push(m.sportsStreamHost)}catch(e){}
   KNOWN_STREAM_HOSTS.forEach(push);
   return out;
  }
  async function streamHost(){return (await streamHosts())[0]}
  async function feedJson(path,host){
   const r=await fetch(host+path.replace(/^\//,''),{headers:{'user-agent':'Movie Room Android',accept:'application/json, text/plain, */*'},signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw new Error('stream feed HTTP '+r.status);
   return JSON.parse(decodeSportFeed(await r.text()));
  }
  function feedList(body){if(Array.isArray(body))return body;
   for(const k of['events','data','items','results','channels','links'])if(Array.isArray(body?.[k]))return body[k];return[]}
  function parseFeedEvent(item,index){
   let it=item||{};
   if(typeof it.event==='string'&&it.event.startsWith('{')){try{it=JSON.parse(it.event.replace(/^\{\|/,'{'))}catch(e){}}
   const dm=String(it.date||'').match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
   const tm=String(it.time||'').match(/^(\d{1,2}):(\d{2})/);
   const startMs=dm?Date.UTC(+dm[3],+dm[2]-1,+dm[1],tm?+tm[1]:23,tm?+tm[2]:59):0;
   const now=Date.now();
   return{id:String(it.id||it.eventId||index),category:it.category||'Other',name:it.eventName||it.name||'',
    home:it.teamAName||null,away:it.teamBName||null,homeLogo:it.teamAFlag||null,awayLogo:it.teamBFlag||null,
    logo:it.eventLogo||null,date:startMs?new Date(startMs).toISOString():null,
    live:startMs>0&&now>=startMs&&now<startMs+6*3600e3,ended:startMs>0&&now>=startMs+6*3600e3,
    links:it.links||null,linkNames:Array.isArray(it.link_names)?it.link_names:[],
    streams:`/api/sports/streams/${encodeURIComponent(String(it.id||it.eventId||index))}`};
  }
  async function feedEvents(){return cached('feed-events',60000,async()=>{
   let lastErr=null;
   for(const host of await streamHosts()){
    try{const events=feedList(await feedJson('events.txt',host)).map(parseFeedEvent).filter(e=>e.name||e.home);
     if(events.length){global.__sportsStreamHost=host;return events}
     lastErr=new Error('stream feed empty on '+host);
    }catch(e){lastErr=e}
   }
   throw lastErr||new Error('stream feed unavailable');
  })}
  // Match-centre live video: playPath/playSource appear on live matches.
  // This is the stream source Cinemax actually plays (aisports CDN,
  // goalnivo Referer required) and it does not depend on the feed host.
  function centreStreamChannels(m){
   const out=[];const seen=new Set();
   const add=(name,raw)=>{
    const c=parseFeedChannel({title:name,path:raw});
    if(c&&!seen.has(c.stream)){seen.add(c.stream);
     c.headers={Referer:'https://goalnivo.com/',Origin:'https://goalnivo.com'};out.push(c)}};
   if(m?.playPath)add('Live stream',m.playPath);
   for(const src of m?.playSource||[])add(src.title||src.name||'Live stream',src.path||src.link||src.url);
   for(const line of m?.liveLines||[])add(line.lineName||'Live stream',line.playUrl||line.path||line.url);
   return out;
  }
  function centreMatch(m){
   const startMs=m.startTime?(+m.startTime<1e11?+m.startTime*1000:+m.startTime):0;
   const channels=centreStreamChannels(m);
   const live=m.status==='MatchIng'||(m.statusLive==='Living'&&startMs>0&&Date.now()>=startMs&&Date.now()<startMs+3*3600e3);
   return{id:String(m.id),category:'Football',name:`${m.team1?.name||''} vs ${m.team2?.name||''}`,
    home:m.team1?.name||null,away:m.team2?.name||null,homeLogo:m.team1?.avatar||null,awayLogo:m.team2?.avatar||null,
    league:m.league||null,date:startMs?new Date(startMs).toISOString():null,
    status:m.status||null,live,ended:m.status==='MatchEnded',
    hasStream:channels.length>0,streamCount:channels.length,
    streams:`/api/sports/streams/${encodeURIComponent(String(m.id))}`,_channels:channels};
  }
  async function centreMatches(){return cached('centre-matches',20000,async()=>{
   const now=Date.now();const byId=new Map();
   const add=list=>{for(const m of list||[])if(m?.id&&!byId.has(String(m.id)))byId.set(String(m.id),centreMatch(m))};
   try{const agg=await goalnivo('sport/aggregate-v2?sportType=football',60000);add(agg.latestMatchList)}catch(e){}
   try{const d=await goalnivo(`live/match-list-v3?status=0&matchType=football&startTime=${now-12*3600e3}&endTime=${now+36*3600e3}`,60000);
    for(const g of d.list||[])add(g.matchList)}catch(e){}
   return[...byId.values()].sort((a,b)=>(b.hasStream-a.hasStream)||(b.live-a.live)||String(a.date).localeCompare(String(b.date)));
  })}
  async function centreMatchDetail(id){
   const d=await goalnivo(`sport/detail-web?matchId=${id}&notWithNews=true&withMarketOdds=false`,30000);
   return d.match?centreMatch(d.match):null;
  }
  // Real probed sports-TV channel streams as fallback when no match feed.
  const CHANNEL_PREF=/bein|super ?sport|sky sports|tnt sports|espn|fox sports|dazn|canal\+? ?sport|sport ?tv|arena sport|premier sports|eurosport|astro|star sports|sony.*sport|nbc sports|cbs sports/i;
  async function channelFallback(cap){
   return cached('channel-fallback',180000,async()=>{
    try{const list=await sportsChannels();
     const score=c=>{const n=c.name.toLowerCase();
      if(/super ?sport/.test(n))return 0;if(/bein/.test(n))return 1;if(/sky sports|tnt sports/.test(n))return 2;
      if(/espn|fox sports|dazn/.test(n))return 3;if(CHANNEL_PREF.test(c.name))return 4;return 5};
     // https only: http channels are mixed-content blocked in browsers and
     // fail in many players. Pluto/jmp2 direct links 403 outside their app.
     const pool=[...list].filter(c=>/^https:\/\//i.test(c.stream)&&!/jmp2\.uk|pluto\.tv/i.test(c.stream)&&!/geo[- ]?blocked/i.test(c.name))
      .sort((a,b)=>score(a)-score(b)).slice(0,80);
     const probed=await probedChannels(pool.map(c=>({name:c.name,stream:c.stream,format:c.format,headers:{},alive:null,channelId:c.id,country:c.country,logo:c.logo,kind:'channel'})),cap||40);
     return probed.filter(c=>c.alive===true).slice(0,10);
    }catch(e){return[]}
   });
  }

  // League/country sports channels: when match-feed sources are empty,
  // the league's own channels (KSA Sports for Saudi, On Sport Egypt...)
  // are the HLS source that carries the match. Probed alive, labelled.
  const LEAGUE_CHANNEL_TERMS=[
   [/saudi|ksa\.1|super cup/i,['ksa sports','ssc','thmanyah','saudi','al riyadiya','arriyadiyah'],'SA'],
   [/egypt/i,['on sport','on time'],'EG'],
   [/morocco|botola/i,['arryadia','al aoula'],'MA'],
   [/turk/i,['bein sports 1 turk','a spor','trt spor'],'TR'],
   [/greece|greek/i,['nova sports','cosmote'],'GR'],
   [/uae|emirates/i,['abu dhabi sports','dubai sports'],'AE'],
   [/premier league|england|championship|eng\.1/i,['sky sports','tnt sports','premier sports'],'GB'],
   [/la ?liga|spain/i,['dazn 1 spain','movistar'],'ES'],
   [/serie a|italy/i,['dazn','sky sport'],'IT'],
   [/bundesliga|germany/i,['sky sport','dazn'],'DE'],
   [/ligue 1|france/i,['bein sports 1 france','canal'],'FR'],
   [/kenya/i,['k24','inooro'],'KE']];
  async function leagueChannels(league,country){
   try{
    const list=await sportsChannels();
    const hay=(league||'')+' '+(country||'');
    const rule=LEAGUE_CHANNEL_TERMS.find(([re])=>re.test(hay));
    let pool=[];
    if(rule){const[,terms,cc]=rule;
     // Exact league-channel name matches first, country pool after:
     // country-only channels must not crowd out the league's own channel.
     const exact=list.filter(c=>terms.some(t=>c.name.toLowerCase().includes(t)));
     const byCountry=list.filter(c=>c.country===cc&&!exact.includes(c));
     pool=[...exact,...byCountry];}
    if(!pool.length&&country)pool=list.filter(c=>String(c.country||'').toLowerCase()===String(country).toLowerCase());
    pool=pool.filter(c=>/^https:\/\//i.test(c.stream)&&!/jmp2\.uk|pluto\.tv/i.test(c.stream)&&!/geo[- ]?blocked/i.test(c.name));
    const probed=await probedChannels(pool.slice(0,30).map(c=>({name:c.name,stream:c.stream,url:c.stream,format:c.format,headers:{},alive:null,kind:'league-channel',channelId:c.id,country:c.country,logo:c.logo})),30);
    return probed.filter(c=>c.alive===true).slice(0,8);
   }catch(e){return[]}
  }
  function publicEvent(e){const{_channels,...rest}=e;return rest}
  function teamMatch(e,home,away){
   const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9 ]/g,'').trim();
   const hit=(a,b)=>a&&b&&(a.includes(b)||b.includes(a)||a.split(' ').some(w=>w.length>3&&b.includes(w)));
   const eh=norm(e.home),ea=norm(e.away),h=norm(home),a=norm(away);
   return (hit(eh,h)&&hit(ea,a))||(hit(eh,a)&&hit(ea,h));
  }
  // Centre list names are often Arabic (big leagues) while detail-web
  // returns English — name matching alone intermittently misses a live
  // feed that exists. Resolve live stream candidates via detail names.
  async function findStreamEvent(home,away,date){
   const pool=[...(await centreMatches().catch(()=>[])),...(await feedEvents().catch(()=>[]))];
   const direct=pool.find(e=>teamMatch(e,home,away));
   if(direct&&(direct.hasStream||direct._channels?.length))return direct;
   let cands=pool.filter(e=>e.live&&(e.hasStream||e._channels?.length||e.links));
   if(date){const t=Date.parse(date);if(!isNaN(t)){
    const near=cands.filter(e=>e.date&&Math.abs(Date.parse(e.date)-t)<=3*3600e3);
    if(near.length)cands=near}}
   const seen=new Set();cands=cands.filter(e=>!seen.has(e.id)&&seen.add(e.id)).slice(0,10);
   const details=await Promise.all(cands.map(async e=>{
    if(!/^\d{6,}$/.test(e.id))return null;
    try{return await centreMatchDetail(e.id)}catch(err){return null}}));
   const hit=details.find(d=>d&&teamMatch(d,home,away));
   if(hit)return hit;
   return direct||null;
  }
  function parseFeedChannel(item){
   const raw=String(item?.path||item?.link||'').trim();if(!raw||raw.includes('no_link'))return null;
   let url=raw.split('|')[0].trim();
   try{const parsed=new URL(url);const nested=parsed.searchParams.get('url')||parsed.searchParams.get('playUrl')||parsed.searchParams.get('videoUrl')||parsed.searchParams.get('src');
    if(nested&&nested.includes('.m3u8'))url=nested.split('|')[0].trim()}catch(e){return null}
   if(!/\.m3u8($|\?)/.test(url)&&!/\.mpd($|\?)/.test(url))return null;
   const headers={};const hp=raw.split('|')[1]||'';
   for(const pair of hp.split('&')){const[k,v]=pair.split('=');if(k&&v)headers[k.trim()]=decodeURIComponent(v.trim())}
   if(!headers.Referer&&!headers.referer)headers.Referer='https://goalnivo.com/';
   return{name:item.title||item.name||'Live stream',stream:url,format:url.includes('.mpd')?'dash':'hls',
    drm:url.includes('.mpd')||!!item.api||(!!item.scheme&&item.scheme!=='0'),headers,alive:null};
  }
  async function feedChannels(link){
   const path=/^https?:\/\//.test(link)?link.replace(/^https?:\/\/[^/]+\//,''):link;
   let lastErr=null;
   for(const host of await streamHosts()){
    try{const channels=feedList(await feedJson(path,host)).map(parseFeedChannel).filter(Boolean);
     if(channels.length){global.__sportsStreamHost=host;return channels}
    }catch(e){lastErr=e}
   }
   throw lastErr||new Error('stream feed channels unavailable');
  }
  // Streams for one event from every source: centre playPath first, feed next.
  async function eventStreams(ev){
   let channels=ev._channels?[...ev._channels]:[];
   if(!channels.length&&ev.links){try{channels=await feedChannels(ev.links)}catch(e){}}
   if(!channels.length&&/^\d{6,}$/.test(ev.id)){
    try{const detail=await centreMatchDetail(ev.id);if(detail)channels=detail._channels||[]}catch(e){}}
   return probedChannels(channels);
  }
  async function probedChannels(channels,cap){
   const list=channels.slice(0,cap||10);
   await Promise.all(list.map(async c=>{c.alive=await probeStream(c.stream,c.headers)}));
   const rank=c=>c.drm?3:c.alive===true?0:c.alive===null?1:2;
   return[...list,...channels.slice(cap||10)].sort((a,b)=>rank(a)-rank(b));
  }


  // News / Highlights / Replays
  function newsItem(a,league){return{id:String(a.id),title:a.headline||a.title||null,description:a.description||null,
   published:a.published||a.lastModified||null,image:a.images?.[0]?.url||null,byline:a.byline||null,
   url:a.links?.web?.href||a.link||null,league:league||null,detail:`/api/sports/news/${a.id}?league=${league||'eng.1'}`}}
  async function rssNews(url,sourceName){
   return cached('rss:'+url,900000,async()=>{
    const r=await fetch(url,{headers:{'user-agent':UA},signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw new Error('rss HTTP '+r.status);const xml=await r.text();const out=[];
    for(const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)){
     const b=m[1],g=t=>{const x=b.match(new RegExp('<'+t+'[^>]*>([\\s\\S]*?)</'+t+'>'));return x?stripTags(x[1].replace(/<!\[CDATA\[|\]\]>/g,'')):null};
     const img=(b.match(/<media:thumbnail[^>]+url="([^"]+)"/)||b.match(/<enclosure[^>]+url="([^"]+)"/)||[])[1]||null;
     const title=g('title');if(!title)continue;
     out.push({id:bcrypto.createHash('sha256').update(g('link')||title).digest('hex').slice(0,16),title,
      description:g('description'),published:g('pubDate')?new Date(g('pubDate')).toISOString():null,
      image:img,source:sourceName,url:g('link')});
    }return out})}
  async function sportsNews(league,limit){
   try{const d=await espn(`soccer/${league}/news?limit=${limit}`,900000);
    const items=(d.articles||[]).map(a=>newsItem(a,league));
    if(items.length)return{feed:'primary',articles:items}}catch(e){}
   const [bbc,sky]=await Promise.allSettled([rssNews('https://feeds.bbci.co.uk/sport/football/rss.xml','BBC Sport'),
    rssNews('https://www.skysports.com/rss/12040','Sky Sports')]);
   const items=[...(bbc.value||[]),...(sky.value||[])].sort((a,b)=>String(b.published).localeCompare(String(a.published))).slice(0,limit);
   return{feed:'rss-fallback',articles:items};
  }
  async function ytVideos(query,kind){
   return cached('yt-'+kind+':'+query.toLowerCase(),1800000,async()=>{
    const d=await innertube('search',{query},false);
    const items=parseItems(d).filter(x=>x.videoId);
    return items.map(x=>{
     const dur=(x.subtitle.match(/(\d+:\d{2}(?::\d{2})?)\s*$/)||[])[1]||null;
     return{id:x.videoId,title:x.title,channel:x.subtitle.replace(/\s*•\s*\d+:\d{2}(:\d{2})?\s*$/,'')||null,
      duration:dur,thumbnail:x.thumbnail||`https://i.ytimg.com/vi/${x.videoId}/hqdefault.jpg`,
      watch:`https://www.youtube.com/watch?v=${x.videoId}`,embed:`https://www.youtube-nocookie.com/embed/${x.videoId}`,
      playback:'embed'}});
   });
  }
  // ---- Bera TV API: public free-to-air channels (iptv-org database, same
  // public source tv.garden wrapped). Catalogue cached in memory, refreshed
  // every 6h. NSFW/closed channels excluded. ----
  let tvCache=null,tvCacheAt=0,tvLoading=null;const tvProbeCache=new Map();
  async function tvCatalogue(){
   if(tvCache&&Date.now()-tvCacheAt<6*3600e3)return tvCache;
   if(tvLoading)return tvLoading;
   tvLoading=(async()=>{
    const get=async n=>{const r=await fetch('https://iptv-org.github.io/api/'+n+'.json',{headers:{'user-agent':UA},signal:AbortSignal.timeout(30000)});if(!r.ok)throw new Error('tv catalogue '+n+' '+r.status);return r.json()};
    const [channels,streams,countries,categories,feeds,logos]=await Promise.all([get('channels'),get('streams'),get('countries'),get('categories'),get('feeds'),get('logos')]);
    const streamMap=new Map(),logoMap=new Map(),langMap=new Map(),countryMap=new Map(countries.map(c=>[c.code,c.name])),catMap=new Map(categories.map(c=>[c.id,c.name]));
    for(const s of streams){if(!s.channel||!s.url)continue;if(!streamMap.has(s.channel))streamMap.set(s.channel,[]);streamMap.get(s.channel).push({url:s.url,quality:s.quality||null,referrer:s.referrer||null,userAgent:s.user_agent||null,labels:s.labels||[]})}
    for(const l of logos){if(l.channel&&l.in_use&&!logoMap.has(l.channel))logoMap.set(l.channel,l.url)}
    for(const f of feeds){if(f.channel&&f.is_main&&f.languages&&f.languages.length&&!langMap.has(f.channel))langMap.set(f.channel,f.languages)}
    const list=[];
    for(const c of channels){
     const st=streamMap.get(c.id);if(!st||!st.length||c.is_nsfw||c.closed)continue;
     const cats=(c.categories&&c.categories.length?c.categories:['general']).filter(x=>x!=='xxx');
     list.push({id:c.id,name:c.name,altNames:c.alt_names||[],logo:logoMap.get(c.id)||null,country:c.country||null,countryName:countryMap.get(c.country)||c.country||null,categories:cats,categoryNames:cats.map(x=>catMap.get(x)||x),languages:langMap.get(c.id)||[],website:c.website||null,streams:st,stream:st[0].url,detail:'/api/tv/channels/'+encodeURIComponent(c.id),play:'/api/tv/channels/'+encodeURIComponent(c.id)+'/stream'});
    }
    list.sort((a,b)=>a.name.localeCompare(b.name));
    const byCountry=new Map(),byCat=new Map();
    for(const c of list){byCountry.set(c.country,(byCountry.get(c.country)||0)+1);for(const x of c.categories)byCat.set(x,(byCat.get(x)||0)+1)}
    tvCache={channels:list,byId:new Map(list.map(c=>[c.id.toLowerCase(),c])),
     countries:[...byCountry.entries()].filter(([code])=>code).map(([code,count])=>({code,name:countryMap.get(code)||code,count,channels:'/api/tv/countries/'+code+'/channels'})).sort((a,b)=>b.count-a.count),
     categories:[...byCat.entries()].map(([id,count])=>({id,name:catMap.get(id)||id,count,channels:'/api/tv/categories/'+id+'/channels'})).sort((a,b)=>b.count-a.count),
     loadedAt:new Date().toISOString()};
    tvCacheAt=Date.now();return tvCache;
   })().finally(()=>{tvLoading=null});
   return tvLoading;
  }
  function tvPage(req,u,list){
   const page=Math.max(1,+(u.searchParams.get('page')||1)),limit=Math.min(200,Math.max(1,+(u.searchParams.get('limit')||50)));
   const total=list.length,pages=Math.max(1,Math.ceil(total/limit));
   return{count:total,page,pages,limit,channels:list.slice((page-1)*limit,page*limit)};
  }
  async function tvProbe(ch){
   const hit=tvProbeCache.get(ch.id);if(hit&&Date.now()-hit.at<3600e3)return hit;
   let out={verified:false,status:null,at:Date.now()};
   for(const s of ch.streams.slice(0,3)){
    try{const r=await fetch(s.url,{headers:{'user-agent':s.userAgent||UA,...(s.referrer?{referer:s.referrer}:{})},signal:AbortSignal.timeout(8000),redirect:'follow'});
     const ct=r.headers.get('content-type')||'';let ok=r.ok;
     if(ok&&/mpegurl|octet|text/.test(ct)){const t=(await r.text()).slice(0,200);ok=t.includes('#EXTM3U')}
     else if(r.body){try{await r.body.cancel()}catch(e){}}
     out={verified:ok,status:r.status,stream:s.url,at:Date.now()};if(ok)break;
    }catch(e){out={verified:false,status:null,error:String(e&&e.message||e).slice(0,120),at:Date.now()}}
   }
   tvProbeCache.set(ch.id,out);return out;
  }
  if(p==='/api/tv'||p.startsWith('/api/tv/')){
   const cat=await tvCatalogue();const sub=p.replace(/^\/api\/tv\/?/,'');
   const tl=await loadTestLimit();
   if(!sub)return json(res,200,{source:'bera-tv',name:'Bera TV API',
    coverage:'Paid key: Movies + Sports + TV unlimited. Test key: '+tl+' requests/day per IP. One key covers all three.',
    channels:cat.channels.length,countries:cat.countries.length,categories:cat.categories.length,loadedAt:cat.loadedAt,
    categoryList:cat.categories,topCountries:cat.countries.slice(0,20),
    endpoints:['GET /api/tv','GET /api/tv/countries','GET /api/tv/countries/:code/channels?page=&limit=','GET /api/tv/categories','GET /api/tv/categories/:cat/channels?page=&limit=','GET /api/tv/channels?country=KE&category=news&language=eng&page=&limit=','GET /api/tv/channels/search?q=citizen','GET /api/tv/channels/:id','GET /api/tv/channels/:id/stream','GET /api/tv/featured'],
    note:'Public free-to-air broadcaster streams; availability varies by channel/region. Streams are direct HLS URLs — play with hls.js/native player.'});
   if(sub==='countries')return json(res,200,{source:'bera-tv',count:cat.countries.length,countries:cat.countries});
   if(sub==='categories')return json(res,200,{source:'bera-tv',count:cat.categories.length,categories:cat.categories});
   if(sub==='featured'){
    const want=['K24.ke','InooroTV.ke','KamemeTV.ke','AkiliKids.ke','KassTV.ke','GBSTV.ke','AlJazeera.qa','France24.fr','DW.de','SkyNewsArabia.ae','BBCNews.uk','CNN.us'];
    const featured=want.map(id=>cat.byId.get(id.toLowerCase())).filter(Boolean);
    const kenya=cat.channels.filter(c=>c.country==='KE');
    return json(res,200,{source:'bera-tv',featured,kenyaCount:kenya.length,kenya:kenya.slice(0,50),
     note:'Citizen TV, KTN and NTV Kenya have no free public HLS stream in the catalogue (Citizen live is members-only on YouTube); K24/Inooro/Kameme/Akili Kids streams are included.'})}
   let m=sub.match(/^countries\/([A-Za-z]{2})\/channels$/);
   if(m){const code=m[1].toUpperCase();const list=cat.channels.filter(c=>c.country===code);
    if(!list.length)return json(res,404,{error:'no channels for country '+code,countries:'/api/tv/countries'});
    return json(res,200,{source:'bera-tv',country:code,countryName:list[0].countryName,...tvPage(req,u,list)})}
   m=sub.match(/^categories\/([a-z]+)\/channels$/);
   if(m){const list=cat.channels.filter(c=>c.categories.includes(m[1]));
    if(!list.length)return json(res,404,{error:'no channels for category '+m[1],categories:'/api/tv/categories'});
    return json(res,200,{source:'bera-tv',category:m[1],...tvPage(req,u,list)})}
   if(sub==='channels'){
    let list=cat.channels;const country=(u.searchParams.get('country')||'').toUpperCase(),category=(u.searchParams.get('category')||'').toLowerCase(),language=(u.searchParams.get('language')||'').toLowerCase();
    if(country)list=list.filter(c=>c.country===country);
    if(category)list=list.filter(c=>c.categories.includes(category));
    if(language)list=list.filter(c=>c.languages.includes(language));
    return json(res,200,{source:'bera-tv',filters:{country:country||null,category:category||null,language:language||null},...tvPage(req,u,list)})}
   if(sub==='channels/search'){
    const q=(u.searchParams.get('q')||'').toLowerCase().trim();if(!q)return json(res,400,{error:'q required, e.g. /api/tv/channels/search?q=k24'});
    const list=cat.channels.filter(c=>c.name.toLowerCase().includes(q)||c.altNames.some(a=>a.toLowerCase().includes(q)));
    return json(res,200,{source:'bera-tv',query:q,...tvPage(req,u,list)})}
   m=sub.match(/^channels\/(.+)\/stream$/);
   if(m){const ch=cat.byId.get(decodeURIComponent(m[1]).toLowerCase());
    if(!ch)return json(res,404,{error:'channel not found',search:'/api/tv/channels/search?q='});
    const probe=await tvProbe(ch);
    return json(res,200,{source:'bera-tv',id:ch.id,name:ch.name,logo:ch.logo,country:ch.country,verified:probe.verified,probeStatus:probe.status,stream:probe.stream||ch.stream,streams:ch.streams,note:'Direct HLS URL; some channels geo-restrict or need the referrer/userAgent in streams[].'})}
   m=sub.match(/^channels\/(.+)$/);
   if(m){const ch=cat.byId.get(decodeURIComponent(m[1]).toLowerCase());
    if(!ch)return json(res,404,{error:'channel not found',search:'/api/tv/channels/search?q='});
    return json(res,200,{source:'bera-tv',channel:ch})}
   return json(res,404,{error:'unknown TV route',docs:'/api/tv'});
  }

  // ---- Bera Novels API (NovelHub upstream, key-gated like Movies/Sports/TV) ----
  if(p==='/api/novels'||p.startsWith('/api/novels/')){
   const NH='https://novelhubapp.com';
   const nhHeaders={accept:'application/json','x-client-info':JSON.stringify({timezone:'Africa/Nairobi'}),referer:NH+'/','user-agent':'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36'};
   const nhGet=async(path)=>{const r=await fetch(NH+path,{headers:nhHeaders,signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('Novels upstream HTTP '+r.status);const d=await r.json();if(d.code!==0)throw new Error('Novels upstream: '+(d.message||'error'));return d.data||{}};
   const nhText=v=>v==null?'':String(v).trim();
   const nhNovel=row=>({id:nhText(row.novelId??row.id),title:nhText(row.title),cover:row.cover&&typeof row.cover==='object'?nhText(row.cover.url):nhText(row.cover),author:nhText(row.author),description:nhText(row.summary),score:nhText(row.score),totalChapters:Number(row.totalChapters||0),totalViews:Number(row.totalViews||0),genres:Array.isArray(row.genres)?row.genres.map(nhText).filter(Boolean):[],tags:Array.isArray(row.tags)?row.tags.map(nhText).filter(Boolean):[],status:nhText(row.novelStatusDesc),language:nhText(row.language),chapters:'/api/novels/'+nhText(row.novelId??row.id)+'/chapters'});
   const nhSearch=async(q,page,limit)=>{const data=await cached('novel-search:'+q+':'+page+':'+limit,600000,()=>nhGet('/wefeed-h5novel-bff/web/novel/search?page='+page+'&perPage='+limit+'&keyword='+enc(q)+'&lang=en'));const list=Array.isArray(data.list)?data.list:[];return{results:list.map(nhNovel).filter(n=>n.id&&n.title),pager:data.pager||null}};
   const nhChapters=async(id)=>{const data=await cached('novel-chapters:'+id,1800000,()=>nhGet('/wefeed-h5novel-bff/web/novel/chapter-list?novelId='+enc(id)+'&order=ASC&lang=en'));const list=Array.isArray(data.chapterList)?data.chapterList:[];return list.map((row,i)=>({id:nhText(row.chapterId??row.id),number:Number(row.seq||i+1),title:nhText(row.chapterName??row.title)||('Chapter '+(i+1)),words:Number(row.totalWords||0),fileUrl:nhText(row.fileUrl),text:'/api/novels/'+id+'/chapters/'+nhText(row.chapterId??row.id)}))};
   const sub=p.replace(/^\/api\/novels\/?/,'');
   const tl=await loadTestLimit();
   if(!sub){const pop=await nhSearch('love',1,20);return json(res,200,{source:'bera-novels',name:'Bera Novels API',coverage:'Paid key: Movies + Sports + TV + Novels unlimited. Test key: '+tl+' requests/day per IP. One key covers all four.',endpoints:['GET /api/novels','GET /api/novels/search?q=love&page=1&limit=40','GET /api/novels/:id/chapters','GET /api/novels/:id/chapters/:chapterId','GET /api/novels/:id/recommendations'],popular:pop.results,note:'Flow: search -> take novel id -> chapters -> take chapter id -> chapter text.'})}
   if(sub==='search'){const q=(u.searchParams.get('q')||u.searchParams.get('keyword')||'').trim();if(!q)return json(res,400,{error:'q required, e.g. /api/novels/search?q=werewolf'});const page=Math.max(1,+(u.searchParams.get('page')||1)),limit=Math.min(40,Math.max(1,+(u.searchParams.get('limit')||40)));const out=await nhSearch(q,page,limit);return json(res,200,{source:'bera-novels',query:q,page,limit,count:out.results.length,results:out.results})}
   let m=sub.match(/^(\d+)\/chapters$/);
   if(m){const chapters=await nhChapters(m[1]);if(!chapters.length)return json(res,404,{error:'no chapters for novel '+m[1],search:'/api/novels/search?q='});return json(res,200,{source:'bera-novels',novelId:m[1],count:chapters.length,chapters})}
   m=sub.match(/^(\d+)\/chapters\/(\d+)$/);
   if(m){const chapters=await nhChapters(m[1]);const ch=chapters.find(c=>c.id===m[2]);if(!ch)return json(res,404,{error:'chapter not found',chapters:'/api/novels/'+m[1]+'/chapters'});const text=await cached('novel-text:'+ch.fileUrl,3600000,async()=>{const r=await fetch(ch.fileUrl,{headers:{...nhHeaders,accept:'text/plain,*/*'},signal:AbortSignal.timeout(20000)});if(!r.ok)throw new Error('Chapter text HTTP '+r.status);return (await r.text()).replace(/\r/g,'').trim()});const idx=chapters.indexOf(ch);return json(res,200,{source:'bera-novels',novelId:m[1],chapter:{id:ch.id,number:ch.number,title:ch.title,words:ch.words},text,paragraphs:text.split(/\n+/).map(x=>x.trim()).filter(Boolean),previous:idx>0?chapters[idx-1].text:null,next:idx<chapters.length-1?chapters[idx+1].text:null})}
   m=sub.match(/^(\d+)\/recommendations$/);
   if(m){const data=await cached('novel-rec:'+m[1],1800000,()=>nhGet('/wefeed-h5novel-bff/recommend/content-list?recFrom=2&novelId='+enc(m[1])+'&page=1&perPage=12&lang=en'));const seen=new Set(),out=[];(function visit(v){if(Array.isArray(v)){v.forEach(visit);return}if(v&&typeof v==='object'){const n=nhNovel(v);if(n.id&&n.title&&n.id!==m[1]&&!seen.has(n.id)){seen.add(n.id);out.push(n);return}Object.values(v).forEach(visit)}})(data);return json(res,200,{source:'bera-novels',novelId:m[1],count:out.length,results:out.slice(0,24)})}
   return json(res,404,{error:'unknown Novels route',docs:'/api/novels'});
  }
  if(p==='/api/sports'||p==='/api/sports/'){
   return json(res,200,{source:'bera-sports',name:'Bera Sports API',
    coverage:'Paid key: Movies + Sports + TV unlimited. Test key: 100 requests/day per IP. Music, lyrics, downloaders, AI and tools are free for now, no key needed.',
    endpoints:['GET /api/sports/live','GET /api/sports/fixtures?date=YYYY-MM-DD&league=eng.1','GET /api/sports/results?date=YYYY-MM-DD&league=eng.1',
     'GET /api/sports/countries','GET /api/sports/countries/:code/leagues','GET /api/sports/categories?date=&country=ESP','GET /api/sports/leagues?country=ESP','GET /api/sports/fixtures?country=ESP&date=','GET /api/sports/standings?league=eng.1','GET /api/sports/teams?league=eng.1',
     'GET /api/sports/team/:id?league=eng.1','GET /api/sports/team/:id/fixtures?league=eng.1','GET /api/sports/team/:id/roster?league=eng.1',
     'GET /api/sports/match/:id?league=eng.1','GET /api/sports/match/:id/events?league=eng.1','GET /api/sports/match/:id/lineups?league=eng.1',
     'GET /api/sports/match/:id/stats?league=eng.1','GET /api/sports/match/:id/h2h?league=eng.1','GET /api/sports/match/:id/streams?home=&away=',
     'GET /api/sports/search?q=arsenal','GET /api/sports/scorers?league=eng.1','GET /api/sports/leaders?league=eng.1',
     'GET /api/sports/centre/live','GET /api/sports/centre/match/:id','GET /api/sports/centre/match/:id/events|lineups|stats|h2h|streams',
     'GET /api/sports/channels?q=&country=KE','GET /api/sports/channels/search?q=','GET /api/sports/channels/:id/stream',
     'GET /api/sports/streams','GET /api/sports/streams/live','GET /api/sports/streams/:id',
     'GET /api/sports/news?league=eng.1&q=&limit=20','GET /api/sports/news/:id?league=eng.1','GET /api/sports/highlights?q=&league=eng.1','GET /api/sports/replays?q=&league=eng.1',
     'GET /api/sports/:sport/:league/live (basketball/nba, football/nfl, baseball/mlb, hockey/nhl, mma/ufc)'],
    countries:COUNTRIES.length,leagueCount:Object.keys(LEAGUES).length,leagues:Object.keys(LEAGUES).map(leagueInfo),
    note:'Match streams are best-effort with health-probed fallbacks; a specific match stream is never guaranteed. Sports channels list includes stream URLs.'});
  }
  if(p.startsWith('/api/sports/')){
   const sub=p.slice(12),league=leagueSlug(u.searchParams.get('league')),date=u.searchParams.get('date')||'';

   if(sub==='news'){
    const limit=Math.min(50,Math.max(1,+(u.searchParams.get('limit')||20)));
    const{feed,articles}=await sportsNews(league,limit);
    let list=articles;if(q)list=list.filter(a=>(a.title+' '+(a.description||'')).toLowerCase().includes(q.toLowerCase()));
    return json(res,200,{source:'bera-sports',feed,league,name:LEAGUES[league]||league,count:list.length,articles:list})}
   const newsM=sub.match(/^news\/([A-Za-z0-9_-]+)$/);
   if(newsM){
    const{feed,articles}=await sportsNews(league,50);
    const a=articles.find(x=>String(x.id)===newsM[1]);
    if(!a)return json(res,404,{error:'article not found in current feed',list:'/api/sports/news?league='+league});
    return json(res,200,{source:'bera-sports',feed,article:a,
     note:'Full article opens at article.url (publisher page); API returns headline, summary and image.'})}
   if(sub==='highlights'||sub==='replays'){
    const kind=sub;
    const base=q||(LEAGUES[league]||'Premier League');
    // Geo-blocked in Kenya (US/UK rights holders): filter out, fall back to
    // league/club channels that embed worldwide.
    const GEO_BLOCKED=/^(nbc sports|sky sports|espn|fox sports|cbs sports|paramount|tnt sports|bein sports usa|peacock)/i;
    const SPAM=/\b(ea fc|pes 20|fifa 20|simulation|gameplay)\b/i;
    const clean=list=>list.filter(v=>!GEO_BLOCKED.test(v.channel||'')&&!SPAM.test(v.title||''));
    const shape=list=>kind==='replays'
      ?list.filter(v=>{const d=v.duration||'';return d.split(':').length===3||parseInt(d)>=45})
      :list.filter(v=>!/full match/i.test(v.title));
    const queries=kind==='highlights'
      ?[`${base} highlights`,`${base} extended highlights official`,`${base} goals highlights`]
      :[`${base} full match replay`,`${base} full match classic`];
    let videos=[],query=queries[0];
    for(const qq of queries){
     query=qq;
     const got=shape(clean(await ytVideos(qq,kind).catch(()=>[])));
     for(const v of got)if(!videos.some(x=>x.id===v.id))videos.push(v);
     if(videos.length>=10)break;
    }
    return json(res,200,{source:'bera-sports',kind,query,count:videos.length,videos:videos.slice(0,20),
     note:'Geo-blocked channels filtered out; playback via embed/watch links (publisher-hosted video).'})}
   if(sub==='countries')return json(res,200,{source:'bera-sports',count:COUNTRIES.length,leagueCount:Object.keys(LEAGUES).length,
    countries:COUNTRIES.map(c=>({code:c.code,name:c.name,flag:c.flag,leagueCount:Object.keys(c.leagues).length,
     leagues:Object.keys(c.leagues).map(leagueInfo),url:`/api/sports/countries/${c.code}/leagues`,fixtures:`/api/sports/fixtures?country=${c.code}`,categories:`/api/sports/categories?country=${c.code}`}))});
   const countryM=sub.match(/^countries\/([A-Za-z]{2,3})\/leagues$/);
   if(countryM){const c=findCountry(countryM[1]);if(!c)return json(res,404,{error:'country not found',countries:'/api/sports/countries'});
    return json(res,200,{source:'bera-sports',country:{code:c.code,name:c.name,flag:c.flag},count:Object.keys(c.leagues).length,leagues:Object.keys(c.leagues).map(leagueInfo)})}
   if(sub==='categories'){
    const cc=u.searchParams.get('country')?findCountry(u.searchParams.get('country')):null;
    if(u.searchParams.get('country')&&!cc)return json(res,404,{error:'country not found',countries:'/api/sports/countries'});
    const list=cc?[cc]:COUNTRIES;
    const cats=await Promise.all(list.map(async c=>{
     const leagues=await Promise.all(Object.keys(c.leagues).map(async slug=>{
      let matches=[];try{matches=await espnScoreboard('soccer',slug,date)}catch(e){}
      return{slug,name:c.leagues[slug],count:matches.length,matches,standings:`/api/sports/standings?league=${slug}`,teams:`/api/sports/teams?league=${slug}`}}));
     return{code:c.code,name:c.name,flag:c.flag,count:leagues.reduce((a,l)=>a+l.count,0),leagues}}));
    // Merge the full world day-list (Cyprus, Israel Liga Leumit, Jamaica,
    // Norway qualification, U21/women/amateur, Kenya, Oman...) deduped
    // against ESPN matches already listed.
    try{
     const stages=await livescoreStages(date);
     const seen=cats.flatMap(c=>c.leagues.flatMap(l=>l.matches));
     for(const g of stages){
      if(cc&&g.countryName.toLowerCase()!==cc.name.toLowerCase())continue;
      let cat=cats.find(c=>c.name.toLowerCase()===g.countryName.toLowerCase());
      if(!cat){
       if(cc)continue;
       cat={code:g.countryName.replace(/[^A-Za-z]/g,'').slice(0,3).toUpperCase(),name:g.countryName,
        flag:LS_FLAGS[g.countryName.toLowerCase()]||'🌍',count:0,leagues:[]};
       cats.push(cat);
      }
      const fresh=g.matches.filter(m=>{if(seen.some(x=>sameMatch(x,m)))return false;seen.push(m);return true});
      if(!fresh.length)continue;
      let lg=cat.leagues.find(l=>normTeam(l.name)===normTeam(g.leagueName));
      if(!lg){lg={slug:g.slug,name:g.leagueName,count:0,matches:[]};cat.leagues.push(lg)}
      lg.matches.push(...fresh.map(m=>({...m,leagueSlug:lg.slug.startsWith('ls-')?g.slug:lg.slug})));
      lg.count=lg.matches.length;
     }
     for(const c of cats)c.count=c.leagues.reduce((a,l)=>a+l.count,0);
     cats.sort((a,b)=>b.count-a.count);
    }catch(e){}
    return json(res,200,{source:'bera-sports',date:date||new Date().toISOString().slice(0,10),country:cc?cc.code:'all',
     count:cats.reduce((a,c)=>a+c.count,0),
     countryCount:cats.filter(c=>c.count).length,
     leagueCount:cats.reduce((a,c)=>a+c.leagues.filter(l=>l.count).length,0),
     categories:cats})}
   if(sub==='leagues'){const cc=u.searchParams.get('country')?findCountry(u.searchParams.get('country')):null;
    if(u.searchParams.get('country')&&!cc)return json(res,404,{error:'country not found',countries:'/api/sports/countries'});
    const slugs=cc?Object.keys(cc.leagues):Object.keys(LEAGUES);
    return json(res,200,{source:'bera-sports',country:cc?cc.code:'all',count:slugs.length,leagues:slugs.map(leagueInfo)})}
   if(sub==='live'&&u.searchParams.get('country')){const cc=findCountry(u.searchParams.get('country'));if(!cc)return json(res,404,{error:'country not found'});
    const espnM=(await Promise.all(Object.keys(cc.leagues).map(slug=>espnScoreboard('soccer',slug,'').catch(()=>[])))).flat().filter(m=>m.live);
    const lsM=(await livescoreFixtures('').catch(()=>[])).filter(m=>m.live&&String(m.country).toLowerCase()===cc.name.toLowerCase());
    const all=mergeMatches(espnM,lsM);
    return json(res,200,{source:'bera-sports',country:cc.code,count:all.length,matches:all})}
   if(sub==='live'){const b=await footballBoard('',u.searchParams.get('league')?league:null);
    const live=b.matches.filter(m=>m.live);
    return json(res,200,{source:b.source,count:live.length,matches:live,note:live.length?'':'No football matches live right now'})}
   if(sub==='fixtures'||sub==='results'){
    if(u.searchParams.get('country')&&!u.searchParams.get('league')){const cc=findCountry(u.searchParams.get('country'));if(!cc)return json(res,404,{error:'country not found',countries:'/api/sports/countries'});
     let all=(await Promise.all(Object.keys(cc.leagues).map(async slug=>(await espnScoreboard('soccer',slug,date).catch(()=>[])).map(m=>({...m,leagueSlug:slug,league:cc.leagues[slug],country:{code:cc.code,name:cc.name,flag:cc.flag}}))))).flat();
     const lsM=(await livescoreFixtures(date).catch(()=>[]))
      .filter(m=>String(m.country).toLowerCase()===cc.name.toLowerCase())
      .map(m=>({...m,country:{code:cc.code,name:cc.name,flag:cc.flag}}));
     all=mergeMatches(all,lsM);
     if(sub==='results')all=all.filter(m=>m.finished);
     return json(res,200,{source:'bera-sports',date:date||new Date().toISOString().slice(0,10),country:cc.code,count:all.length,matches:all})}
    const b=await footballBoard(date,u.searchParams.get('league')?league:null);
    let matches=b.matches;
    if(sub==='results')matches=matches.filter(m=>m.finished);
    return json(res,200,{source:b.source,date:date||new Date().toISOString().slice(0,10),league:u.searchParams.get('league')?league:'all',count:matches.length,matches})}
   if(sub==='standings'){
    const d=await cached('espn-stand:'+league,1800000,()=>getJson(`https://site.api.espn.com/apis/v2/sports/soccer/${league}/standings`,{timeout:15000}));
    const groups=(d.children||[]).map(g=>({name:g.name,table:(g.standings?.entries||[]).map((e,i)=>{
     const stat=n=>e.stats?.find(s=>s.name===n)?.value??null;
     return{position:i+1,team:{id:e.team?.id,name:e.team?.displayName,abbreviation:e.team?.abbreviation,logo:e.team?.logos?.[0]?.href||null},
      played:stat('gamesPlayed'),won:stat('wins'),drawn:stat('ties'),lost:stat('losses'),
      goalsFor:stat('pointsFor'),goalsAgainst:stat('pointsAgainst'),goalDifference:stat('pointDifferential'),points:stat('points'),
      note:e.note?.description||null}})}));
    return json(res,200,{source:'bera-sports',league,name:d.name||LEAGUES[league]||league,groups})}
   if(sub==='teams'){
    const d=await espn(`soccer/${league}/teams`,21600000);
    const teams=(d.sports?.[0]?.leagues?.[0]?.teams||[]).map(x=>({id:x.team.id,name:x.team.displayName,shortName:x.team.shortDisplayName,
     abbreviation:x.team.abbreviation,logo:x.team.logos?.[0]?.href||null,color:x.team.color||null,
     detail:`/api/sports/team/${x.team.id}?league=${league}`,fixtures:`/api/sports/team/${x.team.id}/fixtures?league=${league}`}));
    return json(res,200,{source:'bera-sports',league,count:teams.length,teams})}
   const teamM=sub.match(/^team\/(\d+)(?:\/(fixtures|roster))?$/);
   if(teamM){
    const[,id,kind]=teamM;
    if(kind==='fixtures'){const d=await espn(`soccer/${league}/teams/${id}/schedule`,300000);
     return json(res,200,{source:'bera-sports',league,team:{id,name:d.team?.displayName||null},
      count:(d.events||[]).length,matches:(d.events||[]).map(e=>espnEvent(e,LEAGUES[league]))})}
    if(kind==='roster'){const d=await espn(`soccer/${league}/teams/${id}/roster`,21600000);
     return json(res,200,{source:'bera-sports',league,team:{id},count:(d.athletes||[]).length,
      players:(d.athletes||[]).map(a=>({id:a.id,name:a.displayName,position:a.position?.displayName||a.position?.name||null,
       jersey:a.jersey||null,age:a.age||null,nationality:a.citizenship||a.birthPlace?.country||null,headshot:a.headshot?.href||null}))})}
    const d=await espn(`soccer/${league}/teams/${id}`,21600000);const t=d.team||{};
    return json(res,200,{source:'bera-sports',league,team:{id:t.id,name:t.displayName,shortName:t.shortDisplayName,
     abbreviation:t.abbreviation,logo:t.logos?.[0]?.href||null,color:t.color||null,record:t.record?.items?.[0]?.summary||null,
     standingSummary:t.standingSummary||null,fixtures:`/api/sports/team/${id}/fixtures?league=${league}`,roster:`/api/sports/team/${id}/roster?league=${league}`}})}
   if(sub==='search'){
    if(!q)return json(res,400,{error:'q required'});
    const d=await cached('espn-search:'+q.toLowerCase(),3600000,()=>getJson('https://site.web.api.espn.com/apis/search/v2?query='+enc(q)+'&limit=10',{timeout:15000}));
    const results=[];
    for(const r of d.results||[])for(const c of r.contents||[]){
     if(!['team','player','league'].includes(c.type))continue;
     const tid=(String(c.uid||'').match(/~t:(\d+)/)||[])[1]||null;
     results.push({type:c.type,id:tid,name:c.displayName,subtitle:c.subtitle||null,sport:c.sport||null,
      league:c.defaultLeagueSlug||null,logo:c.image?.default||null,
      ...(c.type==='team'&&tid?{detail:`/api/sports/team/${tid}?league=${c.defaultLeagueSlug||'eng.1'}`}:{})});
    }
    return json(res,200,{source:'bera-sports',query:q,count:results.length,results})}
   if(sub==='scorers'||sub==='leaders'){
    const d=await espn(`soccer/${league}/statistics`,3600000);
    const cats=(d.stats||[]).map(c=>({name:c.name,label:c.displayName,
     leaders:(c.leaders||[]).slice(0,20).map((l,i)=>({rank:i+1,player:l.athlete?.displayName||null,playerId:l.athlete?.id||null,
      team:l.athlete?.team?.displayName||l.team?.displayName||null,value:l.value,display:l.displayValue||null}))}));
    const scorers=cats.find(c=>c.name==='goalsLeaders');
    return json(res,200,{source:'bera-sports',league,name:LEAGUES[league]||league,
     ...(sub==='scorers'?{scorers:scorers?.leaders||[]}:{categories:cats})})}

   const lsMatchM=sub.match(/^match\/ls-(\d+)(?:\/(events|lineups|stats|h2h|streams))?$/);
   if(lsMatchM){
    const[,eid,kind]=lsMatchM;
    const lsGet=path=>cached('ls:'+path,60000,()=>getJson('https://prod-public-api.livescore.com/v1/api/app/'+path,{timeout:15000,headers:{referer:'https://www.livescore.com/'}}).catch(()=>null));
    const raw=await lsGet('scoreboard/soccer/'+eid);
    if(!raw||!raw.T1)return json(res,404,{error:'match not found',docs:'/api/sports'});
    const lsTeam=t=>t?{id:t.ID||null,name:t.Nm||null,abbreviation:t.Abr||null,
     logo:t.Img?'https://storage.livescore.com/images/team/medium/'+t.Img:null}:null;
    const st=String(raw.Eps||'');
    const live=lsLive(st);
    const match={id:'ls-'+eid,name:`${raw.T1[0]?.Nm||''} vs ${raw.T2[0]?.Nm||''}`,
     date:lsDate(raw.Esd),
     league:raw.Stg?.Snm||null,leagueSlug:'ls-'+(raw.Stg?.Sid||''),
     country:raw.Stg?.Cnm||null,
     status:{state:st==='FT'||st==='AET'||st==='AP'?'post':live?'in':'pre',detail:st,shortDetail:st,completed:st==='FT',clock:live?(st.endsWith("'")?st:st+"'"):null},
     live,finished:st==='FT'||st==='AET'||st==='AP',minute:live?(st.endsWith("'")?st:st+"'"):null,
     home:{...lsTeam(raw.T1[0]),score:raw.Tr1!=null&&raw.Tr1!==''?Number(raw.Tr1):null},
     away:{...lsTeam(raw.T2[0]),score:raw.Tr2!=null&&raw.Tr2!==''?Number(raw.Tr2):null},
     detail:`/api/sports/match/ls-${eid}`,streams:`/api/sports/match/ls-${eid}/streams`};
    if(kind==='streams'){
     const home=u.searchParams.get('home')||match.home.name||'',away=u.searchParams.get('away')||match.away.name||'';
     const ev=await findStreamEvent(home,away,u.searchParams.get('date')||match.date);
     let channels=[];if(ev)channels=await eventStreams(ev);
     const alive=channels.filter(c=>c.alive===true&&!c.drm);
     if(alive.length)return json(res,200,{source:'bera-sports',matchId:match.id,available:true,matchStream:true,event:publicEvent(ev),streams:channels,
      note:'Ordered health-probed alive first; try next stream if one fails'});
     const leagueCh=await leagueChannels(match.league,match.country);
     if(leagueCh.length)return json(res,200,{source:'bera-sports',matchId:match.id,available:false,matchStream:false,streams:[],
      leagueChannels:leagueCh.map(c=>({...c,url:c.stream,kind:'league-channel',matchStream:false})),
      channelStreams:await channelFallback(),channels:'/api/sports/channels',
      note:'No exact match feed. leagueChannels are optional Live TV channels only — NOT this match, do not autoplay or label as live match stream.'});
     return json(res,200,{source:'bera-sports',matchId:match.id,available:false,matchStream:false,streams:[],
      channelStreams:await channelFallback(),channels:'/api/sports/channels',
      note:'No live match stream for this match right now (streams appear at kickoff). channelStreams are generic sports TV channels, NOT this match — do not autoplay them as the match.'})}
    if(kind==='events'){
     const inc=await lsGet('incidents/soccer/'+eid);
     const rows=inc?.Incs||inc?.Incidents||inc?.incidents||[];
     const events=(Array.isArray(rows)?rows:[]).map(e=>({minute:e.Min!=null?e.Min+"'":e.minute||null,
      type:e.IT===36||e.type==='goal'?'Goal':e.IT===43?'Yellow Card':e.IT===44?'Red Card':e.IT===45?'Substitution':e.type||'Event',
      text:e.Pn||e.player||e.text||null,team:e.T===1?match.home.name:e.T===2?match.away.name:e.team||null,
      players:e.Pn?[e.Pn]:[],scoring:e.IT===36||e.type==='goal'}));
     return json(res,200,{source:'bera-sports',matchId:match.id,match,count:events.length,events,
      note:events.length?'':'No event feed for this league yet; score updates live on the match page.'})}
    if(kind==='lineups'){
     const lu=await lsGet('lineups/soccer/'+eid);
     const sides=lu?.Lu||lu?.lineups||[];
     const lineups=(Array.isArray(sides)?sides:[]).map((side,i)=>({team:i===0?match.home:match.away,
      formation:side.Fo||side.formation||null,
      players:(side.Pl||side.players||[]).map(pl=>({id:pl.Pid||pl.id||null,name:pl.Pn||pl.name||null,
       position:pl.Pos||pl.position||null,jersey:pl.Nu||pl.jersey||null,starter:true}))})).filter(x=>x.players.length);
     return json(res,200,{source:'bera-sports',matchId:match.id,match,lineups,
      note:lineups.length?'':'Lineups not published for this league.'})}
    if(kind==='stats'){
     const stt=await lsGet('statistics/soccer/'+eid);
     const rows=stt?.Stat||stt?.statistics||[];
     const home={},away={};
     for(const r of Array.isArray(rows)?rows:[]){const k=r.Ty||r.type||r.name;if(!k)continue;
      home[k]=r.T1??r.home??null;away[k]=r.T2??r.away??null}
     const stats=Object.keys(home).length?[{team:match.home,statistics:home},{team:match.away,statistics:away}]:[];
     return json(res,200,{source:'bera-sports',matchId:match.id,match,stats,
      note:stats.length?'':'Match stats not published for this league.'})}
    if(kind==='h2h'){
     // Real previous meetings: scan past day-lists for the same pairing.
     const base=match.date?new Date(match.date):new Date();
     const dates=[];
     for(let w=1;w<=60;w++){const d=new Date(base);d.setDate(d.getDate()-w*3);dates.push(d.toISOString().slice(0,10))}
     const found=[],form={home:[],away:[]};
     const formRow=(m,side)=>{
      const mine=side==='home'?m.home:m.away,opp=side==='home'?m.away:m.home;
      const result=mine.score>opp.score?'W':mine.score<opp.score?'L':'D';
      return{date:m.date,opponent:opp.name,result,score:mine.score+'-'+opp.score,id:m.id}};
     await Promise.all(dates.map(async dt=>{
      const stages=await livescoreStages(dt).catch(()=>[]);
      for(const g of stages){if(match.country&&g.countryName!==match.country)continue;for(const m of g.matches){
       if(!m.finished)continue;
       const pair=(teamSimilar(m.home?.name,match.home?.name)&&teamSimilar(m.away?.name,match.away?.name))
        ||(teamSimilar(m.home?.name,match.away?.name)&&teamSimilar(m.away?.name,match.home?.name));
       if(pair&&!found.some(x=>x.id===m.id))found.push(m);
       for(const side of['home','away']){
        const teamName=match[side].name;
        const mine=teamSimilar(m.home?.name,teamName)?'home':teamSimilar(m.away?.name,teamName)?'away':null;
        if(mine&&!form[side].some(x=>x.id===m.id))form[side].push(formRow(m,mine));
       }}}
     }));
     found.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
     const lastFive=['home','away'].map(side=>({team:match[side].name,
      events:form[side].sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,5)}));
     return json(res,200,{source:'bera-sports',matchId:match.id,match,count:found.length,headToHead:found.slice(0,10),lastFive,
      note:found.length?'':'No previous meetings found in the last six months; recent form shown.'})}
    return json(res,200,{source:'bera-sports',matchId:match.id,league:match.leagueSlug,match,
     events:[],lineups:[],stats:[],headToHead:[],lastFive:[]});
   }
   const matchM=sub.match(/^match\/(\d+)(?:\/(events|lineups|stats|h2h|streams))?$/);
   if(matchM){
    const[,id,kind]=matchM;
    if(kind==='streams'){
     const home=u.searchParams.get('home')||'',away=u.searchParams.get('away')||'';
     let ev=null;
     if(/^\d{6,}$/.test(id)){try{ev=await centreMatchDetail(id)}catch(e){}}
     if(home&&away&&(!ev||!(ev._channels||[]).length)){
      const found=await findStreamEvent(home,away,u.searchParams.get('date')||'');
      if(found&&(found._channels||[]).length)ev=found;else if(!ev)ev=found;
     }
     let channels=[];if(ev)channels=await eventStreams(ev);
     const alive=channels.filter(c=>c.alive===true&&!c.drm);
     if(alive.length)return json(res,200,{source:'bera-sports',matchId:id,available:true,matchStream:true,event:publicEvent(ev),streams:channels,
      note:'Ordered health-probed alive first; try next stream if one fails'});
     const leagueCh=await leagueChannels(ev?.league||LEAGUES[league]||league,LEAGUE_COUNTRY[league]?.name||'');
     if(leagueCh.length)return json(res,200,{source:'bera-sports',matchId:id,available:false,matchStream:false,streams:[],
      leagueChannels:leagueCh.map(c=>({...c,url:c.stream,kind:'league-channel',matchStream:false})),
      channelStreams:await channelFallback(),channels:'/api/sports/channels',
      note:'No exact match feed. leagueChannels are optional Live TV channels only — NOT this match, do not autoplay or label as live match stream.'});
     return json(res,200,{source:'bera-sports',matchId:id,available:false,matchStream:false,streams:[],
      channelStreams:await channelFallback(),channels:'/api/sports/channels',
      note:'No live match stream for this match right now (streams appear at kickoff). channelStreams are generic sports TV channels, NOT this match — do not autoplay them as the match.'})}
    const d=await espn(`soccer/${league}/summary?event=${id}`,60000);
    const header=d.header||{},comp=header.competitions?.[0]||{};
    const match=comp.id?espnEvent({id:header.id||id,date:comp.date,name:header.name,shortName:header.shortName,competitions:[comp]},LEAGUES[league]):null;
    const events=(d.keyEvents||d.plays||[]).map(e=>({minute:e.clock?.displayValue||null,type:e.type?.text||e.type?.id||null,
     text:e.text||null,team:e.team?.displayName||null,players:(e.participants||[]).map(x=>x.athlete?.displayName).filter(Boolean),scoring:!!e.scoringPlay}));
    const lineups=(d.rosters||[]).map(r=>({homeAway:r.homeAway,team:{id:r.team?.id,name:r.team?.displayName,logo:r.team?.logos?.[0]?.href||null},
     formation:r.formation||null,
     players:(r.roster||[]).map(x=>({id:x.athlete?.id,name:x.athlete?.displayName,position:x.position?.displayName||x.position?.name||null,
      jersey:x.jersey||null,starter:!!x.starter,subbedIn:!!x.subbedIn,subbedOut:!!x.subbedOut}))}));
    const stats=(d.boxscore?.teams||[]).map(t=>({team:{id:t.team?.id,name:t.team?.displayName},
     statistics:Object.fromEntries((t.statistics||[]).map(s=>[s.name,s.displayValue]))}));
    const h2h=[...(d.headToHeadGames||[]).flatMap(g=>(g.events||[]).map(e=>espnEvent(e,LEAGUES[league]))),
     ...(d.seasonseries||[]).flatMap(g=>(g.events||[]).map(e=>{
      const cs=e.competitors||[];
      const home=cs.find(c=>c.homeAway==='home')||cs[0],away=cs.find(c=>c.homeAway==='away')||cs[1];
      const team=c=>c?{id:c.id||c.team?.id||null,name:c.team?.displayName||c.displayName||null,
       logo:c.team?.logo||c.team?.logos?.[0]?.href||null,score:c.score!=null?Number(c.score):null,winner:!!c.winner}:null;
      return{id:e.id,date:e.date||null,league:LEAGUES[league]||league,
       status:{state:e.statusType?.state||e.status||null,detail:e.statusType?.detail||null,completed:!!e.statusType?.completed},
       finished:(e.statusType?.state||e.status)==='post',live:false,home:team(home),away:team(away),
       detail:`/api/sports/match/${e.id}?league=${league}`}}))]
     .filter((e,i,a)=>e.home&&e.away&&a.findIndex(x=>x.id===e.id)===i)
     .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
    if(kind==='events')return json(res,200,{source:'bera-sports',matchId:id,match,count:events.length,events});
    if(kind==='lineups')return json(res,200,{source:'bera-sports',matchId:id,match,lineups});
    if(kind==='stats')return json(res,200,{source:'bera-sports',matchId:id,match,stats});
    if(kind==='h2h')return json(res,200,{source:'bera-sports',matchId:id,match,count:h2h.length,headToHead:h2h,
     note:h2h.length?'':'No head-to-head history from source for this match'});
    return json(res,200,{source:'bera-sports',matchId:id,league,match,
     venue:d.gameInfo?.venue?{name:d.gameInfo.venue.fullName,city:d.gameInfo.venue.address?.city||null}:null,
     attendance:d.gameInfo?.attendance||null,broadcasts:(d.broadcasts||[]).flatMap(b=>b.names||[]),
     events,lineups,stats,headToHead:h2h,
     lastFive:(d.lastFiveGames||[]).map(g=>({team:g.team?.displayName,events:(g.events||[]).map(e=>({date:e.gameDate,opponent:e.opponent?.displayName,result:e.gameResult,score:e.score}))}))})}
   if(sub==='centre/live'){
    const now=Date.now();
    const d=await goalnivo(`live/match-list-v3?status=0&matchType=football&startTime=${now-12*3600e3}&endTime=${now+36*3600e3}`,30000);
    const groups=(d.list||[]).map(g=>({league:g.league,matches:(g.matchList||[]).map(m=>gnMatch(m,g.league)).filter(m=>m.live)}))
     .filter(g=>g.matches.length);
    return json(res,200,{source:'bera-sports',count:groups.reduce((a,g)=>a+g.matches.length,0),groups,
     note:'Live matches only. Empty means no centre match is live right now.'})}
   const centreM=sub.match(/^centre\/match\/(\d+)(?:\/(events|lineups|stats|h2h|streams))?$/);
   if(centreM){
    const[,id,kind]=centreM;
    if(kind==='streams'){
     let ev=null;try{ev=await centreMatchDetail(id)}catch(e){}
     let channels=[];if(ev)channels=await eventStreams(ev);
     const alive=channels.filter(c=>c.alive===true&&!c.drm);
     if(alive.length)return json(res,200,{source:'bera-sports',matchId:id,available:true,matchStream:true,event:publicEvent(ev),streams:channels});
     const leagueCh=await leagueChannels(ev?.league||LEAGUES[league]||league,LEAGUE_COUNTRY[league]?.name||'');
     if(leagueCh.length)return json(res,200,{source:'bera-sports',matchId:id,available:false,matchStream:false,streams:[],
      leagueChannels:leagueCh.map(c=>({...c,url:c.stream,kind:'league-channel',matchStream:false})),
      channelStreams:await channelFallback(),channels:'/api/sports/channels',
      note:'No exact match feed. leagueChannels are optional Live TV channels only — NOT this match, do not autoplay or label as live match stream.'});
     return json(res,200,{source:'bera-sports',matchId:id,available:false,matchStream:false,streams:[],
      channelStreams:await channelFallback(),channels:'/api/sports/channels',
      note:'No live stream for this match right now (streams appear at kickoff). channelStreams are generic sports TV channels, NOT this match — do not autoplay them as the match.'})}
    if(kind){const path={events:'live/match-events',lineups:'live/match-lineup',stats:'live/match-stats',h2h:'live/match-h2h'}[kind];
     const d=await goalnivo(`${path}?matchId=${id}`,30000);
     return json(res,200,{source:'bera-sports',matchId:id,[kind]:d})}
    const d=await goalnivo(`sport/detail-web?matchId=${id}`,30000);
    return json(res,200,{source:'bera-sports',match:d.match?gnMatch(d.match):null,detail:d})}
   if(sub==='channels'||sub==='channels/search'){
    let list=await sportsChannels();
    const country=(u.searchParams.get('country')||'').toUpperCase();
    if(country)list=list.filter(c=>c.country===country);
    if(q)list=list.filter(c=>c.name.toLowerCase().includes(q.toLowerCase()));
    const limit=Math.min(200,Math.max(1,+(u.searchParams.get('limit')||100)));
    return json(res,200,{source:'bera-sports',count:list.length,returned:Math.min(limit,list.length),
     channels:list.slice(0,limit).map(c=>({...c,play:`/api/sports/channels/${c.id}/stream`}))})}
   const chanM=sub.match(/^channels\/([a-f0-9]{12})\/stream$/);
   if(chanM){
    const list=await sportsChannels();const c=list.find(x=>x.id===chanM[1]);
    if(!c)return json(res,404,{error:'channel not found'});
    const alive=await probeStream(c.stream);
    return json(res,200,{source:'bera-sports',channel:{...c,alive},stream:c.stream,format:c.format,
     note:alive?'Stream responded to health probe':'Stream did not respond to server probe; it may still play on the client device'})}
   if(sub==='streams'||sub==='streams/live'){
    const[feed,centre]=await Promise.all([feedEvents().catch(()=>null),centreMatches().catch(()=>[])]);
    const seen=new Set();let events=[];
    for(const e of[...centre,...(feed||[])]){const k=(e.home||'')+'|'+(e.away||'')+'|'+(e.date||'').slice(0,13);
     if(seen.has(k))continue;seen.add(k);events.push(publicEvent(e))}
    if(sub==='streams/live')events=events.filter(e=>e.live||e.hasStream);
    const withStreams=events.filter(e=>e.hasStream||e.links).length;
    const fallback=withStreams?[]:await channelFallback();
    return json(res,200,{source:'bera-sports',available:withStreams>0,count:events.length,withStreams,events,
     ...(fallback.length?{channelStreams:fallback}:{}),channels:'/api/sports/channels',
     note:withStreams?'Events with hasStream/links carry probed streams at /api/sports/streams/:id'
      :'No match stream live right now (streams appear at kickoff). Probed sports channel streams included; match list shows upcoming fixtures.'})}
   const streamM=sub.match(/^streams\/(.+)$/);
   if(streamM){
    const id=decodeURIComponent(streamM[1]);
    let ev=null;
    const pool=[...(await centreMatches().catch(()=>[])),...(await feedEvents().catch(()=>[]))];
    ev=pool.find(e=>e.id===id)||null;
    if(!ev&&/^\d{6,}$/.test(id)){try{ev=await centreMatchDetail(id)}catch(e){}}
    if(!ev)return json(res,200,{source:'bera-sports',available:false,matchStream:false,streams:[],
     channelStreams:await channelFallback(),channels:'/api/sports/channels',
     note:'Event not found in stream sources right now. Probed sports channel streams included as fallback.'});
    const channels=await eventStreams(ev);
    const alive=channels.filter(c=>c.alive===true&&!c.drm);
    if(alive.length)return json(res,200,{source:'bera-sports',available:true,matchStream:true,event:publicEvent(ev),streams:channels,
     note:'Ordered health-probed alive first; try next stream if one fails'});
    return json(res,200,{source:'bera-sports',available:false,matchStream:false,event:publicEvent(ev),streams:[],
     channelStreams:await channelFallback(),channels:'/api/sports/channels',
     note:'No live stream for this match right now (streams appear at kickoff). Probed sports channel streams included as fallback.'})}
   const generic=sub.match(/^([a-z-]+)\/([a-z0-9.-]+)\/(live|fixtures|results)$/);
   if(generic&&SPORTS_GENERIC[generic[1]]){
    const[,sport,lg,kind]=generic;
    let matches=await espnScoreboard(sport,lg,date);
    if(kind==='live')matches=matches.filter(m=>m.live);
    if(kind==='results')matches=matches.filter(m=>m.finished);
    return json(res,200,{source:'bera-sports',sport,league:lg,count:matches.length,matches})}
   return json(res,404,{error:'sports endpoint not found',docs:'/api/sports'});
  }


  // Movies: DIRECT MovieBox/Aoneroom BFF (h5-api.aoneroom.com) + Wikidata TMDB-id lookup. No third-party movie proxy.
  const MB='https://h5-api.aoneroom.com/wefeed-h5api-bff';
  const MBH={'user-agent':UA,referer:'https://moviebox.ph/',origin:'https://moviebox.ph','x-client-info':'{"timezone":"Africa/Nairobi"}','x-request-lang':'en','content-type':'application/json',accept:'application/json'};
  let mbToken=global.__mbToken||'';
  async function mbReq(path,opts={},retry=true){
   const url=MB+path+(path.includes('?')?'&':'?')+'host=moviebox.ph';
   const r=await fetch(url,{method:opts.method||'GET',body:opts.body,headers:{...MBH,...(mbToken?{authorization:'Bearer '+mbToken}:{}),...(opts.headers||{})},signal:AbortSignal.timeout(15000)});
   const xu=r.headers.get('x-user');if(xu){try{const t=JSON.parse(xu).token;if(t){mbToken=t;global.__mbToken=t}}catch(e){}}
   const txt=await r.text();let d;try{d=JSON.parse(txt)}catch(e){throw new Error('MovieBox non-JSON HTTP '+r.status)}
   if((r.status===401||/invalid token/i.test(d.message||''))&&retry){mbToken='';global.__mbToken='';await mbReq('/home',{},false);return mbReq(path,opts,false)}
   if(!r.ok||(d.code!==undefined&&d.code!==0))throw new Error('MovieBox HTTP '+r.status+' '+(d.message||''));
   return d.data??d;
  }
  const mbSearch=(kw,page=1,per=24)=>cached(`mbs:${kw}:${page}:${per}`,300000,()=>mbReq('/subject/search',{method:'POST',body:JSON.stringify({keyword:kw,page:+page,perPage:per})}));
  const mbHome=()=>cached('mbhome',300000,()=>mbReq('/home'));
  function mbItem(x){return{subjectId:x.subjectId,id:x.subjectId,detailPath:x.detailPath,title:x.title,type:x.subjectType===2?'tv':'movie',subjectType:x.subjectType,year:(x.releaseDate||'').slice(0,4)||null,releaseDate:x.releaseDate||null,rating:x.imdbRatingValue||x.rating||null,cover:x.cover?.url||x.cover||null,description:x.description||'',genre:x.genre||null,duration:x.duration||null}}
  function mbItems(d){return(d?.items||d?.list||[]).map(mbItem)}
  async function tmdbMeta(type,id,titleOverride,yearOverride){
   if(titleOverride)return{title:titleOverride,year:yearOverride||null,tmdbId:id,type};
   return cached(`wd:${type}:${id}`,86400000,async()=>{
    const prop=type==='tv'?'P4983':type==='person'?'P4985':'P4947';
    const sparql=`SELECT ?title ?date WHERE { ?item wdt:${prop} "${id}". OPTIONAL{?article schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?title} OPTIONAL{?item wdt:P577 ?date} } LIMIT 5`;
    const d=await getJson('https://query.wikidata.org/sparql?query='+enc(sparql),{headers:{accept:'application/sparql-results+json','user-agent':'BeraAPI/1.0 (https://beratech.loc.cc)'},timeout:20000});
    const b=(d.results?.bindings||[]).find(x=>x.title?.value);
    if(!b)throw new Error('TMDB id '+id+' not found in Wikidata; pass ?title=Name&year=YYYY');
    const title=b.title.value.replace(/\s*\((film|TV series|television series|miniseries)\)$/i,'').trim();
    const years=(d.results.bindings||[]).map(x=>x.date?.value?.slice(0,4)).filter(Boolean).sort();
    return{title,year:years[0]||null,tmdbId:id,type};
   });
  }
  async function tmdbCandidates(title,type){
   const clean=String(title||'').replace(/\s+S\d+(-S?\d+)?$/i,'').replace(/\s*\(\d{4}\)$/,'').trim();
   return cached('wdc:'+type+':'+normT(clean),86400000,async()=>{
    const prop=type==='movie'?'P4947':'P4983';
    const wd=q=>getJson('https://query.wikidata.org/sparql?query='+enc(q),{headers:{accept:'application/sparql-results+json','user-agent':'BeraAPI/1.0 (https://beratech.loc.cc)'},timeout:12000});
    // Exact-label lookup first (~1s); CONTAINS scan takes 20s+ and timed out play/download.
    let d=await wd(`SELECT ?tmdb WHERE { ?item wdt:${prop} ?tmdb; rdfs:label ${JSON.stringify(clean)}@en. } LIMIT 5`).catch(()=>null);
    let rows=(d?.results?.bindings||[]).map(x=>({label:clean,tmdb:x.tmdb.value}));
    if(!rows.length){
     d=await wd(`SELECT ?label ?tmdb WHERE { ?item wdt:${prop} ?tmdb; rdfs:label ?label. FILTER(LANG(?label)="en"&&CONTAINS(LCASE(?label),${JSON.stringify(clean.toLowerCase())})) } LIMIT 20`);
     rows=(d.results?.bindings||[]).map(x=>({label:x.label.value,tmdb:x.tmdb.value}));
    }
    rows.sort((a,b)=>((normT(a.label)===normT(clean)?0:1)-(normT(b.label)===normT(clean)?0:1))||a.label.length-b.label.length);
    return[...new Set(rows.map(x=>x.tmdb))].slice(0,6);
   });
  }
  const normT=t=>String(t||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  async function matchSubject(meta,season){
   const d=await mbSearch(meta.title,1,24);const items=d?.items||[];
   const want=normT(meta.title);let best=null,bestScore=-1;
   for(const x of items){
    const t=normT(x.title);let sc=0;
    if(t===want)sc+=50;else if(t.startsWith(want+' s'))sc+=45;else if(t.startsWith(want))sc+=30;else if(t.includes(want))sc+=10;else continue;
    if(meta.type==='tv'&&x.subjectType===2)sc+=20;if(meta.type==='movie'&&x.subjectType===1)sc+=20;
    const y=(x.releaseDate||'').slice(0,4);if(meta.year&&y===String(meta.year))sc+=25;else if(meta.year&&y&&Math.abs(+y-+meta.year)<=1)sc+=5;
    if(season&&new RegExp('s'+season+'$').test(t))sc+=15;
    if(sc>bestScore){bestScore=sc;best=x}
   }
   if(!best)throw new Error('No MovieBox match for "'+meta.title+'"');
   return best;
  }
  // MovieBox anti-scraper trap (seen 2026-12-27): subject/play+download now
  // return ONLY a 23s "App Upgrade Notice" MP4 (macdn.../other/..., no
  // resolution, signCookie empty) on every h5 host, token or not; the mobile
  // BFF is region-blocked. That placeholder proxied "successfully", so the
  // real HLS fallback in serveMovie never ran and Cinemax played the notice
  // / download 402'd on dead segments. Filter it: placeholder-only means
  // streams:[] and callers fall through to HLS (vidnest/vidrock).
  const isPlaceholderStream=x=>/macdn\.aoneroom\.com\/other\//.test(x.url||'')||(!String(x.resolutions||x.resolution||'').match(/\d{3,4}/)&&(+x.duration||0)>0&&(+x.duration)<=30);
  // Mobile BFF (api6.aoneroom.com) signed identity v4.0.05.1217.03 /
  // 50020142 (APK com.community.oneroom, verified 2026-12-27). Unsigned
  // Kenya-IP request got 407 Signature invalid; signed datacenter request
  // gets 403 region (signature passes, region after) — so this only yields
  // streams on a Kenya/residential IP host (Termux/VPS), Vercel falls
  // through to h5/HLS. x-tr-signature: ts|2|base64(HMAC-MD5(canonical)),
  // canonical METHOD\naccept\ncontent-type\ncontent-length\nts\nbodyMD5\n
  // path?sorted_query. X-Client-Token: ts,md5(reversed ts).
  const MB_VER='4.0.05.1217.03',MB_CODE=50020142,MB_SECRET='76iRl07s0xSN9jqmEWAt79EBJZulIQIsV64FZr2O';
  function mbMobileHeaders(url,method='GET',body='',token=''){
   const ts=Date.now(),u=new URL(url);
   const q=[...u.searchParams.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
   const resource=u.pathname+(q.length?'?'+q.map(([k,v])=>k+'='+v).join('&'):'');
   const canon=[method,'application/json','application/json;charset=UTF-8',body?String(Buffer.byteLength(body)):'',String(ts),body?bcrypto.createHash('md5').update(body).digest('hex'):'',resource].join('\n');
   const sign=bcrypto.createHmac('md5',Buffer.from(MB_SECRET,'base64')).update(canon).digest('base64');
   const info={package_name:'com.community.oneroom',version_name:MB_VER,version_code:MB_CODE,os:'android',os_version:'14',install_ch:'ps',device_id:global.__mbDevice||(global.__mbDevice=bcrypto.randomBytes(16).toString('hex')),install_store:'ps',gaid:global.__mbGaid||(global.__mbGaid=bcrypto.randomUUID()),brand:'Redmi',model:'23078RKD5C',system_language:'en',net:'NETWORK_WIFI',region:'KE',timezone:'Africa/Nairobi',sp_code:'63902','X-Play-Mode':'2'};
   return{'user-agent':`com.community.oneroom/${MB_CODE} (Linux; U; Android 14; en_US; 23078RKD5C; Build/UQ1A.240105.004; Cronet/135.0.7012.3)`,accept:'application/json','content-type':'application/json;charset=UTF-8','x-m-version':MB_VER,referer:u.origin+'/','x-sign-version':'2.0','x-client-token':`${ts},${bcrypto.createHash('md5').update(String(ts).split('').reverse().join('')).digest('hex')}`,'x-client-info':JSON.stringify(info),'x-client-status':'0','x-play-mode':'2','x-client-build':String(MB_CODE),'x-client-vpn':'0','x-family-mode':'0','x-idle-data':'0','x-lab-info':'','x-real-ch':'ps','x-country':'KE','x-language':'en','x-model':'23078RKD5C','x-tr-region':'KE','x-tr-devtype':'phone','x-geo':'KE',appid:'4U01pxRu278GqCZKY9',region:'KE',lang:'en',os:'android','x-timestamp':String(ts),'x-tr-signature':`${ts}|2|${sign}`,...(token?{authorization:'Bearer '+token,'x-user':JSON.stringify({token})}:{})};
  }
  async function mbVisitorToken(){
  if(global.__mbMobileToken)return global.__mbMobileToken;
  const url='https://api6.aoneroom.com/wefeed-mobile-bff/user-api/visitor-login',body='{}';
  const r=await fetch(url,{method:'POST',body,headers:mbMobileHeaders(url,'POST',body),signal:AbortSignal.timeout(10000)});
  const j=await r.json().catch(()=>({}));const xu=r.headers.get('x-user');
  const t=j.data?.token||j.data?.accessToken||(xu?JSON.parse(xu).token:'')||'';
  if(t)global.__mbMobileToken=t;return t;
 }
 async function mbMobilePlay(subject,se,ep){
   const host='https://api6.aoneroom.com';
   const q=new URLSearchParams({subjectId:subject.subjectId,host:'api6.aoneroom.com'});
   if(se)q.set('se',se);if(ep)q.set('ep',ep);
   const url=`${host}/wefeed-mobile-bff/subject-api/play-info/v2?${q}`;
   const token=await mbVisitorToken().catch(()=> '');
   const r=await fetch(url,{headers:mbMobileHeaders(url,'GET','',token),signal:AbortSignal.timeout(10000)});
   const j=await r.json().catch(()=>({}));
   if(!r.ok||(j.code!==undefined&&j.code!==0))throw new Error('mobile play-info HTTP '+r.status+' '+(j.message||''));
   const d=j.data||{};
   const raw=[...(d.streams||[]),...(d.streamList||[]),...(d.resources||[]),...(d.downloads||[])];
   const streams=[];
   for(const x of raw){
    let url2=x.url||x.resourceLink||x.downloadUrl||'';
    // signCookie may hide real DASH/HLS base (base64 after last |)
    const sc=String(x.signCookie||d.signCookie||'');
    if((!url2||isPlaceholderStream({...x,url:url2}))&&sc.includes('|')){
     try{const dec=Buffer.from(sc.split('|').pop(),'base64').toString();if(/^https?:\/\//.test(dec))url2=dec.replace(/\/?$/,'/')+'index.m3u8'}catch(e){}
    }
    if(!url2||x.vipLocked||isPlaceholderStream({...x,url:url2}))continue;
    const quality=String(x.resolutions||x.resolution||x.quality||'').match(/\d{3,4}/)?.[0]||'';
    streams.push({quality,format:/\.m3u8/.test(url2)?'HLS':(x.format||'MP4'),url:url2,size:x.size?+x.size:null,duration:x.duration||null,codec:x.codecName||x.codec||null,signCookie:sc||null});
   }
   streams.sort((a,b)=>+a.quality-+b.quality);
   if(!streams.length)throw new Error('mobile play-info: no real streams');
   return{streams,referer:host+'/',hasResource:true,source:'moviebox-mobile'};
  }
  const mbPlay=(subject,se,ep)=>cached(`mbplay:${subject.subjectId}:${se}:${ep}`,60000,()=>mbPlayRaw(subject,se,ep));
  async function mbPlayRaw(subject,se,ep){
   // Fresh mint, same method proven on Cinemax 2026-12-22: subject/play only
   // returns streams when Referer is the moviebox.ph videoPlayPage for this
   // title. h5-api.aoneroom.com + host=moviebox.ph + Bearer returns
   // hasResource:false / 0 streams, and the netfilm.world referer mints URLs
   // the CDN rejects. No token/cookie needed on the mint hosts.
   try{return await mbMobilePlay(subject,se,ep)}catch(e){/* region/signature: fall through to h5 */}
   const attempts=[[se,ep]];if(se||ep)attempts.push([0,0]);let sawPlaceholder=false;
   for(const [aSe,aEp] of attempts){
    for(const host of ['https://moviebox.ph','https://movie-box.co']){
     for(const path of ['/wefeed-h5api-bff/subject/play','/wefeed-h5api-bff/subject/download']){
      try{
       const referer=`${host}/spa/videoPlayPage/movies/${subject.detailPath}?id=${subject.subjectId}&detailSe=${aSe}&detailEp=${aEp}&lang=en`;
       const q=new URLSearchParams({subjectId:subject.subjectId,se:aSe,ep:aEp,detailPath:subject.detailPath,_:Date.now()});
       const up=await fetch(`${host}${path}?${q}`,{headers:{accept:'application/json','x-client-info':'{"timezone":"Africa/Nairobi"}','x-request-lang':'en',referer},signal:AbortSignal.timeout(12000)});
       const j=await up.json().catch(()=>({}));
       const raw=[...(j.data?.streams||[]),...(j.data?.downloads||[])];
       const seen=new Set();const streams=[];
       for(const x of raw){
        if(!x.url||x.vipLocked||seen.has(x.url))continue;seen.add(x.url);
        if(isPlaceholderStream(x)){sawPlaceholder=true;continue}
        const quality=String(x.resolutions||x.resolution||'').match(/\d{3,4}/)?.[0]||'';
        streams.push({quality,format:x.format||'MP4',url:x.url,size:x.size?+x.size:null,duration:x.duration||null,codec:x.codecName||null});
       }
       streams.sort((a,b)=>+a.quality-+b.quality);
       if(streams.length)return{streams,referer,hasResource:j.data?.hasResource!==false};
      }catch(e){}
     }
    }
   }
   if(sawPlaceholder)return{streams:[],placeholder:true,referer:'https://moviebox.ph/',hasResource:false};
   throw new Error('No playable streams on MovieBox for this title/episode');
  }
  function pickStream(streams,quality){
   if(quality){const exact=streams.find(s=>s.quality===String(quality));if(exact)return exact}
   return streams.filter(s=>+s.quality<=720).pop()||streams[streams.length-1];
  }
  async function resolveMovie(type,id,season,episode,params){
   const meta=await tmdbMeta(type,id,params.get('title'),params.get('year'));
   const subject=await matchSubject(meta,season);
   const se=type==='tv'?+(season||1):0,ep=type==='tv'?+(episode||1):0;
   const play=await mbPlay(subject,se,ep);
   const name=safeName(meta.title)+(type==='tv'?` S${String(se).padStart(2,'0')}E${String(ep).padStart(2,'0')}`:'')+'.mp4';
   return{meta,subject:mbItem(subject),se,ep,name,type,tmdbId:id,...play};
  }
  const isVideoSeg=b=>b&&b.length>100&&(b[0]===0x47||['ftyp','styp','moof','mdat'].includes(b.subarray(4,8).toString())||tsOffset(b)>=0);
  // Some providers prepend a fake image header to TS segments; find the
  // 0x47 sync repeating every 188 bytes and strip the disguise prefix.
  function tsOffset(b){if(!b||b.length<400)return -1;for(let i=0;i<Math.min(2048,b.length-376);i++){if(b[i]===0x47&&b[i+188]===0x47&&b[i+376]===0x47)return i}return -1}
  const stripSeg=b=>{const o=tsOffset(b);return o>0?b.subarray(o):b};
  async function probeSegs(segs,hdrs){
   // seg0 alone lied before (real seg0, placeholder seg1+): require 0,1,2 real.
   return Promise.all([0,1,2].map(async i=>{
    const r=await fetch(segs[i],{headers:hdrs,signal:AbortSignal.timeout(10000)});
    if(!r.ok)throw new Error('seg'+i+' HTTP '+r.status);
    const b=stripSeg(Buffer.from(await r.arrayBuffer()));
    if(!isVideoSeg(b))throw new Error('seg'+i+' not video ('+b.length+'B)');
    return b;
   }));
  }
  function pickVariant(pl,plUrl,quality){
   const lines=pl.split('\n');const vars=[];
   for(let i=0;i<lines.length;i++){if(lines[i].startsWith('#EXT-X-STREAM-INF')){const hh=+(lines[i].match(/RESOLUTION=\d+x(\d+)/)?.[1]||0);let uri='';for(let j=i+1;j<lines.length;j++){const t=lines[j].trim();if(t&&!t.startsWith('#')){uri=t;break}}if(uri)vars.push({hh,uri})}}
   if(!vars.length)throw new Error('no variant');
   const cap=quality?Math.max(+quality,480):720;
   const under=vars.filter(v=>v.hh&&v.hh<=cap).sort((a,b)=>b.hh-a.hh)[0];
   const pick=under||vars.slice().sort((a,b)=>(a.hh||9999)-(b.hh||9999))[0];
   return new URL(pick.uri,plUrl).href;
  }
 async function vidrockSegments(r,quality){
   const apiUrl=r.type==='tv'?`https://vidrock.net/api/tv/${r.tmdbId}/${r.se}/${r.ep}`:`https://vidrock.net/api/movie/${r.tmdbId}`;
   const api=await getJson(apiUrl,{timeout:8000});
   const KEY=Buffer.from('7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f','hex');
   const dec=x=>{const e=Buffer.from(x,'base64url');const d=bcrypto.createDecipheriv('aes-256-gcm',KEY,e.subarray(0,12));d.setAuthTag(e.subarray(e.length-16));return Buffer.concat([d.update(e.subarray(12,e.length-16)),d.final()]).toString('utf8')};
   const order=(quality&&+quality<=480)?['Elara','Lyra','Nova','Astra','Atlas']:['Lyra','Elara','Nova','Astra','Atlas'];
   const entries=Object.entries(api).filter(([,v])=>v&&v.url).sort((a,b)=>(order.indexOf(a[0])<0?99:order.indexOf(a[0]))-(order.indexOf(b[0])<0?99:order.indexOf(b[0]))).slice(0,6);
   if(!entries.length)throw new Error('vidrock: no sources');
   const tryServer=async([name,v])=>{
     const plUrl=dec(v.url);if(!plUrl.includes('.m3u8'))throw new Error('not hls');
     const hdrs={'user-agent':UA,origin:'https://vidrock.net',referer:'https://vidrock.net/'};
     let base=plUrl;
     let pl=await (await fetch(plUrl,{headers:hdrs,signal:AbortSignal.timeout(6000)})).text();
     if(!pl.includes('#EXTM3U'))throw new Error('not playlist');
     if(pl.includes('#EXT-X-STREAM-INF')){base=pickVariant(pl,plUrl,quality);pl=await (await fetch(base,{headers:hdrs,signal:AbortSignal.timeout(6000)})).text();if(!pl.includes('#EXTM3U'))throw new Error('not variant playlist')}
     if(pl.includes('#EXT-X-KEY'))throw new Error('encrypted playlist');
     const segs=pl.split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).map(x=>new URL(x,base).href);
     const durs=[...pl.matchAll(/#EXTINF:([0-9.]+)/g)].map(m=>+m[1]);
     if(segs.length<5)throw new Error('empty playlist');
     const probed=await probeSegs(segs,hdrs);
     return{segs,durs,embed:'https://vidrock.net/',server:name,headers:hdrs,firstSeg:probed[0]};
   };
   // Race servers: sequential tries let one hanging server eat the whole
   // budget (Wednesday S2E2 download timed out at 25s this way).
   return Promise.any(entries.map(tryServer));
  }

 async function vidnestSegments(r,quality){
  // VidNest Beta (flixhq): verified 2026-12-22 serving real fMP4 segments
  // from datacenter IPs while vidrock (empty sources) and videm (403) are
  // dead. API response is AES-GCM encrypted with a public client secret.
  const SECRET="K3p8vQ2mX9rL5wZ0fN7bG1sH4tJ6dC9_y8S3wM1nQ5pL2";
  const hdrs={'user-agent':UA,referer:'https://vidnest.fun/',origin:'https://vidnest.fun'};
  const path=r.type==='tv'?`tv/${r.tmdbId}/${r.se}/${r.ep}`:`movie/${r.tmdbId}`;
  let lastErr=null;
  for(let attempt=0;attempt<2;attempt++){
   try{
    const api=await fetch(`https://promox.vidnest.fun/flixhq/${path}?_n=`+bcrypto.randomBytes(16).toString('base64url'),{headers:hdrs,signal:AbortSignal.timeout(15000)});
    if(!api.ok)throw new Error('vidnest api HTTP '+api.status);
    const j=await api.json();
    let dec=j;
    if(j&&j.v===2&&j.d){
     const key=bcrypto.createHash('sha256').update(`${j.n}|${SECRET}`).digest();
     const raw=Buffer.from(j.d,'base64url');
     const d=bcrypto.createDecipheriv('aes-256-gcm',key,raw.subarray(0,12));d.setAuthTag(raw.subarray(raw.length-16));
     dec=JSON.parse(Buffer.concat([d.update(raw.subarray(12,raw.length-16)),d.final()]).toString('utf8'));
    }
    if(!dec||!dec.url)throw new Error('vidnest: no url');
    let base=dec.url;
    let pl=await (await fetch(base,{headers:hdrs,signal:AbortSignal.timeout(10000)})).text();
    if(!pl.includes('#EXTM3U'))throw new Error('vidnest: not playlist');
    if(pl.includes('#EXT-X-STREAM-INF')){base=pickVariant(pl,base,quality);pl=await (await fetch(base,{headers:hdrs,signal:AbortSignal.timeout(10000)})).text();if(!pl.includes('#EXTM3U'))throw new Error('vidnest: not variant playlist')}
    if(pl.includes('#EXT-X-KEY'))throw new Error('vidnest: encrypted playlist');
    const mapUri=(pl.match(/#EXT-X-MAP:URI="([^"]+)"/)||[])[1];
    const init=mapUri?new URL(mapUri,base).href:null;
    const segs=pl.split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).map(x=>new URL(x,base).href);
    const durs=[...pl.matchAll(/#EXTINF:([0-9.]+)/g)].map(m=>+m[1]);
    if(segs.length<5)throw new Error('vidnest: empty playlist');
    const probed=await probeSegs(segs,hdrs);
    if(init){
     const ir=await fetch(init,{headers:hdrs,signal:AbortSignal.timeout(15000)});
     if(!ir.ok)throw new Error('vidnest init HTTP '+ir.status);
     const ib=Buffer.from(await ir.arrayBuffer());
     if(!isVideoSeg(ib))throw new Error('vidnest init not video');
    }
    return{segs,durs,init,embed:'https://vidnest.fun/',server:'vidnest-beta',headers:hdrs,firstSeg:probed[0]};
   }catch(e){lastErr=e}
  }
  throw lastErr||new Error('vidnest unavailable');
 }
 async function hlsSegments(r,quality){
   const vn=vidnestSegments(r,quality);
   let fbP=null;const startFb=()=>fbP||(fbP=(async()=>{try{return await vidrockSegments(r,quality)}catch(e){return videmSegments(r,quality)}})());
   const delayedFb=new Promise((resolve,reject)=>{let done=false;vn.then(()=>{done=true},()=>{if(!done)startFb().then(resolve,reject)});setTimeout(()=>{if(!done)startFb().then(resolve,reject)},8000)});
   try{return await Promise.any([vn,delayedFb])}catch(e){throw new Error('HLS providers unavailable: '+(e.errors||[e]).map(x=>x&&x.message||x).join(' | '))}
  }
 async function videmSegments(r,quality){
   // Direct HLS provider (videm.buzz embed -> api.php play mint), same class of
   // source Casper remuxes. MovieBox CDN 429s datacenter IPs, this does not.
   const embed=r.type==='tv'?`https://videm.buzz/embed/tv/${r.tmdbId}/${r.se}/${r.ep}`:`https://videm.buzz/embed/movie/${r.tmdbId}`;
   const h=await (await fetch(embed,{headers:{'user-agent':UA,referer:'https://www.2embed.cc/'},signal:AbortSignal.timeout(10000)})).text();
   const m=h.match(/Q = (\{.*?\});/s);if(!m)throw new Error('HLS provider: no player data');
   const Q=JSON.parse(m[1]);const servers=(Q.ssr?.servers||[]).slice().sort((a,b)=>(/english/i.test(b.name||b.lang||'')?1:0)-(/english/i.test(a.name||a.lang||'')?1:0));
   let lastErr=null;
   for(const sv of servers){
    try{
     const pr=await fetch('https://videm.buzz/api.php?a=play&ref='+enc(sv.ref)+'&t='+enc(Q.t),{headers:{'user-agent':UA,referer:embed},signal:AbortSignal.timeout(12000)});
     const j=await pr.json();if(!j.url)throw new Error('mint '+(j.error||pr.status));
     const plUrl=new URL(j.url,'https://videm.buzz/').href;
     const hdrs={'user-agent':UA,referer:embed};
     let base=plUrl;
     let pl=await (await fetch(plUrl,{headers:hdrs,signal:AbortSignal.timeout(8000)})).text();
     if(!pl.includes('#EXTM3U'))throw new Error('HLS provider: not playlist');
     if(pl.includes('#EXT-X-STREAM-INF')){base=pickVariant(pl,plUrl,quality);pl=await (await fetch(base,{headers:hdrs,signal:AbortSignal.timeout(8000)})).text()}
     if(pl.includes('#EXT-X-KEY'))throw new Error('HLS provider: encrypted playlist');
     const segs=pl.split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).map(x=>new URL(x,base).href);
     const durs=[...pl.matchAll(/#EXTINF:([0-9.]+)/g)].map(m=>+m[1]);
     if(segs.length<5)throw new Error('HLS provider: empty playlist');
     const probed=await probeSegs(segs,hdrs);
     return{segs,durs,embed,server:sv.name,headers:hdrs,firstSeg:probed[0]};
    }catch(e){lastErr=e}
   }
   throw lastErr||new Error('HLS provider unavailable');
  }
 async function serveHls(res,r,inline,range,quality,resolved){
   const {segs,init,embed,headers:segHeaders,firstSeg:preSeg,server}=resolved||await hlsSegments(r,quality);
   const segFetch=i=>fetch(segs[i],{headers:segHeaders||{'user-agent':UA,referer:embed},signal:AbortSignal.timeout(30000)}).then(async x=>{if(!x.ok)throw new Error('segment HTTP '+x.status);return stripSeg(Buffer.from(await x.arrayBuffer()))});
   let firstSeg=preSeg||await segFetch(0);if(!isVideoSeg(firstSeg))throw new Error('segment not video');
   // fMP4 download/play concat needs the EXT-X-MAP init segment first.
   if(init){const ir=await fetch(init,{headers:segHeaders||{'user-agent':UA,referer:embed},signal:AbortSignal.timeout(15000)});if(ir.ok){const ib=Buffer.from(await ir.arrayBuffer());if(isVideoSeg(ib))firstSeg=Buffer.concat([ib,firstSeg])}}
   let start=0,end=Infinity;
   const rm=range&&String(range).match(/bytes=(\d+)-(\d*)/);
   if(rm){start=+rm[1];if(rm[2])end=+rm[2]}
   res.writeHead(rm?206:200,{'content-type':'video/mp4','cache-control':'private, no-store','accept-ranges':'bytes','access-control-allow-origin':'*','x-bera-source':'hls-proxy','x-bera-server':String(server||''),'content-disposition':`${inline?'inline':'attachment'}; filename="${r.name.replace(/[^\x20-\x7e]/g,'')}"; filename*=UTF-8''${enc(r.name)}`,...(rm?{'content-range':`bytes ${start}-${end===Infinity?start:end}/*`}:{}),...(end!==Infinity?{'content-length':String(end-start+1)}:{})});
   // Parallel segment prefetch (window 8), ordered writes, Range skip/limit
   let pos=0,idx=0;const inflight=new Map();
   const launch=i=>{if(i<segs.length&&!inflight.has(i))inflight.set(i,i===0?Promise.resolve(firstSeg):segFetch(i).catch(e=>({__err:e})))};
   for(let i=0;i<16;i++)launch(i);
   while(idx<segs.length&&pos<=end){
    const buf=await inflight.get(idx);inflight.delete(idx);launch(idx+16);idx++;if(buf&&buf.__err)throw buf.__err;
    const segStart=pos;pos+=buf.length;
    if(pos<=start)continue;
    let chunk=buf;
    if(segStart<start)chunk=chunk.subarray(start-segStart);
    if(segStart+buf.length>end+1)chunk=chunk.subarray(0,Math.max(0,end+1-Math.max(segStart,start)));
    if(chunk.length&&!res.write(chunk))await new Promise(r2=>res.once('drain',r2));
   }
   return res.end();
  }
 async function serveMovie(res,r,quality,inline,range){
   if(NO_MEDIA_PROXY)return json(res,503,{error:'direct movie proxy disabled on this host - use the HLS playlist route (/api/movies/hls/...), segments serve via '+(SEG_BASE||'seg worker')});
   // Proxy through Vercel, never redirect: signed MovieBox CDN URLs 429 on the
   // phone (IP/header sensitive) and a netfilm Referer triggers CDN 426.
   // Pre-resolve HLS in parallel: the CDN probe used to waste 8s before the
   // HLS fallback even started, timing out subjectId downloads (Wed S2E2).
   const prepareHls=async()=>{
     if(r.tmdbId)return{cid:r.tmdbId,resolved:await hlsSegments(r,quality)};
     if(!r.title)throw new Error('no title for HLS lookup');
     const winKey=r.title+'|'+r.type+'|'+(r.se||0)+'|'+(r.ep||0);global.__hlsWin=global.__hlsWin||{};
     let cands=await tmdbCandidates(r.title,r.type);
     if(global.__hlsWin[winKey])cands=[global.__hlsWin[winKey],...cands.filter(x=>x!==global.__hlsWin[winKey])];
     const attempts=cands.slice(0,4).map(cid=>hlsSegments({...r,tmdbId:cid},quality).then(resolved=>({cid,resolved})));
     const winner=await Promise.any(attempts);global.__hlsWin[winKey]=winner.cid;
     return winner;
   };
   const hlsPromise=prepareHls();hlsPromise.catch(()=>{});
   const ordered=[...new Set([pickStream(r.streams,quality),...[...r.streams].sort((a,b)=>+a.quality-+b.quality)].filter(Boolean))];
   let lastErr=null;
   for(const s of ordered){
    try{return await proxyBinary(res,s.url,'video/mp4',r.name,{inline,range,timeout:8000,referer:'https://h5.aoneroom.com/',headers:{accept:'*/*'}})}
    catch(e){lastErr=e;if(res.headersSent)throw e;
     // CDN twin host sometimes serves when the minted host 429/404s.
     try{const alt=new URL(s.url);if(/bcdnx?w\./.test(alt.hostname)){alt.hostname=alt.hostname.includes('bcdnxw.')?alt.hostname.replace('bcdnxw.','bcdnw.'):alt.hostname.replace('bcdnw.','bcdnxw.');return await proxyBinary(res,alt.href,'video/mp4',r.name,{inline,range,timeout:8000,referer:'https://h5.aoneroom.com/',headers:{accept:'*/*'}})}}catch(e2){lastErr=e2;if(res.headersSent)throw e2}
    }
   }
   try{
     const winner=await hlsPromise;
     return await serveHls(res,{...r,tmdbId:winner.cid},inline,range,quality,winner.resolved);
   }catch(e){lastErr=e;if(res.headersSent)throw e}
   return json(res,502,{error:'Movie proxy fetch failed ('+String(lastErr&&lastErr.message||lastErr)+'), retry',filename:r.name});
  }
  // Proper HLS playlist for browser players (hls.js): the concatenated-TS
  // play route has no Content-Length and mpegts.js stalls/errors on it.
  // Playlist is key-gated like every /api/movies/* route; segment token
  // is a 30min capability (see hlsSegCap gate exemption); the
  // segment session (signed upstream URLs + headers) lives in Postgres KV
  // so playlist and segment requests can land on different instances.
  async function serveHlsPlaylist(res,r,quality){
   const resolved=await (async()=>{
     if(r.tmdbId)return{...(await hlsSegments(r,quality)),cid:r.tmdbId};
     if(!r.title)throw new Error('no title for HLS lookup');
     const winKey=r.title+'|'+r.type+'|'+(r.se||0)+'|'+(r.ep||0);global.__hlsWin=global.__hlsWin||{};
     let cands=await tmdbCandidates(r.title,r.type);
     if(global.__hlsWin[winKey])cands=[global.__hlsWin[winKey],...cands.filter(x=>x!==global.__hlsWin[winKey])];
     let winner;try{winner=await Promise.any(cands.slice(0,4).map(cid=>hlsSegments({...r,tmdbId:cid},quality).then(x=>({cid,x}))))}catch(e){throw new Error('HLS providers unavailable for '+r.title+': '+((e.errors||[e]).map(x=>x&&x.message||x).join(' | ')||'no candidates'))}
     global.__hlsWin[winKey]=winner.cid;return{...winner.x,cid:winner.cid};
   })();
   const token=makeSegToken(r,quality,resolved.cid,!!resolved.init);
   const durs=resolved.durs&&resolved.durs.length===resolved.segs.length?resolved.durs:resolved.segs.map(()=>10);
   await blobPutJson('hls/'+token+'.json',{segs:resolved.segs,init:resolved.init||null,headers:resolved.headers||{},exp:Date.now()+1800000});
   const target=Math.ceil(Math.max(...durs,1));
   const contentId=bcrypto.createHash('sha256').update([r.title||r.name||'',r.type||'',r.se||0,r.ep||0,quality||'',resolved.server||'',resolved.segs.length].join('|')).digest('hex').slice(0,32);
   const segAt=(idx,up)=>segDirectUrl(token,idx,contentId,up,resolved.headers);
   let pl='#EXTM3U\n#EXT-X-VERSION:'+(resolved.init?'6':'3')+'\n#EXT-X-TARGETDURATION:'+target+'\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n'+(resolved.init?'#EXT-X-MAP:URI="'+segAt('init',resolved.init)+'"\n':'');
   resolved.segs.forEach((up,i)=>{pl+='#EXTINF:'+durs[i].toFixed(3)+',\n'+segAt(i,up)+'\n'});
   pl+='#EXT-X-ENDLIST\n';
   if(SEG_BASE){fetch(segAt(0,resolved.segs[0])).catch(()=>{});if(resolved.init)fetch(segAt('init',resolved.init)).catch(()=>{})}
   res.writeHead(200,{'content-type':'application/vnd.apple.mpegurl','cache-control':'private, no-store','access-control-allow-origin':'*','x-bera-source':'hls-playlist','x-bera-server':String(resolved.server||'')});
   return res.end(pl);
  }
  async function serveHlsSeg(res,token,idx){
   // SEG_BASE instance also serves segments: playlist session lives in THIS
   // DB, and seg Worker caches by contentId/index, so origin bandwidth is
   // once per segment. 410 here made playback depend solely on the Termux
   // seg-origin phone process; when it died every segment 502'd (2026-12-27).
   // Point seg Worker ORIGIN at this API (api.beratech.loc.cc), seg-origin fallback.
   let sess=segSessCache.get(token);
   if(!sess||Date.now()>sess.exp)sess=await blobGetJson('hls/'+token+'.json').catch(()=>null);
   if((!sess||!sess.segs)&&parseSegToken(token)){
     // Cross-host: playlist DB != seg-origin DB. Re-resolve from token.
     const pt=parseSegToken(token);
     const rkey=[pt.type,pt.tmdbId,pt.se,pt.ep,pt.quality].join('|');
     try{
       // Dedupe: player fires init+seg0..N concurrently; without this each
       // request re-resolves upstream and stampedes a phone/VPS origin
       // past Cloudflare's ~120s 502 (Witcher 2026-12-27).
       if(!segResolveInflight.has(rkey)){
         segResolveInflight.set(rkey,(async()=>{
           const rr={title:'',type:pt.type,se:pt.se,ep:pt.ep,tmdbId:pt.tmdbId};const resolved=pt.hasInit?await vidnestSegments(rr,pt.quality):await hlsSegments(rr,pt.quality);
           const sess2={segs:resolved.segs,init:resolved.init||null,headers:resolved.headers||{},exp:Date.now()+1800000};
           segSessCache.set(rkey,sess2);
           if(segSessCache.size>20)segSessCache.delete(segSessCache.keys().next().value);
           return sess2;
         })().finally(()=>segResolveInflight.delete(rkey)));
       }
       sess=await segResolveInflight.get(rkey);
       segSessCache.set(token,sess);
     }catch(e){return json(res,502,{error:'segment resolve failed: '+e.message})}
   }
   if(!sess||!sess.segs||Date.now()>sess.exp||(idx<0?!sess.init:!sess.segs[idx]))return json(res,404,{error:'HLS session expired - reload the playlist'});
   let buf=null,lastErr='';
   for(let attempt=0;attempt<3&&!buf;attempt++){
    try{
     const up=await fetch(idx<0?sess.init:sess.segs[idx],{headers:sess.headers||{'user-agent':UA},signal:AbortSignal.timeout(20000)});
     if(!up.ok){lastErr='segment HTTP '+up.status;continue}
     const b=stripSeg(Buffer.from(await up.arrayBuffer()));
     if(isVideoSeg(b))buf=b;else lastErr='segment not video ('+b.length+'B)';
    }catch(e){lastErr=e.message}
   }
   if(!buf)return json(res,502,{error:lastErr||'segment unavailable'});
   res.writeHead(200,{'content-type':buf[0]===0x47?'video/mp2t':'video/mp4','content-length':String(buf.length),'cache-control':'public, max-age=86400, s-maxage=86400, immutable','access-control-allow-origin':'*'});
   return res.end(buf);
  }
 async function resolveSubject(id,slug){
   const det=await mbReq(slug?'/detail?detailPath='+enc(slug):'/detail?subjectId='+enc(id));
   const subj=det?.subject||det;
   if(!subj||!subj.subjectId)throw new Error('subject not found');
   return subj;
  }
  if(p.startsWith('/api/movies/')){
   const sub=p.slice(12),page=u.searchParams.get('page')||'1';
   if(sub==='search'||sub==='tmdb/search'){const kw=u.searchParams.get('q')||u.searchParams.get('keyword')||'';if(!kw)return json(res,400,{error:'q required'});const d=await mbSearch(kw,page,24);return json(res,200,{source:'moviebox-direct',query:kw,total:d?.pager?.totalCount??null,results:mbItems(d),note:'Use subjectId with /api/movies/download/:subjectId, or TMDB id routes /api/movies/download/movie/:tmdbId and /api/movies/download/tv/:tmdbId/:season/:episode'})}
   if(sub==='suggest'){const d=await mbReq('/subject/search-suggest',{method:'POST',body:JSON.stringify({keyword:q,perPage:10})});const items=(d?.items||d?.list||[]).map(x=>x.subject?.title||x.word||x.title||x.keyword).filter(Boolean);return json(res,200,{source:'moviebox-direct',query:q,suggestions:[...new Set(items)]})}
   if(sub==='discover'){
    const type=u.searchParams.get('type')==='tv'?'tv':'movie';
    const prov=u.searchParams.get('provider')||'';
    const PROVIDERS={'8':'Netflix','9':'Amazon Prime Video','337':'Disney Plus','350':'Apple TV+','15':'Hulu','1899':'HBO Max','2303':'Paramount Plus','2616':'Paramount Plus','386':'Peacock Premium','283':'Crunchyroll','43':'Starz','526':'AMC+','34':'MGM Plus','520':'Discovery+','99':'Shudder','151':'BritBox','258':'Criterion Channel','11':'MUBI','188':'YouTube Premium','207':'The Roku Channel','73':'Tubi TV','300':'Pluto TV'};
    const provName=PROVIDERS[String(prov).split('|')[0]]||'';
    // Real TMDB discover when a key is configured
    await loadCredSettings();
    if(cred('tmdbApiKey')&&prov){
     const d=await getJson(`https://api.themoviedb.org/3/discover/${type}?api_key=${enc(cred('tmdbApiKey'))}&with_watch_providers=${enc(prov)}&watch_region=${enc(u.searchParams.get('region')||'KE')}&page=${enc(page)}&sort_by=popularity.desc`);
     return json(res,200,{source:'tmdb-discover',type,provider:provName||prov,providerId:prov,page:+page,totalPages:d.total_pages,totalResults:d.total_results,results:(d.results||[]).map(x=>({id:x.id,tmdbId:x.id,title:x.title||x.name,type,year:(x.release_date||x.first_air_date||'').slice(0,4)||null,rating:x.vote_average,cover:x.poster_path?'https://image.tmdb.org/t/p/w500'+x.poster_path:null,description:x.overview||''}))});
    }
    if(provName){
     // No TMDB key: real per-provider catalogue via MovieBox provider search,
     // type-filtered. Each provider returns its own distinct rows.
     const kw=type==='tv'?provName+' series':provName;
     const pages=await Promise.all([1,2,3].map(pg=>mbSearch(kw,pg,24).catch(()=>null)));
     const d=pages[0];
     const want=type==='tv'?2:1;
     const seenP=new Set();
     const results=pages.flatMap(x=>mbItems(x)).filter(x=>x.subjectType===want&&!seenP.has(x.subjectId)&&(seenP.add(x.subjectId),true)).slice(0,50);
     return json(res,200,{source:'moviebox-provider-search',type,provider:provName,providerId:prov,page:+page,total:d?.pager?.totalCount??null,count:results.length,results,note:'Provider catalogue rows; set TMDB_API_KEY for TMDB watch-provider discover'});
    }
    const home=await mbHome();const rows=[];
    for(const op of home?.operatingList||[]){const items=(op.subjects||op.list||op.items||[]).map(mbItem).filter(x=>x.type===type);if(items.length)rows.push(...items)}
    const seen=new Set();const uniq=rows.filter(x=>!seen.has(x.subjectId)&&(seen.add(x.subjectId),true));
    return json(res,200,{source:'moviebox-direct',type,page:+page,results:uniq.slice(0,50)});
   }
   if(sub==='home'||sub==='trending'||sub==='hot'||sub==='top10'||sub==='list'||sub==='series'){
    const home=await mbHome();const rows=[];
    for(const op of home?.operatingList||[]){const items=(op.subjects||op.list||op.items||[]).map(mbItem);if(items.length)rows.push({title:op.title||op.name||'Row',items})}
    const flat=rows.flatMap(r=>r.items);const seen=new Set();const uniq=flat.filter(x=>!seen.has(x.subjectId)&&(seen.add(x.subjectId),true));
    if(sub==='top10')return json(res,200,{source:'moviebox-direct',results:uniq.slice(0,10)});
    if(sub==='home')return json(res,200,{source:'moviebox-direct',rows});
    if(sub==='series')return json(res,200,{source:'moviebox-direct',results:uniq.filter(x=>x.type==='tv').slice(0,50)});
    if(sub==='list')return json(res,200,{source:'moviebox-direct',results:uniq.filter(x=>x.type==='movie').slice(0,50)});
    return json(res,200,{source:'moviebox-direct',results:uniq.slice(0,50)});
   }
   if(sub==='status')return json(res,200,{source:'moviebox-direct',status:'ok',upstream:'h5-api.aoneroom.com'});
   if(sub==='genres')return json(res,200,{source:'static',genres:['Action','Adventure','Animation','Comedy','Crime','Documentary','Drama','Family','Fantasy','Horror','Mystery','Romance','Sci-Fi','Thriller','War','Western']});
   if(sub==='providers')return json(res,200,{source:'static',count:21,providers:[[8,'Netflix'],[9,'Amazon Prime Video'],[337,'Disney Plus'],[350,'Apple TV+'],[15,'Hulu'],[1899,'HBO Max'],['2303|2616','Paramount Plus'],[386,'Peacock Premium'],[283,'Crunchyroll'],[43,'Starz'],[526,'AMC+'],[34,'MGM Plus'],[520,'Discovery+'],[99,'Shudder'],[151,'BritBox'],[258,'Criterion Channel'],[11,'MUBI'],[188,'YouTube Premium'],[207,'The Roku Channel'],[73,'Tubi TV'],[300,'Pluto TV']].map(([id,name])=>({id,name,discover:`/api/movies/discover?type=${u.searchParams.get('type')==='tv'?'tv':'movie'}&provider=${id}&page=1`}))});
   if(sub==='bulletin')return json(res,200,{source:'bera',items:[{title:'Bera API Movies: direct MovieBox, no third-party proxy'}]});
   if(sub==='lists'||/^lists\/[\w-]+$/.test(sub)){const home=await mbHome();const rows=(home?.operatingList||[]).map(op=>({title:op.title||op.name,slug:normT(op.title||op.name||'').replace(/ /g,'-'),items:(op.subjects||[]).map(mbItem)})).filter(r=>r.items.length);
    if(sub==='lists')return json(res,200,{source:'moviebox-direct',lists:rows.map(({title,slug,items})=>({title,slug,count:items.length}))});
    const slug=sub.slice(6);const row=rows.find(r=>r.slug===slug)||rows[0];return json(res,200,{source:'moviebox-direct',...row})}
   if(sub==='detail'){const id=u.searchParams.get('subjectId')||u.searchParams.get('id');const slug=u.searchParams.get('detailPath');if(!slug&&!id)return json(res,400,{error:'detailPath or subjectId required'});
    const subj=await resolveSubject(id,slug);
    const det=await mbReq('/detail?detailPath='+enc(subj.detailPath));
    return json(res,200,{source:'moviebox-direct',subject:mbItem(subj),result:det,download:`/api/movies/download/${subj.subjectId}?season=1&episode=1&quality=360`})}
   if(sub==='stream'||sub==='download-links'){const id=u.searchParams.get('subjectId')||u.searchParams.get('id');const slug=u.searchParams.get('detailPath');
    if(!id&&!slug)return json(res,400,{error:'subjectId required (from search), season/episode/quality optional'});
    const subj=await resolveSubject(id,slug);const isTv=subj.subjectType===2;
    const se=+(u.searchParams.get('season')||(isTv?1:0)),ep=+(u.searchParams.get('episode')||(isTv?1:0));
    const play=await mbPlay(subj,se,ep);
    return json(res,200,{source:'moviebox-direct',subject:mbItem(subj),season:se,episode:ep,streams:play.streams,...(play.placeholder?{placeholder:true,note:'MovieBox returned only its upgrade-notice placeholder; use the HLS playlist route for real playback'}:{}),hls:`/api/movies/hls/${subj.subjectId}?season=${se}&episode=${ep}&quality=${u.searchParams.get('quality')||360}`,download:`/api/movies/download/${subj.subjectId}?season=${se}&episode=${ep}&quality=${u.searchParams.get('quality')||360}`})}
   const tab=sub.match(/^(movie|tv|anime|kids|nollywood|kdrama)$/);
   if(tab){const kw={movie:'movie',tv:'series',anime:'anime',kids:'kids',nollywood:'nollywood',kdrama:'korean drama'}[tab[1]];const d=await mbSearch(kw,page,24);return json(res,200,{source:'moviebox-direct',category:tab[1],results:mbItems(d)})}
   if(sub==='drama'||sub==='drama/search'){const d=await mbSearch(q||'short drama',page,24);return json(res,200,{source:'moviebox-direct',results:mbItems(d)})}
   if(sub==='sports'||sub==='sports/leagues')return json(res,200,{source:'bera-sports',note:'Sports moved to /api/sports (same key covers Movies + Sports)',docs:'/api/sports',live:'/api/sports/live',leagues:'/api/sports/leagues'});
   const stm=sub.match(/^stream\/(movie|tv)\/(\d+)(?:\/(\d+)\/(\d+))?$/);
   if(stm){const r=await resolveMovie(stm[1],stm[2],stm[3],stm[4],u.searchParams);return json(res,200,{source:'moviebox-direct',title:r.meta.title,year:r.meta.year,tmdbId:stm[2],type:stm[1],season:r.se||undefined,episode:r.ep||undefined,subject:r.subject,filename:r.name,streams:r.streams})}
   const playtv=sub.match(/^play\/tv\/(\d+)\/(\d+)\/(\d+)$/);
   if(playtv){const r=await resolveMovie('tv',playtv[1],playtv[2],playtv[3],u.searchParams);return await serveMovie(res,r,u.searchParams.get('quality'),true,req.headers.range)}
   const dlm=sub.match(/^download\/(movie|tv)\/(\d+)(?:\/(\d+)\/(\d+))?$/);
   if(dlm){const r=await resolveMovie(dlm[1],dlm[2],dlm[3],dlm[4],u.searchParams);return await serveMovie(res,r,u.searchParams.get('quality'),false,req.headers.range)}
   const play=sub.match(/^play\/(\d{1,14})$/);
   if(play){const r=await resolveMovie('movie',play[1],null,null,u.searchParams);return await serveMovie(res,r,u.searchParams.get('quality'),true,req.headers.range)}
   const hlsSeg=sub.match(/^hls-seg\/([a-f0-9]{36})\/(\d+|init)\.ts$/);
   if(hlsSeg)return await serveHlsSeg(res,hlsSeg[1],hlsSeg[2]==='init'?-1:+hlsSeg[2]);
   const hlsSub=sub.match(/^hls\/(\d{15,})$/);
   if(hlsSub){const subj=await resolveSubject(hlsSub[1],u.searchParams.get('detailPath'));
    const isTv=subj.subjectType===2;
    const se=+(u.searchParams.get('season')||(isTv?1:0)),ep=+(u.searchParams.get('episode')||(isTv?1:0));
    const cleanTitle=String(subj.title||'movie').replace(/\s+S\d+(-S?\d+)?$/i,'');
    return await serveHlsPlaylist(res,{streams:[],name:cleanTitle+'.mp4',title:cleanTitle,type:isTv?'tv':'movie',se,ep,tmdbId:u.searchParams.get('tmdbId')||undefined},u.searchParams.get('quality'))}
   const dlsub=sub.match(/^(download|play)\/(\d{15,})$/);
   if(dlsub){const subj=await resolveSubject(dlsub[2],u.searchParams.get('detailPath'));
    const isTv=subj.subjectType===2;
    const se=+(u.searchParams.get('season')||(isTv?1:0)),ep=+(u.searchParams.get('episode')||(isTv?1:0));
    const play2=await mbPlay(subj,se,ep);
    const cleanTitle=String(subj.title||'movie').replace(/\s+S\d+(-S?\d+)?$/i,'');
    const name=safeName(u.searchParams.get('title')||cleanTitle)+(se?` S${String(se).padStart(2,'0')}E${String(ep).padStart(2,'0')}`:'')+'.mp4';
    return await serveMovie(res,{streams:play2.streams,referer:play2.referer,name,title:cleanTitle,type:isTv?'tv':'movie',se,ep,tmdbId:u.searchParams.get('tmdbId')||undefined},u.searchParams.get('quality'),dlsub[1]==='play',req.headers.range)}
   const seasonM=sub.match(/^tv\/(\d+)\/season\/(\d+)$/);
   if(seasonM){const meta=await tmdbMeta('tv',seasonM[1],u.searchParams.get('title'),u.searchParams.get('year'));const subject=await matchSubject(meta,seasonM[2]);
    let det=null;try{det=await mbReq('/detail?detailPath='+enc(subject.detailPath))}catch(e){}
    return json(res,200,{source:'moviebox-direct',title:meta.title,season:+seasonM[2],subject:mbItem(subject),detail:det})}
   const ins=sub.match(/^insights\/(movie|tv)\/(\d+)$/);
   if(ins){const meta=await tmdbMeta(ins[1],ins[2],u.searchParams.get('title'),u.searchParams.get('year'));return json(res,200,{source:'wikidata',...meta})}
   const tm=sub.match(/^(movie|tv|person)\/(\d+)$/);
   if(tm){const meta=await tmdbMeta(tm[1],tm[2],u.searchParams.get('title'),u.searchParams.get('year'));
    let subject=null;if(tm[1]!=='person'){try{subject=mbItem(await matchSubject(meta,null))}catch(e){}}
    return json(res,200,{source:'wikidata+moviebox-direct',...meta,subject,download:tm[1]==='tv'?`/api/movies/download/tv/${tm[2]}/1/1`:tm[1]==='movie'?`/api/movies/download/movie/${tm[2]}`:undefined})}
  }

  return json(res,404,{error:'not found',docs:'/'});
 }catch(e){console.error('handler',p,e&&e.message);if(e&&e.statusCode===413)return json(res,413,{error:'request body too large'});const detail=/HLS|segment|vidrock|videm|playlist|variant|promises|no title/i.test(e&&e.message||'')?String(e.message).slice(0,300):undefined;return json(res,502,{error:'upstream or server error — retry',...(detail?{detail}:{})})}
}
if(require.main===module)http.createServer(handler).listen(process.env.PORT||8096,()=>{const d=gmailDiag();console.log('Bera API on '+(process.env.PORT||8096)+' email provider='+(emailProvider()||'none')+' gmailUser='+(d.userMasked||'unset')+' appPasswordLength='+d.appPasswordLength)});
module.exports=handler;module.exports.segUrl=segUrl;module.exports.segDirectUrl=segDirectUrl;module.exports.parseMpesaMessage=parseMpesaMessage;module.exports.receiptHash=receiptHash;module.exports.invoicePdf=invoicePdf;module.exports.invoiceHtml=invoiceHtml;module.exports.invoiceText=invoiceText;module.exports.invoiceNumber=invoiceNumber;
