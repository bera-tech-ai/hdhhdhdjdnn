const http=require('http'),fs=require('fs'),path=require('path');
let blob=null;try{if(process.env.BLOB_READ_WRITE_TOKEN)blob=require('@vercel/blob')}catch(e){}
const enc=encodeURIComponent,cache=new Map();
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
function json(res,code,obj){const b=JSON.stringify({provider:'BERA TECH',creator:'Bruce Bera',success:code<400,...obj},null,2);res.writeHead(code,{'content-type':'application/json','access-control-allow-origin':'*','cache-control':(code<400&&!res.__auth)?'public, s-maxage=300':'private, no-store','vary':'x-api-key, authorization','access-control-expose-headers':'x-ratelimit-plan,x-ratelimit-limit,x-ratelimit-remaining,x-ratelimit-used,x-bera-pricing'});res.end(b)}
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
async function streamAudio(req,res,id,download,title,artist){
 const fname=await fileName(id,title,artist);
 const key=`audio/${id}.mp3`;
 if(blob){try{const m=await blob.head(key);if(m?.url){const r=await fetch(m.url,{headers:req.headers.range?{range:req.headers.range}:{}});res.writeHead(r.status,{'content-type':'audio/mpeg','accept-ranges':'bytes','x-bera-cache':'blob','access-control-allow-origin':'*',...(r.headers.get('content-range')?{'content-range':r.headers.get('content-range')}:{}),...{'content-disposition':`${download?'attachment':'inline'}; filename="${fname}.mp3"; filename*=UTF-8''${enc(fname+'.mp3')}`}});for await(const ch of r.body)res.write(ch);return res.end()}}catch(e){}}
 // TubeAPI converter route (s4 measured fastest/working 2026-12-20), raced
 const urls=[`https://ytm.xcasper.tech/api/s4/${enc(id)}`,`https://ytv.xcasper.tech/api/s4/${enc(id)}`,`https://ytv.xcasper.tech/api/download/${enc(id)}?format=mp3&bitrate=128`];
 const tries=urls.map(u=>fetch(u,{headers:{'user-agent':UA},signal:AbortSignal.timeout(55000)}).then(r=>{if(!r.ok||!(r.headers.get('content-type')||'').includes('audio'))throw new Error('converter '+r.status);return r}));
 let r;try{r=await Promise.any(tries)}catch(e){return json(res,502,{error:'All converters failed, retry'})}
 res.writeHead(200,{'content-type':'audio/mpeg','accept-ranges':'bytes','x-bera-cache':'miss','access-control-allow-origin':'*',...{'content-disposition':`${download?'attachment':'inline'}; filename="${fname}.mp3"; filename*=UTF-8''${enc(fname+'.mp3')}`}});
 const chunks=[];for await(const ch of r.body){chunks.push(ch);res.write(ch)}res.end();
 if(blob){try{await blob.put(key,Buffer.concat(chunks),{access:'public',contentType:'audio/mpeg',addRandomSuffix:false,allowOverwrite:true})}catch(e){}}
}

const bcrypto=require('crypto');
async function getJson(url,opts={}){const r=await fetch(url,{headers:{'user-agent':UA,accept:'application/json',...(opts.headers||{})},signal:AbortSignal.timeout(opts.timeout||20000),method:opts.method||'GET',body:opts.body});const t=await r.text();let d;try{d=JSON.parse(t)}catch(e){d={raw:t.slice(0,500)}}if(!r.ok)throw new Error('upstream HTTP '+r.status+' '+String(d.error||d.message||'').slice(0,120));return d}
async function proxyBinary(res,url,ctype,filename,opts={}){const r=await fetch(url,{headers:{'user-agent':UA,...(opts.headers||{}),...(opts.referer?{referer:opts.referer}:{}),...(opts.range?{range:opts.range}:{})},signal:AbortSignal.timeout(opts.timeout||55000)});if(!r.ok&&r.status!==206)throw new Error('upstream HTTP '+r.status);res.writeHead(r.status===206?206:200,{'content-type':ctype||r.headers.get('content-type')||'application/octet-stream','access-control-allow-origin':'*','cache-control':'private, no-store','accept-ranges':'bytes',...(r.headers.get('content-length')?{'content-length':r.headers.get('content-length')}:{}),...(r.headers.get('content-range')?{'content-range':r.headers.get('content-range')}:{}),...(filename?{'content-disposition':`${opts.inline?'inline':'attachment'}; filename="${filename.replace(/[^\x20-\x7e]/g,'')}"; filename*=UTF-8''${enc(filename)}`}:{})});for await(const ch of r.body)res.write(ch);res.end()}
function stripTags(x){return String(x||'').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").trim()}

// ---- Bera API keys: short BERA-XXXXXX, PayHero M-Pesa, quota gate on /api/movies/* ----
// crypto already required above
const PLANS={
 starter:{id:'starter',name:'Starter',price:300,days:30,quotaPerDay:0,unlimited:true,label:'Unlimited requests for 30 days'},
 unlimited:{id:'unlimited',name:'Unlimited',price:1000,days:365,quotaPerDay:0,unlimited:true,label:'Unlimited requests for 365 days'}
};
// Internal only — never listed on /pricing or /api/keys/plans, never for sale.
const TEST_PLAN={id:'test',name:'Test key',price:0,days:365,quotaPerDay:50,unlimited:false,internal:true,label:'Test key · 50 requests/day per IP'};
const ALL_PLANS={...PLANS,test:TEST_PLAN};
function effectiveQuota(rec){const p=ALL_PLANS[rec&&rec.plan];return p?p.quotaPerDay:((rec&&rec.quotaPerDay)||0)}
function isRealPaidOrder(o){return !!(o&&PLANS[o.plan]&&/^BERA-(STARTER|UNLIMITED)-/.test(String(o.ref||''))&&(o.payhero===true||o.paid===true||o.paidAt))}
function orderKind(o){if(isRealPaidOrder(o))return 'paid';if(o&&(o.plan==='test'||/^TEST/.test(String(o.ref||''))))return 'test';return 'manual'}
const KEY_ALPHA='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const usage=new Map(),orders=new Map(),keyCache=new Map();
function newKey(){let s='';const b=bcrypto.randomBytes(6);for(let i=0;i<6;i++)s+=KEY_ALPHA[b[i]%KEY_ALPHA.length];return 'BERA-'+s}
function keyHash(k){return bcrypto.createHash('sha256').update(String(k).trim().toUpperCase()).digest('hex')}
async function blobGetJson(p){if(!blob)return null;try{const r=await blob.get(p,{access:'private',useCache:false});if(!r||!r.stream)return null;const t=await new Response(r.stream).text();return JSON.parse(t)}catch(e){console.error('blobGet',p,e.message);return null}}
async function blobPutJson(p,obj){if(!blob)throw new Error('key storage not connected');await blob.put(p,JSON.stringify(obj),{access:'private',contentType:'application/json',addRandomSuffix:false,allowOverwrite:true})}
async function issueKey(plan,phone,ref,opts={}){
 for(let i=0;i<5;i++){const key=opts.key||newKey(),h=keyHash(key);
  if(await blobGetJson('keys/'+h+'.json')){if(opts.key)throw new Error('key already exists');continue}
  const rec={key,plan,phone,ref,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+ALL_PLANS[plan].days*864e5).toISOString(),quotaPerDay:ALL_PLANS[plan].quotaPerDay,...(plan==='test'?{label:'Test key'}:{}),...(opts.paid?{}:{manual:true})};
  await blobPutJson('keys/'+h+'.json',rec);
  if(opts.paid)await blobPutJson('orders/'+ref+'.json',{ref,plan,phone,key,paid:true,payhero:true,amount:PLANS[plan].price,paidAt:rec.createdAt});
  else await blobPutJson('manual/'+ref+'.json',{ref,plan,phone,key,amount:0,kind:plan==='test'?'test':'manual',createdAt:rec.createdAt});
  return rec}
 throw new Error('could not issue key, retry')}
// The site test key lives only in server env BERA_TEST_KEY; its record (hash-named
// blob, plan 'test') is created on first use so it shows in admin and can be
// revoked there. A revoked record is never resurrected.
async function ensureTestKeyRecord(k){
 const env=String(process.env.BERA_TEST_KEY||'').trim().toUpperCase();
 if(!env||String(k||'').trim().toUpperCase()!==env)return null;
 let rec=await blobGetJson('keys/'+keyHash(env)+'.json');
 if(!rec){try{rec=await issueKey('test','TEST','TEST-KEY',{key:env})}catch(e){rec=await blobGetJson('keys/'+keyHash(env)+'.json')}}
 if(rec)keyCache.set(env,{t:Date.now(),v:rec});
 return rec}
async function lookupKeyOrTest(k){return (await lookupKey(k))||(await ensureTestKeyRecord(k))}
async function lookupKey(k){
 const key=String(k||'').trim().toUpperCase();if(!/^BERA-[A-Z2-9]{6}$/.test(key))return null;
 const c=keyCache.get(key);if(c&&Date.now()-c.t<60000)return c.v;
 const rec=await blobGetJson('keys/'+keyHash(key)+'.json');
 keyCache.set(key,{t:Date.now(),v:rec});return rec}
function today(){return new Date().toISOString().slice(0,10)}
function peekUsage(id){return usage.get(id+':'+today())||0}
function countUsage(id,quota){
 const k=id+':'+today(),n=(usage.get(k)||0)+1;usage.set(k,n);
 return{used:n,quota:quota||null,remaining:quota?Math.max(0,quota-n):null,ok:!quota||n<=quota}}
