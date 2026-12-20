const http=require('http'),fs=require('fs'),path=require('path');
let blob=null;try{if(process.env.BLOB_READ_WRITE_TOKEN)blob=require('@vercel/blob')}catch(e){}
const enc=encodeURIComponent,cache=new Map();
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';
function json(res,code,obj){const b=JSON.stringify({provider:'BERA TECH',creator:'Bruce Bera',success:code<400,...obj},null,2);res.writeHead(code,{'content-type':'application/json','access-control-allow-origin':'*','cache-control':'public, s-maxage=300'});res.end(b)}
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
async function handler(req,res){
 const u=new URL(req.url,'http://x');let p=u.pathname;if(u.searchParams.get('__path')){p='/api/'+u.searchParams.get('__path');u.searchParams.delete('__path')}
 res.setHeader('access-control-allow-origin','*');res.setHeader('access-control-allow-headers','content-type,range');
 if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
 try{
  if(p==='/'||p==='/index.html'){res.writeHead(200,{'content-type':'text/html'});return res.end(fs.readFileSync(path.join(__dirname,'public','index.html')))}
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
   const r=await fetch('https://text.pollinations.ai/'+enc(q),{signal:AbortSignal.timeout(30000)});const t=await r.text();if(!r.ok)throw new Error('AI HTTP '+r.status);return json(res,200,{prompt:q,response:t.trim()})}
  if(req.method==='POST'&&p==='/api/ocr'){let b='';for await(const c of req)b+=c;const {image}=JSON.parse(b||'{}');if(!image)return json(res,400,{error:'image data URI required'});
   const form=new URLSearchParams({apikey:'helloworld',base64Image:image,OCREngine:'2',scale:'true'});
   const r=await fetch('https://api.ocr.space/parse/image',{method:'POST',body:form,signal:AbortSignal.timeout(40000)});const d=await r.json();
   const text=d?.ParsedResults?.[0]?.ParsedText||'';if(!text)return json(res,502,{error:d?.ErrorMessage?.[0]||'OCR failed'});return json(res,200,{text})}
  return json(res,404,{error:'not found',docs:'/'});
 }catch(e){return json(res,502,{error:String(e.message||e)})}
}
if(require.main===module)http.createServer(handler).listen(process.env.PORT||8096,()=>console.log('Bera API on '+(process.env.PORT||8096)));
module.exports=handler;