function payheroConfigured(){return !!(process.env.PAYHERO_USERNAME&&process.env.PAYHERO_PASSWORD&&process.env.PAYHERO_CHANNEL_ID)}
function payheroAuth(){return 'Basic '+Buffer.from(process.env.PAYHERO_USERNAME+':'+process.env.PAYHERO_PASSWORD).toString('base64')}
function normPhone(p){let s=String(p||'').replace(/\D/g,'');if(s.startsWith('0'))s='254'+s.slice(1);if(s.startsWith('7')||s.startsWith('1'))s='254'+s;return /^254[17]\d{8}$/.test(s)?s:null}
async function readBody(req){let b='';for await(const c of req)b+=c;try{return JSON.parse(b||'{}')}catch(e){return{}}}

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
  await blobPutJson('keys/'+keyHash(rec.key)+'.json',rec);keyCache.delete(rec.key);
 }else{
  rec=await issueKey(o.plan,o.phone,ref,{paid:true});
  if(o.userId){rec.userId=o.userId;await blobPutJson('keys/'+keyHash(rec.key)+'.json',rec);
   const bu=await loadUser(o.userId);if(bu&&!bu.keyHashes.includes(keyHash(rec.key))){bu.keyHashes.push(keyHash(rec.key));await saveUser(bu)}}
 }
 const order={ref,plan:o.plan,phone:o.phone,key:rec.key,paid:true,payhero:true,amount,paidAt:new Date().toISOString(),
  ...(o.userId?{userId:o.userId}:{}),...(o.promo?{promo:o.promo}:{}),...(existing?{renewed:true}:{}),
  ...(receipt?{receipt,receiptHash:receiptHash(receipt)}:{})};
 await blobPutJson('orders/'+ref+'.json',order);
 if(o.promo){const promo=await blobGetJson('promos/'+o.promo+'.json');if(promo){promo.uses=(promo.uses||0)+1;await blobPutJson('promos/'+o.promo+'.json',promo)}}
 audit(o.email||o.phone||'buyer','payment-success',o.plan+' KES '+amount+' ref '+ref);
 addAlert('payment-success','Paid '+o.plan+' KES '+amount+' ref '+ref);
 return{rec,order}}
async function issueOrExtendForUser(user,planId,ref,amount,receipt){
 const ks=await userKeys(user);
 let rec=ks.find(k=>!k.revoked&&k.plan!=='test')||null;
 if(rec){rec.plan=planId;rec.revoked=false;rec.suspended=false;rec.userId=user.id;
  rec.expiresAt=new Date(Math.max(Date.now(),Date.parse(rec.expiresAt)||0)+PLANS[planId].days*864e5).toISOString();
  await blobPutJson('keys/'+keyHash(rec.key)+'.json',rec);keyCache.delete(rec.key);
 }else{rec=await issueKey(planId,user.phone,ref,{paid:true});rec.userId=user.id;
  await blobPutJson('keys/'+keyHash(rec.key)+'.json',rec);
  if(!user.keyHashes.includes(keyHash(rec.key))){user.keyHashes.push(keyHash(rec.key));await saveUser(user)}}
 const order={ref,plan:planId,phone:user.phone,key:rec.key,paid:true,payhero:true,amount:amount||PLANS[planId].price,
  paidAt:new Date().toISOString(),userId:user.id,claimedByUserId:user.id,recoveryClaimedAt:new Date().toISOString(),
  ...(receipt?{receipt,receiptHash:receiptHash(receipt)}:{})};
 await blobPutJson('orders/'+ref+'.json',order);
 return{rec,order}}

// Verify a pending checkout with PayHero and fulfil it if paid. Used by the
// status poll and by the PayHero callback, so a payment that completes after
// the buyer pressed Cancel is still credited to their account (never lost).
async function verifyAndFulfill(ref){
 const done=await blobGetJson('orders/'+ref+'.json');
 if(done&&isRealPaidOrder(done)){const rec=await lookupKey(done.key);
  return{state:'paid',apiKey:done.key,plan:done.plan,expiresAt:rec?rec.expiresAt:null}}
 const pend=await blobGetJson('pending/'+ref+'.json');
 const wasCancelled=!!(pend&&pend.status==='cancelled');
 if(!payheroConfigured())return{state:wasCancelled?'cancelled':'pending',configured:false,wasCancelled};
 const r=await fetch('https://backend.payhero.co.ke/api/v2/transaction-status?reference='+enc(ref),{headers:{authorization:payheroAuth()},signal:AbortSignal.timeout(30000)});
 const d=await r.json().catch(()=>({}));
 const st=String(d?.status||d?.Status||d?.response?.Status||'').toUpperCase();
 const paid=st.includes('SUCCESS')||st==='COMPLETED'||(d?.success===true&&st!=='PENDING'&&st!=='QUEUED'&&st!=='');
 if(paid){
  const o=orders.get(ref)||pend||{plan:(ref.split('-')[1]||'').toLowerCase(),phone:''};
  if(!PLANS[o.plan])return{state:'error',error:'paid but plan unknown',payhero:d};
  const receipt=payheroReceiptOf(d)||o.receipt||null;
  const {rec}=await fulfillPaidOrder(ref,o,receipt);
  if(wasCancelled){audit(o.email||o.phone||'buyer','payment-after-cancel','Paid after cancel, key credited ref '+ref);
   addAlert('payment-after-cancel','Payment completed after cancel and was credited ref '+ref)}
  return{state:'paid',apiKey:rec.key,plan:rec.plan,expiresAt:rec.expiresAt,wasCancelled}}
 if(/FAIL|CANCEL|DECLIN|REJECT|EXPIRE|ABORT/.test(st)){
  if(pend&&pend.status==='pending'){pend.status='failed';pend.failedAt=new Date().toISOString();pend.payheroStatus=st;
   try{await blobPutJson('pending/'+ref+'.json',pend)}catch(e){}}
  return{state:wasCancelled?'cancelled':'failed',payheroStatus:st.toLowerCase(),wasCancelled}}
 return{state:wasCancelled?'cancelled':'pending',payheroStatus:st?st.toLowerCase():'pending',wasCancelled}}
const recoveryAttempts=new Map();
async function keysRoute(req,res,u,p){
 if(p==='/api/keys/plans')return json(res,200,{plans:Object.values(PLANS),currency:'KES',payment:'M-Pesa via PayHero',paymentsConfigured:payheroConfigured(),keyFormat:'BERA-XXXXXX',movieApiKeyRequired:true,note:'Every /api/movies/* request requires a valid API key. There is no free/no-key movie access.',usage:'Send header x-api-key: BERA-XXXXXX (or Authorization: Bearer BERA-XXXXXX, or ?api_key=BERA-XXXXXX) on every /api/movies/* request',pricing:'https://bera-api.vercel.app/pricing'});
 if(req.method==='POST'&&p==='/api/keys/buy'){
  const b=await readBody(req),plan=PLANS[b.plan];
  const buyer=await sessionUser(req);
  const phone=normPhone(b.phone)||(buyer?buyer.phone:null);
  if(!plan)return json(res,400,{error:'plan must be starter or unlimited'});
  if(!phone)return json(res,400,{error:'valid Kenyan phone required, e.g. 0712345678'});
  const promo=b.promo?await promoFor(b.promo,plan.id):null;
  if(promo&&promo.error)return json(res,400,{error:promo.error});
  const amount=promoAmount(plan.price,promo);
  let renewKey=null;
  if(b.key){renewKey=await lookupKey(b.key);if(!renewKey||renewKey.plan==='test')return json(res,400,{error:'renew key not found'})}
  if(!payheroConfigured())return json(res,503,{error:'Payments not configured yet: set PAYHERO_USERNAME, PAYHERO_PASSWORD, PAYHERO_CHANNEL_ID in Vercel env',plan:plan.id,amount,promo:promo?promo.code:null,loggedIn:!!buyer});
  const ref='BERA-'+plan.id.toUpperCase()+'-'+Date.now().toString(36).toUpperCase()+'-'+bcrypto.randomBytes(2).toString('hex').toUpperCase();
  const r=await fetch('https://backend.payhero.co.ke/api/v2/payments',{method:'POST',headers:{'content-type':'application/json',authorization:payheroAuth()},body:JSON.stringify({amount,phone_number:phone,channel_id:+process.env.PAYHERO_CHANNEL_ID,provider:'m-pesa',external_reference:ref,callback_url:'https://bera-api.vercel.app/api/keys/callback'}),signal:AbortSignal.timeout(30000)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)return json(res,502,{error:'PayHero STK failed',detail:d});
  orders.set(ref,{plan:plan.id,phone,at:Date.now()});
  try{await blobPutJson('pending/'+ref+'.json',{ref,plan:plan.id,phone,amount,createdAt:new Date().toISOString(),status:'pending',
   ...(buyer?{userId:buyer.id,email:buyer.email}:{}),...(promo?{promo:promo.code}:{}),...(renewKey?{renewKeyHash:keyHash(renewKey.key)}:{})})}catch(e){}
  return json(res,200,{reference:ref,plan:plan.id,amount,phone,promo:promo?promo.code:null,loggedIn:!!buyer,message:'Check your phone and enter M-Pesa PIN',statusUrl:'/api/keys/status?reference='+ref,payhero:d})}
 if(p==='/api/keys/callback'){const b=await readBody(req);
  const ref=b?.response?.ExternalReference||b?.ExternalReference||b?.external_reference||b?.user_reference||null;
  const receipt=payheroReceiptOf(b);
  if(ref&&blob){try{await blobPutJson('callbacks/'+ref+'.json',{ref,receipt,receiptHash:receipt?receiptHash(receipt):null,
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
  if(v.state==='error')return json(res,502,{error:v.error,payhero:v.payhero});
  return json(res,200,{reference:ref,status:v.state,state:v.state,payheroStatus:v.payheroStatus||null,
   wasCancelled:!!v.wasCancelled,
   ...(v.state==='paid'?{apiKey:v.apiKey,plan:v.plan,expiresAt:v.expiresAt,quotaPerDay:'unlimited',
     message:v.wasCancelled?'Payment completed after cancel — your key has been credited to your account.':'Paid — your key is ready.'}:{}),
   ...(v.state==='cancelled'?{message:'Checkout cancelled. If you already entered your PIN, payment may still complete — recover your key from your account.'}:{}),
   ...(v.state==='failed'?{message:'Payment was not completed (cancelled or declined on the phone). No key was issued — you can try again.'}:{})})}
 if(req.method==='POST'&&p==='/api/keys/admin-issue'){
  if(!process.env.BERA_ADMIN_KEY||req.headers['x-admin-key']!==process.env.BERA_ADMIN_KEY)return json(res,401,{error:'admin key required'});
  const b=await readBody(req),plan=ALL_PLANS[b.plan];
  if(!plan)return json(res,400,{error:'plan must be starter, unlimited or test'});
  const rec=await issueKey(plan.id,normPhone(b.phone)||b.phone||'',(plan.id==='test'?'TEST-':'MANUAL-')+Date.now().toString(36).toUpperCase());
  return json(res,200,{apiKey:rec.key,plan:rec.plan,expiresAt:rec.expiresAt,quotaPerDay:effectiveQuota(rec)||'unlimited'})}
 if(p==='/api/keys/admin-debug'){
  if(!process.env.BERA_ADMIN_KEY||req.headers['x-admin-key']!==process.env.BERA_ADMIN_KEY)return json(res,401,{error:'admin key required'});
  let list=[];try{const l=await blob.list({prefix:'keys/'});list=l.blobs.map(b=>b.pathname)}catch(e){list=['ERR '+e.message]}
  return json(res,200,{blob:!!blob,keys:list})}
 if(p==='/api/keys/usage'){
  const k=req.headers['x-api-key']||u.searchParams.get('api_key')||String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  if(!k)return json(res,401,{error:'Movie API key required',status:'no-key',pricing:'https://bera-api.vercel.app/pricing'});
  const rec=await lookupKeyOrTest(k);if(!rec)return json(res,401,{error:'invalid API key',status:'invalid',pricing:'https://bera-api.vercel.app/pricing'});
  if(rec.revoked)return json(res,401,{error:'API key revoked',status:'revoked',plan:rec.plan,pricing:'https://bera-api.vercel.app/pricing'});
  if(Date.now()>Date.parse(rec.expiresAt))return json(res,401,{error:'API key expired',status:'expired',plan:rec.plan,expiresAt:rec.expiresAt,pricing:'https://bera-api.vercel.app/pricing'});
  const quota=effectiveQuota(rec);
  const used=rec.plan==='test'?peekUsage('test:'+ipHash(ipOf(req))):peekUsage('key:'+rec.key);
  return json(res,200,{apiKey:rec.key,plan:rec.plan,...(rec.plan==='test'?{label:'Test key'}:{}),status:'active',expiresAt:rec.expiresAt,quotaPerDay:quota||'unlimited',unlimited:!quota,usedToday:used,remainingToday:quota?Math.max(0,quota-used):'unlimited'})}
 return null}
async function movieGate(req,res,u){
 const k=req.headers['x-api-key']||u.searchParams.get('api_key')||String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
 res.setHeader('x-bera-pricing','https://bera-api.vercel.app/pricing');
 if(!k){json(res,401,{error:'Movie API key required. Every /api/movies/* request needs a valid key: Starter KES 300/month unlimited requests, Unlimited KES 1000/year unlimited requests. Get a key at https://bera-api.vercel.app/pricing',pricing:'https://bera-api.vercel.app/pricing',keyFormat:'BERA-XXXXXX',usage:'Send header x-api-key: BERA-XXXXXX (or Authorization: Bearer BERA-XXXXXX, or ?api_key=BERA-XXXXXX)'});return false}
 const rec=await lookupKeyOrTest(k);
 if(!rec||!ALL_PLANS[rec.plan]){json(res,401,{error:'invalid API key',pricing:'https://bera-api.vercel.app/pricing'});return false}
 if(rec.revoked){json(res,401,{error:'API key revoked',pricing:'https://bera-api.vercel.app/pricing'});return false}
 if(rec.suspended){json(res,403,{error:'API key suspended — contact support or check your account',pricing:'https://bera-api.vercel.app/pricing'});return false}
 if(Date.now()>Date.parse(rec.expiresAt)){json(res,401,{error:'API key expired',plan:rec.plan,expiresAt:rec.expiresAt,pricing:'https://bera-api.vercel.app/pricing'});return false}
 if(rec.ipAllowlist&&rec.ipAllowlist.length&&!rec.ipAllowlist.includes(ipOf(req))){
  json(res,403,{error:'IP not in this key allowlist',pricing:'https://bera-api.vercel.app/pricing'});return false}
 if(rec.ipLimit){const set=keyIps.get(rec.key)||new Set();
  if(!set.has(ipHash(ipOf(req)))&&set.size>=rec.ipLimit){
   json(res,403,{error:'IP limit reached for this key ('+rec.ipLimit+' IPs/day)',pricing:'https://bera-api.vercel.app/pricing'});return false}}
 const isTest=rec.plan==='test';
 let c;
 if(isTest&&blob){
  // Persist test usage per IP in Blob so the 50/day count moves on every
  // request across serverless instances (in-memory alone resets per instance).
  const path='usage/test-'+today()+'-'+ipHash(ipOf(req))+'.json';
  const cur=await blobGetJson(path);
  const used=Math.max((cur&&cur.used)||0,peekUsage('test:'+ipHash(ipOf(req))))+1;
  try{await blobPutJson(path,{used,date:today()})}catch(e){}
  usage.set('test:'+ipHash(ipOf(req))+':'+today(),used);
  c={used,quota:TEST_PLAN.quotaPerDay,remaining:Math.max(0,TEST_PLAN.quotaPerDay-used),ok:used<=TEST_PLAN.quotaPerDay};
 }else c=countUsage(isTest?'test:'+ipHash(ipOf(req)):'key:'+rec.key,effectiveQuota(rec));
 res.setHeader('x-ratelimit-plan',rec.plan);res.setHeader('x-bera-ip-hash',ipHash(ipOf(req)));res.setHeader('x-ratelimit-used',c.used);
 res.setHeader('x-ratelimit-limit',c.quota||'unlimited');res.setHeader('x-ratelimit-remaining',c.quota?c.remaining:'unlimited');
 if(!c.ok){json(res,429,{error:isTest?'Test key limit reached: 50 requests/day per IP. Get your own key for unlimited requests: Starter KES 300/month, Unlimited KES 1000/year — https://bera-api.vercel.app/pricing':'daily quota reached for '+rec.plan+' plan',plan:rec.plan,usedToday:c.used,quotaPerDay:c.quota,pricing:'https://bera-api.vercel.app/pricing'});return false}
 return true}
// ---- Bera API admin panel: /admin login, usage, keys, payments, fraud ----
function ajson(res,code,obj){const b=JSON.stringify({provider:'BERA TECH',creator:'Bruce Bera',success:code<400,...obj},null,2);res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(b)}
function adminSecret(){return process.env.BERA_ADMIN_PASSWORD||process.env.BERA_ADMIN_KEY||''}
function safeEq(a,b){const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&bcrypto.timingSafeEqual(x,y)}
function adminToken(){const exp=Date.now()+12*3600e3;const sig=bcrypto.createHmac('sha256',adminSecret()).update(String(exp)).digest('hex');return exp+'.'+sig}
function isAdmin(req){
 const hdr=req.headers['x-admin-key'];if(adminSecret()&&hdr&&safeEq(hdr,adminSecret()))return true;
 const m=String(req.headers.cookie||'').match(/bera_admin=([^;]+)/);if(!m||!adminSecret())return false;
 const [exp,sig]=decodeURIComponent(m[1]).split('.');if(!exp||Date.now()>+exp)return false;
 return safeEq(sig,bcrypto.createHmac('sha256',adminSecret()).update(String(exp)).digest('hex'))}
const reqLog=[],fraudEvents=[],loginFails=new Map(),burst=new Map(),keyIps=new Map(),invalidByIp=new Map();
let statsCache=null,statsDirty=0,statsFlushAt=0;
function ipOf(req){return String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'anon').split(',')[0].trim()}
function ipHash(ip){return bcrypto.createHash('sha256').update(ip).digest('hex').slice(0,10)}
function categoryOf(p){if(p.startsWith('/api/movies/'))return 'movies';if(p.startsWith('/api/music/'))return 'music';if(p.startsWith('/api/keys/'))return 'keys';if(p.startsWith('/api/admin/'))return 'admin';const m=p.match(/^\/api\/([^/]+)/);return m?m[1]:'web'}
async function loadStats(){
 const d=today();
 if(statsCache&&statsCache.date===d)return statsCache;
 const saved=blob?await blobGetJson('admin/stats-'+d+'.json'):null;
 statsCache=saved&&saved.date===d?saved:{date:d,total:0,byCategory:{},byStatus:{},byPlan:{},byKey:{},byIp:{},hours:Array(24).fill(0)};
 for(const f of ['byCategory','byStatus','byPlan','byKey','byIp','endpoints','searchTerms','movieKinds'])statsCache[f]=statsCache[f]||{};
 statsCache.lat=statsCache.lat||[];statsCache.hours=statsCache.hours||Array(24).fill(0);
 return statsCache}
async function flushStats(force){
 if(!blob||!statsCache)return;
 if(!force&&(statsDirty<20&&Date.now()-statsFlushAt<60000))return;
 statsDirty=0;statsFlushAt=Date.now();
 try{await blobPutJson('admin/stats-'+statsCache.date+'.json',statsCache)}catch(e){}}
async function addFraud(type,detail,req){
 const ev={type,detail,ip:ipHash(ipOf(req)),at:new Date().toISOString()};
 fraudEvents.unshift(ev);if(fraudEvents.length>200)fraudEvents.length=200;
 if(blob){try{const old=await blobGetJson('admin/fraud.json')||[];old.unshift(ev);await blobPutJson('admin/fraud.json',old.slice(0,200))}catch(e){}}
 return ev}
function logRequest(req,res,p,u){
 const started=Date.now();
 res.on('finish',async()=>{
  try{
   const ip=ipOf(req),key=(req.headers['x-api-key']||u.searchParams.get('api_key')||'').toUpperCase();
   const entry={at:new Date().toISOString(),method:req.method,path:p,status:res.statusCode,ms:Date.now()-started,ip:ipHash(ip),key:key||null,plan:res.getHeader('x-ratelimit-plan')||null};
   reqLog.unshift(entry);if(reqLog.length>300)reqLog.length=300;
   const st=await loadStats();st.total++;
   const cat=categoryOf(p);st.byCategory[cat]=(st.byCategory[cat]||0)+1;
   const sc=String(Math.floor(res.statusCode/100))+'xx';st.byStatus[sc]=(st.byStatus[sc]||0)+1;
   if(entry.plan)st.byPlan[entry.plan]=(st.byPlan[entry.plan]||0)+1;
   if(key)st.byKey[key]=(st.byKey[key]||0)+1;
   st.byIp[entry.ip]=(st.byIp[entry.ip]||0)+1;
   st.hours[new Date().getUTCHours()]++;
   if(p.startsWith('/api/')&&p!=='/api/track'){
    st.endpoints[p]=(st.endpoints[p]||0)+1;
    if(st.lat.length<2000)st.lat.push(entry.ms);
    if(p==='/api/movies/search'&&res.statusCode<400){st.movieKinds.search=(st.movieKinds.search||0)+1;
     const q=String(u.searchParams.get('q')||'').toLowerCase().trim().slice(0,60);
     if(q&&(st.searchTerms[q]||Object.keys(st.searchTerms).length<200))st.searchTerms[q]=(st.searchTerms[q]||0)+1}
    else if(res.statusCode<400&&(/\/api\/movies\/(stream|play)\//.test(p)||p==='/api/movies/stream'))st.movieKinds.stream=(st.movieKinds.stream||0)+1;
    else if(res.statusCode<400&&p.startsWith('/api/movies/download'))st.movieKinds.download=(st.movieKinds.download||0)+1;
   }
   statsDirty++;flushStats(false);
   // fraud heuristics
   const now=Date.now(),bk=(key||entry.ip);
   const arr=(burst.get(bk)||[]).filter(t=>now-t<60000);arr.push(now);burst.set(bk,arr);
   if(arr.length===61)addFraud('burst',(key||'IP '+entry.ip)+' over 60 requests/minute',req);
   if(key&&res.statusCode!==401){
     const set=keyIps.get(key)||new Set();const before=set.size;set.add(entry.ip);keyIps.set(key,set);
     if(before<=3&&set.size>3)addFraud('key-sharing','Key '+key+' used from '+set.size+' different IPs today',req)}
   if(p.startsWith('/api/movies/')&&res.statusCode===401&&key){
     const n=(invalidByIp.get(entry.ip)||0)+1;invalidByIp.set(entry.ip,n);
     if(n===6)addFraud('invalid-keys','IP '+entry.ip+' tried '+n+' invalid/expired/revoked keys',req)}
   if(res.statusCode===429&&st.byIp[entry.ip]&&st.byIp[entry.ip]%200===0)addFraud('quota-abuse','IP '+entry.ip+' at '+st.byIp[entry.ip]+' requests today, hitting limits',req);
  }catch(e){}})}
async function listBlobJson(prefix,cap){
 if(!blob)return[];
 try{const l=await blob.list({prefix,limit:cap||500});
  const out=[];for(const b of l.blobs){const v=await blobGetJson(b.pathname);if(v)out.push(v)}
  return out}catch(e){return[]}}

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
 const saved=blob?await blobGetJson('analytics/day-'+d+'.json'):null;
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
 if(blob){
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
  rows.push(d===today()?await loadAnalyticsDay(d):(blob?await blobGetJson('analytics/day-'+d+'.json'):null)||emptyDay(d))}
 const agg=(list)=>{const vids=new Set(),sids=new Set();let pv=0,nv=0,rv=0,pricing=0,clicks=0,attempts=0;
  for(const r of list){pv+=r.pageViews||0;nv+=r.newVisitors||0;rv+=r.returningVisitors||0;pricing+=r.pricingViews||0;clicks+=r.buyClicks||0;attempts+=r.buyAttempts||0;
   Object.keys(r.visitors||{}).forEach(v=>vids.add(v));Object.keys(r.sessions||{}).forEach(v=>sids.add(v))}
  return{visitors:vids.size,sessions:sids.size,pageViews:pv,newVisitors:nv,returningVisitors:rv,pricingViews:pricing,buyClicks:clicks,buyAttempts:attempts}};
 const merge=(field)=>{const o={};for(const r of rows)for(const[k,v]of Object.entries(r[field]||{}))o[k]=(o[k]||0)+v;return o};
 const meta=blob?await blobGetJson('analytics/meta.json'):null;
 return{trackingSince:meta?meta.since:null,
  note:'Visitor history before tracking started is unknown. Counts are best-effort on serverless (concurrent instances may overwrite daily aggregates); IPs and visitor IDs are stored hashed only.',
  today:agg(rows.slice(-1)),last7d:agg(rows.slice(-7)),last30d:agg(rows),
  chart:rows.map(r=>({date:r.date,visitors:Object.keys(r.visitors||{}).length,pageViews:r.pageViews||0})),
  topPages:topOf(merge('pages')),topReferrers:topOf(merge('referrers')),topCountries:topOf(merge('countries')),
  topCities:topOf(merge('cities')),topDevices:topOf(merge('devices')),topBrowsers:topOf(merge('browsers')),topOs:topOf(merge('oses'))}}

// ---- Buyer accounts, promos, audit/alerts, status (Blob-backed) ----
function sessionSecret(){return process.env.BERA_SESSION_SECRET||adminSecret()||process.env.BLOB_READ_WRITE_TOKEN||'bera-dev-secret'}
function hashPassword(pw){const salt=bcrypto.randomBytes(16).toString('hex');const h=bcrypto.scryptSync(String(pw),salt,64).toString('hex');return salt+':'+h}
function verifyPassword(pw,stored){try{const[salt,h]=String(stored).split(':');const x=bcrypto.scryptSync(String(pw),salt,64);return bcrypto.timingSafeEqual(x,Buffer.from(h,'hex'))}catch(e){return false}}
function userIdFor(email){return bcrypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex').slice(0,24)}
async function loadUser(id){return id?await blobGetJson('users/'+id+'.json'):null}
async function saveUser(u){await blobPutJson('users/'+u.id+'.json',u)}
function sessionToken(userId){const exp=Date.now()+30*864e5;const sig=bcrypto.createHmac('sha256',sessionSecret()).update(userId+'.'+exp).digest('hex');return userId+'.'+exp+'.'+sig}
function setSession(res,userId){res.setHeader('set-cookie','bera_session='+encodeURIComponent(sessionToken(userId))+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000')}
async function sessionUser(req){
 const m=String(req.headers.cookie||'').match(/bera_session=([^;]+)/);if(!m)return null;
 const parts=decodeURIComponent(m[1]).split('.');if(parts.length!==3)return null;
 const[id,exp,sig]=parts;if(Date.now()>+exp)return null;
 const want=bcrypto.createHmac('sha256',sessionSecret()).update(id+'.'+exp).digest('hex');
 if(!safeEq(sig,want))return null;
 const u=await loadUser(id);return u&&!u.disabled?u:null}
function publicUser(u){return{id:u.id,email:u.email,phone:u.phone,createdAt:u.createdAt,lastLoginAt:u.lastLoginAt||null}}
async function audit(actor,action,detail){
 const ev={at:new Date().toISOString(),actor,action,detail:String(detail||'').slice(0,200)};
 if(blob){try{const old=await blobGetJson('admin/audit.json')||[];old.unshift(ev);await blobPutJson('admin/audit.json',old.slice(0,500))}catch(e){}}
 return ev}
async function addAlert(type,detail){
 const ev={at:new Date().toISOString(),type,detail:String(detail||'').slice(0,200)};
 if(blob){try{const old=await blobGetJson('admin/alerts.json')||[];old.unshift(ev);await blobPutJson('admin/alerts.json',old.slice(0,200))}catch(e){}}
 if(process.env.BERA_ALERT_WEBHOOK_URL){try{fetch(process.env.BERA_ALERT_WEBHOOK_URL,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({provider:'BERA API',...ev}),signal:AbortSignal.timeout(5000)}).catch(()=>{})}catch(e){}}
 return ev}
const loginFailsUser=new Map();
async function userKeys(u){
 const out=[];
 for(const h of u.keyHashes||[]){const rec=await blobGetJson('keys/'+h+'.json');if(rec)out.push(rec)}
 return out}
function keyView(rec,st){
 const now=Date.now();
 return{key:rec.key,masked:'BERA-••••'+rec.key.slice(-2),plan:rec.plan,label:rec.plan==='test'?'Test key':rec.plan,
  status:rec.revoked?'revoked':rec.suspended?'suspended':Date.parse(rec.expiresAt)<=now?'expired':'active',
  expiresAt:rec.expiresAt,daysLeft:Math.max(0,Math.ceil((Date.parse(rec.expiresAt)-now)/864e5)),
  quotaPerDay:effectiveQuota(rec)||'unlimited',usedToday:st?(st.byKey[rec.key]||0):0,
  ipAllowlist:rec.ipAllowlist||[],ipLimit:rec.ipLimit||null,createdAt:rec.createdAt}}
async function accountRoute(req,res,u,p){
 if(!p.startsWith('/api/account/'))return null;
 if(p==='/api/account/session'){
  const u0=await sessionUser(req);
  return json(res,200,u0?{loggedIn:true,user:{email:u0.email,initial:String(u0.email||'?').charAt(0).toUpperCase()}}:{loggedIn:false})}
 if(p==='/api/account/register'&&req.method==='POST'){
  const b=await readBody(req),email=String(b.email||'').trim().toLowerCase(),phone=normPhone(b.phone);
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return json(res,400,{error:'valid email required'});
  if(String(b.password||'').length<8)return json(res,400,{error:'password must be at least 8 characters'});
  if(!phone)return json(res,400,{error:'valid Kenyan M-Pesa phone required, e.g. 0712345678'});
  if(!blob)return json(res,503,{error:'account storage not connected'});
  const id=userIdFor(email);if(await loadUser(id))return json(res,409,{error:'account already exists — log in'});
  const user={id,email,phone,passHash:hashPassword(b.password),createdAt:new Date().toISOString(),lastLoginAt:new Date().toISOString(),disabled:false,keyHashes:[]};
  await saveUser(user);setSession(res,id);audit(email,'register','new buyer account');addAlert('new-buyer','New buyer registered: '+email);
  return json(res,200,{user:publicUser(user)})}
 if(p==='/api/account/login'&&req.method==='POST'){
  const b=await readBody(req),email=String(b.email||'').trim().toLowerCase();
  const lockKey=email+'|'+ipHash(ipOf(req)),now=Date.now();
  const fails=(loginFailsUser.get(lockKey)||[]).filter(t=>now-t<900000);
  if(fails.length>=5)return json(res,429,{error:'too many failed logins — wait 15 minutes'});
  const user=await loadUser(userIdFor(email));
  if(!user||!verifyPassword(b.password||'',user.passHash)){fails.push(now);loginFailsUser.set(lockKey,fails);return json(res,401,{error:'wrong email or password'})}
  if(user.disabled)return json(res,403,{error:'account disabled — contact support'});
  loginFailsUser.delete(lockKey);user.lastLoginAt=new Date().toISOString();await saveUser(user);setSession(res,user.id);
  audit(email,'login','buyer login');
  return json(res,200,{user:publicUser(user)})}
 if(p==='/api/account/logout'&&req.method==='POST'){
  res.setHeader('set-cookie','bera_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');
  return json(res,200,{loggedIn:false})}
 const user=await sessionUser(req);
 if(!user)return json(res,401,{error:'login required',login:'/login'});
 if(p==='/api/account/me'){
  const st=await loadStats();const keys=await userKeys(user);
  const payments=(await listBlobJson('orders/')).filter(o=>isRealPaidOrder(o)&&(o.userId===user.id||keys.some(k=>k.key===o.key)));
  return json(res,200,{user:publicUser(user),keys:keys.map(k=>keyView(k,st)),
   payments:payments.map(o=>({ref:o.ref,plan:o.plan,amount:o.amount||PLANS[o.plan].price,paidAt:o.paidAt})),
   usageNote:'Used today is from today\'s request stats; long-term totals are best-effort.'})}
 if(p==='/api/account/claim'&&req.method==='POST'){
  const b=await readBody(req),rec=await lookupKeyOrTest(b.key||'');
  if(!rec)return json(res,404,{error:'key not found'});
  if(rec.plan==='test')return json(res,400,{error:'the site Test key cannot be claimed'});
  if(rec.userId&&rec.userId!==user.id)return json(res,409,{error:'key already linked to another account'});
  rec.userId=user.id;await blobPutJson('keys/'+keyHash(rec.key)+'.json',rec);keyCache.delete(rec.key);
  const h=keyHash(rec.key);if(!user.keyHashes.includes(h)){user.keyHashes.push(h);await saveUser(user)}
  audit(user.email,'claim-key','claimed '+rec.plan+' key');
  return json(res,200,{claimed:true,plan:rec.plan,expiresAt:rec.expiresAt})}
 if(p==='/api/account/regenerate'&&req.method==='POST'){
  const b=await readBody(req);if(b.confirm!==true)return json(res,400,{error:'confirm:true required — old key stops immediately'});
  const keys=await userKeys(user);const old=keys.find(k=>!k.revoked)||keys[0];
  if(!old)return json(res,400,{error:'no key to regenerate — buy or claim one first'});
  const rec=await issueKey(old.plan,user.phone,'REGEN-'+Date.now().toString(36).toUpperCase());
  rec.expiresAt=old.expiresAt;rec.userId=user.id;rec.ipAllowlist=old.ipAllowlist||[];rec.ipLimit=old.ipLimit||null;
  await blobPutJson('keys/'+keyHash(rec.key)+'.json',rec);
  old.revoked=true;old.revokedAt=new Date().toISOString();old.replacedBy=keyHash(rec.key);
  await blobPutJson('keys/'+keyHash(old.key)+'.json',old);keyCache.delete(old.key);keyCache.delete(rec.key);
  user.keyHashes=user.keyHashes.filter(h=>h!==keyHash(old.key));user.keyHashes.push(keyHash(rec.key));await saveUser(user);
  audit(user.email,'regenerate-key','old key revoked, new key issued');
  return json(res,200,{apiKey:rec.key,plan:rec.plan,expiresAt:rec.expiresAt,note:'Save your new key now. The old key is revoked.'})}
 if(p==='/api/account/key-controls'&&req.method==='POST'){
  const b=await readBody(req);const keys=await userKeys(user);const rec=keys.find(k=>!k.revoked);
  if(!rec)return json(res,400,{error:'no active key'});
  if(Array.isArray(b.ipAllowlist))rec.ipAllowlist=b.ipAllowlist.map(x=>String(x).trim()).filter(x=>/^[0-9a-fA-F:.]{3,45}$/.test(x)).slice(0,20);
  if(b.ipLimit!==undefined)rec.ipLimit=b.ipLimit?Math.max(1,Math.min(100,+b.ipLimit||0)):null;
  await blobPutJson('keys/'+keyHash(rec.key)+'.json',rec);keyCache.delete(rec.key);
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
    rec.userId=user.id;await blobPutJson('keys/'+keyHash(rec.key)+'.json',rec);keyCache.delete(rec.key);
    const h=keyHash(rec.key);if(!user.keyHashes.includes(h)){user.keyHashes.push(h);await saveUser(user)}
    match.claimedByUserId=user.id;match.recoveryClaimedAt=new Date().toISOString();match.receipt=parsed.receipt;match.receiptHash=rHash;
    await blobPutJson('orders/'+match.ref+'.json',match);
   }
   audit(user.email,'recover-key','M-Pesa receipt matched '+match.plan+' order '+match.ref);
   return json(res,200,{recovered:true,plan:rec.plan,apiKey:rec.key,expiresAt:rec.expiresAt,
    message:'Payment verified. Your key is now on your account - see My account.'})}
  const pending=await listBlobJson('pending/');
  const pend=pending.find(o=>o.receiptHash===rHash||String(o.receipt||'').toUpperCase()===parsed.receipt);
  if(pend&&PLANS[pend.plan]&&payheroConfigured()){
   try{
    const r=await fetch('https://backend.payhero.co.ke/api/v2/transaction-status?reference='+enc(pend.ref),{headers:{authorization:payheroAuth()},signal:AbortSignal.timeout(30000)});
    const d=await r.json().catch(()=>({}));
    const st=String(d?.status||d?.Status||d?.response?.Status||'').toUpperCase();
    const paid=st.includes('SUCCESS')||st==='COMPLETED';
    if(paid&&(!parsed.amount||parsed.amount===(pend.amount||PLANS[pend.plan].price))){
     pend.userId=user.id;pend.email=user.email;
     const {rec,order}=await fulfillPaidOrder(pend.ref,pend,parsed.receipt);
     order.claimedByUserId=user.id;order.recoveryClaimedAt=new Date().toISOString();
     await blobPutJson('orders/'+pend.ref+'.json',order);
     audit(user.email,'recover-key','PayHero-verified pending payment '+pend.plan+' ref '+pend.ref);
     return json(res,200,{recovered:true,plan:rec.plan,apiKey:rec.key,expiresAt:rec.expiresAt,
      message:'Payment verified with PayHero. Your key is now on your account - see My account.'})}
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
  return json(res,202,{recovered:false,savedForReview:true,requestId:reqId,paymentsConfigured:payheroConfigured(),
   message:'We could not match that M-Pesa code to a stored PayHero payment yet'+(payheroConfigured()?'':' (PayHero is not configured on the server yet, so automatic verification is limited)')+'. Your request is saved for admin review - do not pay again. We will issue your key once the payment is confirmed.'})}
 if(p==='/api/account/change-password'&&req.method==='POST'){
  const b=await readBody(req);
  if(!verifyPassword(b.current||'',user.passHash))return json(res,401,{error:'current password wrong'});
  if(String(b.next||'').length<8)return json(res,400,{error:'new password must be at least 8 characters'});
  user.passHash=hashPassword(b.next);await saveUser(user);audit(user.email,'change-password','password changed');
  return json(res,200,{changed:true})}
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
 if(statusCache&&Date.now()-statusCacheAt<60000)return json(res,200,statusCache);
 const checks={};
 checks.api={ok:true};
 let blobOk=false;try{if(blob){await blob.list({prefix:'keys/',limit:1});blobOk=true}}catch(e){}
 checks.blob={ok:blobOk};
 checks.payhero={configured:payheroConfigured(),note:payheroConfigured()?'configured':'not configured — buy returns 503, no fake success'};
 let upstreamOk=false,upstreamMs=null,upstreamError=null;
 const t0=Date.now();
 try{const r=await fetch('https://h5-api.aoneroom.com/wefeed-h5api-bff/home?host=moviebox.ph',
   {headers:{'user-agent':UA,referer:'https://moviebox.ph/'},signal:AbortSignal.timeout(8000)});
  upstreamMs=Date.now()-t0;upstreamOk=r.ok;if(!r.ok)upstreamError='HTTP '+r.status;
 }catch(e){upstreamMs=Date.now()-t0;upstreamError=String(e.message||e).slice(0,120)}
 checks.movieUpstream={ok:upstreamOk,ms:upstreamMs,...(upstreamError?{error:upstreamError}:{})};
 const overall=checks.api.ok&&checks.blob.ok&&upstreamOk;
 let history=[];
 if(blob){try{history=await blobGetJson('status/history.json')||[];
  history.unshift({at:new Date().toISOString(),ok:overall,upstreamOk,blobOk});
  history=history.slice(0,200);await blobPutJson('status/history.json',history)}catch(e){}}
 const uptimePct=history.length?+(history.filter(h=>h.ok).length/history.length*100).toFixed(1):null;
 statusCache={status:overall?'operational':'degraded',checks,lastChecked:new Date().toISOString(),
  uptime:{checks:history.length,percentOk:uptimePct,note:'From real /api/status checks stored in Blob (cached 60s); not a third-party monitor.'},
  incidents:history.filter(h=>!h.ok).slice(0,10)};
 statusCacheAt=Date.now();
 return json(res,200,statusCache)}
function csvCell(v){return '"'+String(v??'').replace(/"/g,'""')+'"'}
function maskKey(k){return k?'BERA-••••'+String(k).slice(-2):''}

async function adminRoute(req,res,u,p){
 if(p==='/api/admin/login'&&req.method==='POST'){
  if(!adminSecret())return ajson(res,503,{error:'Admin password not set. Add BERA_ADMIN_PASSWORD in Vercel project bera-api env, then redeploy.'});
  const ip=ipHash(ipOf(req)),now=Date.now();
  const fails=(loginFails.get(ip)||[]).filter(t=>now-t<900000);
  if(fails.length>=5){await addFraud('admin-login','Admin login blocked after 5 failed attempts, IP '+ip,req);return ajson(res,429,{error:'too many failed logins, wait 15 minutes'})}
  const b=await readBody(req);
  if(!safeEq(b.password||'',adminSecret())){fails.push(now);loginFails.set(ip,fails);return ajson(res,401,{error:'wrong password'})}
  loginFails.delete(ip);
  res.setHeader('set-cookie','bera_admin='+encodeURIComponent(adminToken())+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=43200');
  return ajson(res,200,{loggedIn:true})}
 if(p==='/api/admin/logout'&&req.method==='POST'){res.setHeader('set-cookie','bera_admin=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');return ajson(res,200,{loggedIn:false})}
 if(!p.startsWith('/api/admin/'))return null;
 if(!isAdmin(req))return ajson(res,401,{error:'admin login required',login:'/admin'});
 if(p==='/api/admin/me')return ajson(res,200,{admin:true,paymentsConfigured:payheroConfigured(),blob:!!blob});
 if(p==='/api/admin/analytics'){
  const st=await loadStats();
  const lat=[...(st.lat||[])].sort((a,b)=>a-b);
  const paidOrders=(await listBlobJson('orders/')).filter(isRealPaidOrder);
  const sum=await analyticsSummary(30);
  const recent=recentCache||(blob?await blobGetJson('analytics/recent.json')||[]:[]);
  return ajson(res,200,{...sum,
   conversion:{paidOrders:paidOrders.length,pricingViews30d:sum.last30d.pricingViews,buyAttempts30d:sum.last30d.buyAttempts,
    paidPerPricingView:sum.last30d.pricingViews?+(paidOrders.length/sum.last30d.pricingViews).toFixed(4):null},
   apiToday:{requests:st.total,uniqueIps:Object.keys(st.byIp).length,byCategory:st.byCategory,byStatus:st.byStatus,byPlan:st.byPlan,
    topEndpoints:topOf(st.endpoints,15),movieKinds:st.movieKinds,topSearchTerms:topOf(st.searchTerms,15),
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
   const s=blob?await blobGetJson('admin/stats-'+d+'.json'):null;series.push({date:d,total:s?s.total:0})}
  const paidOrders=ordersList.filter(isRealPaidOrder);const manualOrders=await listBlobJson('manual/');const revenue=paidOrders.reduce((a,o)=>a+(o.amount||PLANS[o.plan].price),0);
  const fraudSaved=blob?await blobGetJson('admin/fraud.json')||[]:[];
  return ajson(res,200,{
   today:{date:st.date,total:st.total,byCategory:st.byCategory,byStatus:st.byStatus,byPlan:st.byPlan,hours:st.hours,
    topKeys:Object.entries(st.byKey).sort((a,b)=>b[1]-a[1]).slice(0,10).map(([key,count])=>({key,count})),
    uniqueIps:Object.keys(st.byIp).length},
   chart14d:series,
   keys:{total:keys.length,active:keys.filter(k=>!k.revoked&&Date.parse(k.expiresAt)>now).length,
    expired:keys.filter(k=>!k.revoked&&Date.parse(k.expiresAt)<=now).length,revoked:keys.filter(k=>k.revoked).length,
    starter:keys.filter(k=>k.plan==='starter').length,unlimited:keys.filter(k=>k.plan==='unlimited').length,test:keys.filter(k=>k.plan==='test').length},
   payments:{paid:paidOrders.length,manual:ordersList.length-paidOrders.length+manualOrders.length,pending:pending.filter(x=>!paidOrders.some(o=>o.ref===x.ref)).length,revenueKES:revenue,configured:payheroConfigured(),note:'Revenue counts only real PayHero-paid orders; manual/test keys are KES 0.'},
   fraud:{total:Math.max(fraudSaved.length,fraudEvents.length),recent:(fraudEvents.length?fraudEvents:fraudSaved).slice(0,10)},
   analytics:await analyticsSummary(30),
   uptimeSeconds:Math.floor(process.uptime()),note:'Usage counters persist daily to Blob; per-instance bursts are best-effort on serverless.'})}
 if(p==='/api/admin/keys'){
  const st=await loadStats();const keys=await listBlobJson('keys/');const now=Date.now();
  return ajson(res,200,{count:keys.length,keys:keys.map(k=>({...k,label:k.plan==='test'?'Test key':(k.manual?'manual':undefined),quotaPerDay:effectiveQuota(k)||'unlimited',status:k.revoked?'revoked':Date.parse(k.expiresAt)<=now?'expired':'active',
   usedToday:st.byKey[k.key]||usage.get('key:'+k.key+':'+today())||0,
   ipsToday:keyIps.get(k.key)?keyIps.get(k.key).size:0})).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))})}
 if(p==='/api/admin/keys/issue'&&req.method==='POST'){
  const b=await readBody(req),plan=ALL_PLANS[b.plan];
  if(!plan)return ajson(res,400,{error:'plan must be starter, unlimited or test'});
  const rec=await issueKey(plan.id,normPhone(b.phone)||b.phone||'',(plan.id==='test'?'TEST-':'ADMIN-')+Date.now().toString(36).toUpperCase());audit('admin','issue-key',plan.id+' key issued');
  return ajson(res,200,{apiKey:rec.key,plan:rec.plan,expiresAt:rec.expiresAt,quotaPerDay:effectiveQuota(rec)||'unlimited'})}
 if((p==='/api/admin/keys/revoke'||p==='/api/admin/keys/reactivate')&&req.method==='POST'){
  const b=await readBody(req),key=String(b.key||'').trim().toUpperCase();
  const rec=await blobGetJson('keys/'+keyHash(key)+'.json');
  if(!rec)return ajson(res,404,{error:'key not found'});
  rec.revoked=p.endsWith('revoke');rec.revokedAt=rec.revoked?new Date().toISOString():null;
  await blobPutJson('keys/'+keyHash(key)+'.json',rec);keyCache.delete(key);
  return ajson(res,200,{apiKey:key,revoked:rec.revoked})}
 if(p==='/api/admin/payments'){
  const allOrders=await listBlobJson('orders/'),manual=await listBlobJson('manual/'),pending=await listBlobJson('pending/');
  const paid=allOrders.filter(isRealPaidOrder);
  const manualRows=[...allOrders.filter(o=>!isRealPaidOrder(o)),...manual];
  const doneRefs=new Set([...paid,...manualRows].map(o=>o.ref));
  const rows=[...paid.map(o=>({...o,status:'paid',kind:'paid',amount:o.amount||PLANS[o.plan].price})),
   ...manualRows.map(o=>({...o,status:orderKind(o),kind:orderKind(o),amount:0})),
   ...pending.filter(x=>!doneRefs.has(x.ref)).map(x=>({...x,status:'pending',kind:'pending',amount:PLANS[x.plan]?PLANS[x.plan].price:0}))]
   .sort((a,b)=>String(b.paidAt||b.createdAt).localeCompare(String(a.paidAt||a.createdAt)));
  return ajson(res,200,{count:rows.length,paidCount:paid.length,manualCount:manualRows.length,revenueKES:paid.reduce((a,o)=>a+(o.amount||PLANS[o.plan].price),0),configured:payheroConfigured(),note:'Revenue counts only real PayHero-paid orders; manual/test entries are KES 0.',payments:rows})}
 if(p==='/api/admin/fraud'){
  const saved=blob?await blobGetJson('admin/fraud.json')||[]:[];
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
    expiresAt:k?k.expiresAt:null,maskedKey:k?maskKey(k.key):null,keyCount:ks.length})}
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
    await blobPutJson('keys/'+keyHash(k.key)+'.json',k);keyCache.delete(k.key);n++}
   audit('admin','extend-days',usr.email+' +'+days+'d on '+n+' key(s)');
   return ajson(res,200,{email:usr.email,extendedKeys:n,days})}
  return ajson(res,404,{error:'unknown user action'})}
 if(p==='/api/admin/keys/controls'&&req.method==='POST'){
  const b=await readBody(req);const rec=await blobGetJson('keys/'+keyHash(String(b.key||'').toUpperCase())+'.json');
  if(!rec)return ajson(res,404,{error:'key not found'});
  if(b.suspend!==undefined)rec.suspended=!!b.suspend;
  if(b.extendDays)rec.expiresAt=new Date(Math.max(Date.now(),Date.parse(rec.expiresAt)||0)+Math.min(730,+b.extendDays)*864e5).toISOString();
  if(Array.isArray(b.ipAllowlist))rec.ipAllowlist=b.ipAllowlist.map(x=>String(x).trim()).filter(x=>/^[0-9a-fA-F:.]{3,45}$/.test(x)).slice(0,20);
  if(b.ipLimit!==undefined)rec.ipLimit=b.ipLimit?Math.max(1,Math.min(100,+b.ipLimit||0)):null;
  await blobPutJson('keys/'+keyHash(rec.key)+'.json',rec);keyCache.delete(rec.key);
  audit('admin','key-controls',rec.plan+' key controls updated');
  return ajson(res,200,{plan:rec.plan,suspended:!!rec.suspended,expiresAt:rec.expiresAt,ipAllowlist:rec.ipAllowlist||[],ipLimit:rec.ipLimit||null})}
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
 if(p==='/api/admin/alerts'){
  const stored=blob?await blobGetJson('admin/alerts.json')||[]:[];
  const st=await loadStats();const derived=[];
  const fivexx=st.byStatus['5xx']||0;
  if(fivexx>=20)derived.push({at:new Date().toISOString(),type:'error-spike',detail:fivexx+' 5xx responses today'});
  const keys=await listBlobJson('keys/');const now=Date.now();
  for(const k of keys){const left=Date.parse(k.expiresAt)-now;
   if(!k.revoked&&left>0&&left<3*864e5)derived.push({at:new Date().toISOString(),type:'key-expiring',detail:k.plan+' key '+maskKey(k.key)+' expires in '+Math.ceil(left/864e5)+'d'})}
  const fraudSaved=blob?await blobGetJson('admin/fraud.json')||[]:[];
  for(const f of fraudSaved.slice(0,10))derived.push({at:f.at,type:'fraud',detail:f.type+': '+f.detail});
  return ajson(res,200,{alerts:[...derived,...stored].slice(0,100),
   webhookConfigured:!!process.env.BERA_ALERT_WEBHOOK_URL,
   note:'Alerts show in admin'+(process.env.BERA_ALERT_WEBHOOK_URL?' and POST to BERA_ALERT_WEBHOOK_URL.':'. No webhook/email/WhatsApp channel configured — set BERA_ALERT_WEBHOOK_URL for external alerts.')})}
 if(p==='/api/admin/audit'){
  const rows=blob?await blobGetJson('admin/audit.json')||[]:[];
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
  else if(type==='visitors'){const recent=blob?await blobGetJson('analytics/recent.json')||[]:[];
   rows=[['time','page','country','city','device','browser','referrer','visitor'],...recent.map(v=>[v.at,v.page,v.country,v.city||'',v.device,v.browser,v.referrer,v.newVisitor?'new':'returning'])]}
  else return ajson(res,400,{error:'type must be keys|users|payments|visitors'});
  res.writeHead(200,{'content-type':'text/csv','content-disposition':'attachment; filename="bera-'+type+'.csv"','cache-control':'no-store'});
  return res.end(rows.map(r=>r.map(csvCell).join(',')).join('\n'))}

 if(p==='/api/admin/requests')return ajson(res,200,{count:reqLog.length,requests:reqLog.slice(0,100),note:'Recent requests on this serverless instance; daily totals persist in overview.'});
 return ajson(res,404,{error:'unknown admin route'})}

async function servePublic(req,res,file){
 const candidates=[path.join(__dirname,'public',file),path.join(process.cwd(),'public',file),path.join(process.cwd(),'bera-api','public',file),path.join('/var/task','public',file),path.join('/var/task','bera-api','public',file)];
 for(const c of candidates){try{const html=fs.readFileSync(c);res.writeHead(200,{'content-type':'text/html','content-length':html.length,'cache-control':'no-store'});return res.end(html)}catch(e){}}
 const host=String(req.headers.host||'');
 if(/^[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/i.test(host)||host==='api.beratech.loc.cc'){
  const r=await fetch('https://'+host+'/'+file,{signal:AbortSignal.timeout(15000)});
  if(r.ok){const html=Buffer.from(await r.arrayBuffer());res.writeHead(200,{'content-type':'text/html','content-length':html.length,'cache-control':'no-store'});return res.end(html)}
 }
 throw new Error('public file not found: '+file);
}
async function handler(req,res){
 const u=new URL(req.url,'http://x');let p=u.pathname;if(u.searchParams.get('__path')){const pp=u.searchParams.get('__path');p=pp==='playground'?'/playground':'/api/'+pp;u.searchParams.delete('__path')}
 res.setHeader('access-control-allow-origin','*');res.setHeader('access-control-allow-headers','content-type,range,x-api-key,authorization,x-admin-key');
 if(p.startsWith('/api/movies')||p.startsWith('/api/tryit')||p.startsWith('/api/keys')||p.startsWith('/api/account'))res.__auth=true;
 logRequest(req,res,p,u);
 if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
 try{
  if(p==='/'||p==='/index.html'||p==='/playground')return servePublic(req,res,'index.html');
  if(p==='/admin'||p==='/admin.html')return servePublic(req,res,'admin.html');
  if(p==='/api/track')return trackRoute(req,res);
  if(p.startsWith('/api/admin/')){const r=await adminRoute(req,res,u,p);if(r!==null)return r}
  if(p==='/pricing'||p==='/pricing.html')return servePublic(req,res,'pricing.html');
  if(p==='/register'||p==='/login'||p==='/account')return servePublic(req,res,'account.html');
  if(p==='/status')return servePublic(req,res,'status.html');
  if(p==='/api/status')return statusRoute(req,res);
  if(p.startsWith('/api/account/')){const r=await accountRoute(req,res,u,p);if(r!==null)return r}
  if(p==='/robots.txt'){res.writeHead(200,{'content-type':'text/plain'});return res.end('User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /account\nSitemap: https://bera-api.vercel.app/sitemap.xml\n')}
  if(p==='/sitemap.xml'){res.writeHead(200,{'content-type':'application/xml'});return res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['/','/movies','/pricing','/status','/register','/login'].map(x=>'<url><loc>https://bera-api.vercel.app'+x+'</loc></url>').join('')+'</urlset>')}
  if(p==='/movies'||p==='/movies.html')return servePublic(req,res,'movies.html');
  if(p==='/api/tryit/status'){
   const own=req.headers['x-api-key']||'';
   if(own){const rec=await lookupKeyOrTest(own);
    if(!rec||rec.revoked||Date.now()>Date.parse(rec.expiresAt))return json(res,401,{error:'key not accepted',status:!rec?'invalid':rec.revoked?'revoked':'expired',pricing:'https://bera-api.vercel.app/pricing'});
    const quota=effectiveQuota(rec),used=rec.plan==='test'?peekUsage('test:'+ipHash(ipOf(req))):peekUsage('key:'+rec.key);
    return json(res,200,{mode:'own-key',plan:rec.plan,label:rec.plan==='test'?'Test key':rec.plan,limit:quota||'unlimited',usedToday:used,remainingToday:quota?Math.max(0,quota-used):'unlimited',expiresAt:rec.expiresAt})}
   let used=peekUsage('test:'+ipHash(ipOf(req)));
   if(!used&&blob){const cur=await blobGetJson('usage/test-'+today()+'-'+ipHash(ipOf(req))+'.json');if(cur)used=cur.used||0}
   return json(res,200,{mode:'test-key',plan:'test',label:'Test key · 50 requests/day',testKeyConfigured:!!process.env.BERA_TEST_KEY,limit:TEST_PLAN.quotaPerDay,usedToday:used,remainingToday:Math.max(0,TEST_PLAN.quotaPerDay-used),note:'Try-it uses the site Test key by default (50 requests/day per IP). Paste a Starter/Yearly key for unlimited.',pricing:'https://bera-api.vercel.app/pricing'})}
  if(p==='/api/tryit'){
   if(req.method!=='GET'&&req.method!=='HEAD')return json(res,405,{error:'GET only'});
   const target=u.searchParams.get('target')||u.searchParams.get('path')||'';
   let tu;try{tu=new URL(target,'http://x')}catch(e){return json(res,400,{error:'bad path'})}
   if(!tu.pathname.startsWith('/api/movies/')||tu.pathname.includes('..'))return json(res,400,{error:'Try-it proxy only serves /api/movies/* paths'});
   const own=req.headers['x-api-key']||'';
   if(!own&&!process.env.BERA_TEST_KEY)return json(res,503,{error:'Test key not configured on server',pricing:'https://bera-api.vercel.app/pricing'});
   req.headers['x-api-key']=own||process.env.BERA_TEST_KEY;
   res.setHeader('x-bera-tryit',own?'own-key':'test-key');
   req.url=tu.pathname+tu.search;
   return handler(req,res)}
  if(p.startsWith('/api/keys/')){const r=await keysRoute(req,res,u,p);if(r!==null)return r}
  if(p==='/api/movies'||p.startsWith('/api/movies/')){if(!(await movieGate(req,res,u)))return}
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
  if(req.method==='POST'&&p==='/api/ocr'){let b='';for await(const c of req)b+=c;const {image}=JSON.parse(b||'{}');if(!image)return json(res,400,{error:'image data URI required'});
   const form=new URLSearchParams({apikey:'helloworld',base64Image:image,OCREngine:'2',scale:'true'});
   const r=await fetch('https://api.ocr.space/parse/image',{method:'POST',body:form,signal:AbortSignal.timeout(40000)});const d=await r.json();
   const text=d?.ParsedResults?.[0]?.ParsedText||'';if(!text)return json(res,502,{error:d?.ErrorMessage?.[0]||'OCR failed'});return json(res,200,{text})}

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
  if(p==='/api/download/tiktok'){const url=u.searchParams.get('url')||'';if(!url)return json(res,400,{error:'url required'});
   const d=await getJson('https://www.tikwm.com/api/?url='+enc(url));if(d.code!==0)throw new Error(d.msg||'tiktok failed');
   const x=d.data;return json(res,200,{title:x.title,author:x.author?.unique_id,cover:x.cover,video:x.play,video_hd:x.hdplay,audio:x.music,duration:x.duration})}
  if(p==='/api/download/instagram'){const url=u.searchParams.get('url')||'';const d=await getJson('https://ig.xcasper.tech/api/scrape?url='+enc(url));return json(res,200,{result:d})}
  if(p==='/api/download/facebook'){const url=u.searchParams.get('url')||'';const d=await getJson('https://fb.xcasper.tech/scrape-best?url='+enc(url));return json(res,200,{result:d})}
  if(p==='/api/audiomack/search'){const d=await getJson('https://am.xcasper.tech/api/search?q='+enc(q));return json(res,200,{query:q,count:d.count,results:d.results})}
  const amdl=p.match(/^\/api\/audiomack\/download\/(.+)$/);
  if(amdl)return proxyBinary(res,`https://am.xcasper.tech/api/download/${enc(decodeURIComponent(amdl[1]))}`,'audio/mpeg',(u.searchParams.get('title')||'song')+'.mp3');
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
  if(p==='/api/tools/shorten'){const url=u.searchParams.get('url')||'';const d=await getJson('https://is.gd/create.php?format=json&url='+enc(url));return json(res,200,{url,short:d.shorturl})}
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
    const d=await getJson('https://query.wikidata.org/sparql?query='+enc(sparql),{headers:{accept:'application/sparql-results+json','user-agent':'BeraAPI/1.0 (https://bera-api.vercel.app)'},timeout:20000});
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
    const wd=q=>getJson('https://query.wikidata.org/sparql?query='+enc(q),{headers:{accept:'application/sparql-results+json','user-agent':'BeraAPI/1.0 (https://bera-api.vercel.app)'},timeout:12000});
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
  const mbPlay=(subject,se,ep)=>cached(`mbplay:${subject.subjectId}:${se}:${ep}`,300000,()=>mbPlayRaw(subject,se,ep));
  async function mbPlayRaw(subject,se,ep){
   const domain=String(await cached('mbdomain',300000,()=>mbReq('/media-player/get-domain'))||'https://netfilm.world').replace(/\/$/,'');
   const referer=`${domain}/spa/videoPlayPage/movies/${subject.detailPath}?id=${subject.subjectId}&type=/movie/detail&detailSe=${se}&detailEp=${ep}&lang=en`;
   const data=await mbReq(`/subject/play?subjectId=${enc(subject.subjectId)}&se=${se}&ep=${ep}&detailPath=${enc(subject.detailPath)}`,{headers:{referer}});
   const streams=(data.streams||[]).filter(s=>s.url&&!s.vipLocked).map(s=>({quality:String(s.resolutions||''),format:s.format||'MP4',url:s.url,size:s.size?+s.size:null,duration:s.duration||null,codec:s.codecName||null})).sort((a,b)=>+a.quality-+b.quality);
   if(!streams.length)throw new Error('No playable streams on MovieBox for this title/episode');
   return{streams,referer,hasResource:!!data.hasResource};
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
  const isVideoSeg=b=>b&&b.length>100&&(b[0]===0x47||b.subarray(4,8).toString()==='ftyp');
 async function vidrockSegments(r,quality){
   const apiUrl=r.type==='tv'?`https://vidrock.net/api/tv/${r.tmdbId}/${r.se}/${r.ep}`:`https://vidrock.net/api/movie/${r.tmdbId}`;
   const api=await getJson(apiUrl,{timeout:8000});
   const KEY=Buffer.from('7f3e9c2a8b5d1f4e6a9c3b7d2e5f8a1c4b6d9e2f5a8c1b4d7e9f2a5c8b1d4e7f','hex');
   const dec=x=>{const e=Buffer.from(x,'base64url');const d=crypto.createDecipheriv('aes-256-gcm',KEY,e.subarray(0,12));d.setAuthTag(e.subarray(e.length-16));return Buffer.concat([d.update(e.subarray(12,e.length-16)),d.final()]).toString('utf8')};
   const order=(quality&&+quality<=480)?['Elara','Lyra','Nova','Astra','Atlas']:['Lyra','Elara','Nova','Astra','Atlas'];
   const entries=Object.entries(api).filter(([,v])=>v&&v.url).sort((a,b)=>(order.indexOf(a[0])<0?99:order.indexOf(a[0]))-(order.indexOf(b[0])<0?99:order.indexOf(b[0]))).slice(0,6);
   if(!entries.length)throw new Error('vidrock: no sources');
   const tryServer=async([name,v])=>{
     const plUrl=dec(v.url);if(!plUrl.includes('.m3u8'))throw new Error('not hls');
     const hdrs={'user-agent':UA,origin:'https://vidrock.net',referer:'https://vidrock.net/'};
     let pl=await (await fetch(plUrl,{headers:hdrs,signal:AbortSignal.timeout(6000)})).text();
     if(pl.includes('#EXT-X-STREAM-INF')){
      const lines=pl.split('\n');let best=null,bestH=0;
      for(let i=0;i<lines.length;i++){if(lines[i].startsWith('#EXT-X-STREAM-INF')){const hm=lines[i].match(/RESOLUTION=\d+x(\d+)/);const hh=hm?+hm[1]:0;const uri=(lines[i+1]||'').trim();const cap=quality?+quality:720;if(uri&&hh<=cap&&hh>=bestH){best=uri;bestH=hh}}}
      if(!best)throw new Error('no variant');
      pl=await (await fetch(new URL(best,plUrl),{headers:hdrs,signal:AbortSignal.timeout(6000)})).text();
     }
     const segs=pl.split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).map(x=>new URL(x,plUrl).href);
     if(segs.length<5)throw new Error('empty playlist');
     const s0=await fetch(segs[0],{headers:hdrs,signal:AbortSignal.timeout(8000)});if(!s0.ok)throw new Error('seg '+s0.status);
     const firstSeg=Buffer.from(await s0.arrayBuffer());if(!isVideoSeg(firstSeg))throw new Error('seg not video');
     return{segs,embed:'https://vidrock.net/',server:name,headers:hdrs,firstSeg};
   };
   // Race servers: sequential tries let one hanging server eat the whole
   // budget (Wednesday S2E2 download timed out at 25s this way).
   return Promise.any(entries.map(tryServer));
  }
 async function hlsSegments(r,quality){
   const vr=vidrockSegments(r,quality);
   const delayedVidem=new Promise((resolve,reject)=>{let done=false;vr.then(()=>{done=true},()=>{done=true});setTimeout(()=>{if(!done)videmSegments(r,quality).then(resolve,reject)},5000);vr.catch(()=>videmSegments(r,quality).then(resolve,reject))});
   try{return await Promise.any([vr,delayedVidem])}catch(e){throw e.errors?.[0]||e}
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
     const pr=await fetch('https://videm.buzz/api.php?a=play&ref='+enc(sv.ref)+'&t='+enc(Q.t),{headers:{'user-agent':UA,referer:embed},signal:AbortSignal.timeout(20000)});
     const j=await pr.json();if(!j.url)throw new Error('mint '+(j.error||pr.status));
     const plUrl=new URL(j.url,'https://videm.buzz/');
     let pl=await (await fetch(plUrl,{headers:{'user-agent':UA,referer:embed},signal:AbortSignal.timeout(10000)})).text();
     if(pl.includes('#EXT-X-STREAM-INF')){ // master: pick <=720 variant
      const lines=pl.split('\n');let best=null,bestH=0;
      for(let i=0;i<lines.length;i++){if(lines[i].startsWith('#EXT-X-STREAM-INF')){const hm=lines[i].match(/RESOLUTION=\d+x(\d+)/);const hh=hm?+hm[1]:0;const uri=(lines[i+1]||'').trim();const cap=quality?+quality:720;if(uri&&hh<=cap&&hh>=bestH){best=uri;bestH=hh}}}
      if(!best)throw new Error('HLS provider: no variant');
      pl=await (await fetch(new URL(best,plUrl),{headers:{'user-agent':UA,referer:embed},signal:AbortSignal.timeout(10000)})).text();
     }
     const segs=pl.split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')).map(x=>new URL(x,plUrl).href);
     if(segs.length<5)throw new Error('HLS provider: empty playlist');
     const s0=await fetch(segs[0],{headers:{'user-agent':UA,referer:embed},signal:AbortSignal.timeout(20000)});if(!s0.ok)throw new Error('segment HTTP '+s0.status);
     const firstSeg=Buffer.from(await s0.arrayBuffer());if(!isVideoSeg(firstSeg))throw new Error('HLS provider: segment not video');
     return{segs,embed,server:sv.name,headers:{'user-agent':UA,referer:embed},firstSeg};
    }catch(e){lastErr=e}
   }
   throw lastErr||new Error('HLS provider unavailable');
  }
 async function serveHls(res,r,inline,range,quality,resolved){
   const {segs,embed,headers:segHeaders,firstSeg:preSeg,server}=resolved||await hlsSegments(r,quality);
   const segFetch=i=>fetch(segs[i],{headers:segHeaders||{'user-agent':UA,referer:embed},signal:AbortSignal.timeout(30000)}).then(async x=>{if(!x.ok)throw new Error('segment HTTP '+x.status);return Buffer.from(await x.arrayBuffer())});
   const firstSeg=preSeg||await segFetch(0);if(!isVideoSeg(firstSeg))throw new Error('segment not video');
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
   const ordered=quality?[pickStream(r.streams,quality)]:[[...r.streams].sort((a,b)=>+a.quality-+b.quality)[0]].filter(Boolean);
   let lastErr=null;
   for(const s of ordered){
    try{return await proxyBinary(res,s.url,'video/mp4',r.name,{inline,range,timeout:3000,headers:{accept:'*/*'}})}
    catch(e){lastErr=e;if(res.headersSent)throw e}
   }
   try{
     const winner=await hlsPromise;
     return await serveHls(res,{...r,tmdbId:winner.cid},inline,range,quality,winner.resolved);
   }catch(e){lastErr=e;if(res.headersSent)throw e}
   return json(res,502,{error:'Movie proxy fetch failed ('+String(lastErr&&lastErr.message||lastErr)+'), retry',filename:r.name});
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
    if(process.env.TMDB_API_KEY&&prov){
     const d=await getJson(`https://api.themoviedb.org/3/discover/${type}?api_key=${enc(process.env.TMDB_API_KEY)}&with_watch_providers=${enc(prov)}&watch_region=${enc(u.searchParams.get('region')||'KE')}&page=${enc(page)}&sort_by=popularity.desc`);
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
    return json(res,200,{source:'moviebox-direct',subject:mbItem(subj),season:se,episode:ep,streams:play.streams,download:`/api/movies/download/${subj.subjectId}?season=${se}&episode=${ep}&quality=${u.searchParams.get('quality')||360}`})}
   const tab=sub.match(/^(movie|tv|anime|kids|nollywood|kdrama)$/);
   if(tab){const kw={movie:'movie',tv:'series',anime:'anime',kids:'kids',nollywood:'nollywood',kdrama:'korean drama'}[tab[1]];const d=await mbSearch(kw,page,24);return json(res,200,{source:'moviebox-direct',category:tab[1],results:mbItems(d)})}
   if(sub==='drama'||sub==='drama/search'){const d=await mbSearch(q||'short drama',page,24);return json(res,200,{source:'moviebox-direct',results:mbItems(d)})}
   if(sub==='sports'||sub==='sports/leagues')return json(res,501,{error:'sports not available direct yet'});
   const stm=sub.match(/^stream\/(movie|tv)\/(\d+)(?:\/(\d+)\/(\d+))?$/);
   if(stm){const r=await resolveMovie(stm[1],stm[2],stm[3],stm[4],u.searchParams);return json(res,200,{source:'moviebox-direct',title:r.meta.title,year:r.meta.year,tmdbId:stm[2],type:stm[1],season:r.se||undefined,episode:r.ep||undefined,subject:r.subject,filename:r.name,streams:r.streams})}
   const playtv=sub.match(/^play\/tv\/(\d+)\/(\d+)\/(\d+)$/);
   if(playtv){const r=await resolveMovie('tv',playtv[1],playtv[2],playtv[3],u.searchParams);return serveMovie(res,r,u.searchParams.get('quality'),true,req.headers.range)}
   const dlm=sub.match(/^download\/(movie|tv)\/(\d+)(?:\/(\d+)\/(\d+))?$/);
   if(dlm){const r=await resolveMovie(dlm[1],dlm[2],dlm[3],dlm[4],u.searchParams);return serveMovie(res,r,u.searchParams.get('quality'),false,req.headers.range)}
   const play=sub.match(/^play\/(\d{1,14})$/);
   if(play){const r=await resolveMovie('movie',play[1],null,null,u.searchParams);return serveMovie(res,r,u.searchParams.get('quality'),true,req.headers.range)}
   const dlsub=sub.match(/^(download|play)\/(\d{15,})$/);
   if(dlsub){const subj=await resolveSubject(dlsub[2],u.searchParams.get('detailPath'));
    const isTv=subj.subjectType===2;
    const se=+(u.searchParams.get('season')||(isTv?1:0)),ep=+(u.searchParams.get('episode')||(isTv?1:0));
    const play2=await mbPlay(subj,se,ep);
    const cleanTitle=String(subj.title||'movie').replace(/\s+S\d+(-S?\d+)?$/i,'');
    const name=safeName(u.searchParams.get('title')||cleanTitle)+(se?` S${String(se).padStart(2,'0')}E${String(ep).padStart(2,'0')}`:'')+'.mp4';
    return serveMovie(res,{streams:play2.streams,referer:play2.referer,name,title:cleanTitle,type:isTv?'tv':'movie',se,ep,tmdbId:u.searchParams.get('tmdbId')||undefined},u.searchParams.get('quality'),dlsub[1]==='play',req.headers.range)}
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
 }catch(e){return json(res,502,{error:String(e.message||e)})}
}
if(require.main===module)http.createServer(handler).listen(process.env.PORT||8096,()=>console.log('Bera API on '+(process.env.PORT||8096)));
module.exports=handler;module.exports.parseMpesaMessage=parseMpesaMessage;module.exports.receiptHash=receiptHash;
