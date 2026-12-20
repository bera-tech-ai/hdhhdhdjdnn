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

const crypto=require('crypto');
async function getJson(url,opts={}){const r=await fetch(url,{headers:{'user-agent':UA,accept:'application/json',...(opts.headers||{})},signal:AbortSignal.timeout(opts.timeout||20000),method:opts.method||'GET',body:opts.body});const t=await r.text();let d;try{d=JSON.parse(t)}catch(e){d={raw:t.slice(0,500)}}if(!r.ok)throw new Error('upstream HTTP '+r.status+' '+String(d.error||d.message||'').slice(0,120));return d}
async function proxyBinary(res,url,ctype,filename){const r=await fetch(url,{headers:{'user-agent':UA},signal:AbortSignal.timeout(55000)});if(!r.ok)throw new Error('upstream HTTP '+r.status);res.writeHead(200,{'content-type':ctype||r.headers.get('content-type')||'application/octet-stream','access-control-allow-origin':'*',...(filename?{'content-disposition':`attachment; filename="${filename.replace(/[^\x20-\x7e]/g,'')}"; filename*=UTF-8''${enc(filename)}`}:{})});for await(const ch of r.body)res.write(ch);res.end()}
function stripTags(x){return String(x||'').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").trim()}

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

  // Movies: MovieBox catalogue + TMDB catalogue (proxied, provider fields stripped)
  const mb=async(path)=>{const d=await cached('mb:'+path,300000,()=>getJson('https://movieapi.xcasper.tech'+path,{timeout:45000}));const {provider,creator,code,...rest}=d;return rest};
  const cine=async(path)=>{const d=await cached('cine:'+path,300000,()=>getJson('https://cine.xcasper.tech'+path,{timeout:45000}));return d.result??d};
  const movieName=async(type,id,season,episode,override)=>{if(override)return safeName(override)+'.mp4';try{const d=await cine(`/api/${type}/${id}`);const t=safeName(d.title||d.name||'');if(t)return t+(type==='tv'&&season?` S${String(season).padStart(2,'0')}E${String(episode).padStart(2,'0')}`:'')+'.mp4'}catch(e){}return 'movie.mp4'};
  if(p.startsWith('/api/movies/')){
   const sub=p.slice(12),page=u.searchParams.get('page')||'1';
   if(sub==='search'){const kw=u.searchParams.get('q')||u.searchParams.get('keyword')||'';if(!kw)return json(res,400,{error:'q required'});return json(res,200,{source:'moviebox',...(await mb(`/api/search?keyword=${enc(kw)}&page=${enc(page)}&perPage=24`))})}
   if(sub==='suggest')return json(res,200,{source:'moviebox',...(await mb('/api/search/suggest?keyword='+enc(q)))});
   if(sub==='trending'){if(u.searchParams.get('source')==='tmdb')return json(res,200,{source:'tmdb',result:await cine('/api/trending')});return json(res,200,{source:'moviebox',...(await mb(`/api/trending?page=0&perPage=18`))})}
   if(sub==='hot')return json(res,200,{source:'moviebox',...(await mb('/api/hot'))});
   if(sub==='home'){if(u.searchParams.get('source')==='tmdb')return json(res,200,{source:'tmdb',result:await cine('/api/home')});return json(res,200,{source:'moviebox',...(await mb('/api/homepage'))})}
   if(sub==='detail'){const id=u.searchParams.get('subjectId')||u.searchParams.get('id');if(!id)return json(res,400,{error:'subjectId required'});return json(res,200,{source:'moviebox',...(await mb('/api/detail?subjectId='+enc(id)))})}
   if(sub==='stream'){const id=u.searchParams.get('subjectId')||u.searchParams.get('id');if(!id)return json(res,400,{error:'subjectId required'});return json(res,200,{source:'moviebox',...(await mb('/api/bff/stream?subjectId='+enc(id)))})}
   if(sub==='download-links'){const id=u.searchParams.get('subjectId')||u.searchParams.get('id');if(!id)return json(res,400,{error:'subjectId required'});return json(res,200,{source:'moviebox',...(await mb('/api/download-links?subjectId='+enc(id)))})}
   const dl=sub.match(/^download\/(\d+)$/);if(dl)return proxyBinary(res,`https://movieapi.xcasper.tech/api/cdn/download/${dl[1]}?quality=${enc(u.searchParams.get('quality')||'720')}`,'video/mp4',(u.searchParams.get('title')||'movie')+'.mp4');
   const tab=sub.match(/^(movie|tv|anime|kids|nollywood)$/);if(tab)return json(res,200,{source:'moviebox',category:tab[1],...(await mb(`/api/app-tabs/${tab[1]}?pageNum=${enc(page)}&pageSize=20`))});
   if(sub==='drama')return json(res,200,{source:'moviebox',...(await mb('/api/dramabox/homepage'))});
   if(sub==='drama/search')return json(res,200,{source:'moviebox',...(await mb('/api/dramabox/search?keyword='+enc(q)))});
   if(sub==='kdrama')return json(res,200,{source:'moviebox',...(await mb(`/api/kdrama?page=${enc(page)}&perPage=28`))});
   if(sub==='sports')return json(res,200,{source:'moviebox',...(await mb('/api/live/mobile/matches?leagueId=0&sortStartTime=0&pageSize=20&getDirection=0'))});
   if(sub==='sports/leagues')return json(res,200,{source:'moviebox',...(await mb('/api/live/leagues'))});
   if(sub==='discover')return json(res,200,{source:'tmdb',result:await cine(`/api/discover?type=${enc(u.searchParams.get('type')||'movie')}&page=${enc(page)}`)});
   if(sub==='tmdb/trending')return json(res,200,{source:'tmdb',result:await cine('/api/movies?kind=popular&page='+enc(page))});
   if(sub==='tmdb/search')return json(res,200,{source:'tmdb',result:await cine('/api/search?q='+enc(q))});
   if(sub==='genres')return json(res,200,{source:'tmdb',result:await cine('/api/genres?type='+enc(u.searchParams.get('type')||'movie'))});
   if(sub==='providers')return json(res,200,{source:'tmdb',result:await cine('/api/providers?type='+enc(u.searchParams.get('type')||'movie'))});

   if(sub==='status')return json(res,200,{source:'tmdb',result:await cine('/api/status')});
   if(sub==='top10')return json(res,200,{source:'tmdb',result:await cine('/api/top10')});
   if(sub==='bulletin')return json(res,200,{source:'tmdb',result:await cine('/api/bulletin')});
   if(sub==='lists')return json(res,200,{source:'tmdb',result:await cine('/api/lists')});
   const lst=sub.match(/^lists\/([\w-]+)$/);if(lst)return json(res,200,{source:'tmdb',result:await cine(`/api/lists/${lst[1]}?limit=${enc(u.searchParams.get('limit')||'25')}&offset=${enc(u.searchParams.get('offset')||'0')}`)});
   if(sub==='series')return json(res,200,{source:'tmdb',result:await cine('/api/series?kind='+enc(u.searchParams.get('kind')||'popular')+'&page='+enc(page))});
   if(sub==='list')return json(res,200,{source:'tmdb',result:await cine('/api/movies?kind='+enc(u.searchParams.get('kind')||'popular')+'&page='+enc(page))});
   const season=sub.match(/^tv\/(\d+)\/season\/(\d+)$/);if(season)return json(res,200,{source:'tmdb',result:await cine(`/api/tv/${season[1]}/season/${season[2]}`)});
   const ins=sub.match(/^insights\/(movie|tv)\/(\d+)$/);if(ins)return json(res,200,{source:'tmdb',result:await cine(`/api/insights/${ins[1]}/${ins[2]}`)});
   const stm=sub.match(/^stream\/(movie|tv)\/(\d+)(?:\/(\d+)\/(\d+))?$/);if(stm)return json(res,200,{source:'tmdb',result:await cine('/api/stream/'+stm[1]+'/'+stm[2]+(stm[3]?`/${stm[3]}/${stm[4]}`:''))});
   const playtv=sub.match(/^play\/tv\/(\d+)\/(\d+)\/(\d+)$/);if(playtv)return proxyBinary(res,`https://cine.xcasper.tech/api/play/tv/${playtv[1]}/${playtv[2]}/${playtv[3]}`,'video/mp4',await movieName('tv',playtv[1],playtv[2],playtv[3],u.searchParams.get('title')));
   const dlm=sub.match(/^download\/(?:(movie|tv)\/)?(\d+)(?:\/(\d+)\/(\d+))?$/);if(dlm&&dlm[1])return proxyBinary(res,'https://cine.xcasper.tech/api/download/'+(dlm[1]==='tv'?`tv/${dlm[2]}/${dlm[3]}/${dlm[4]}`:dlm[2]),'video/mp4',await movieName(dlm[1],dlm[2],dlm[3],dlm[4],u.searchParams.get('title')));
   const tm=sub.match(/^(movie|tv|person)\/(\d+)$/);if(tm)return json(res,200,{source:'tmdb',result:await cine(`/api/${tm[1]}/${tm[2]}`)});
   const play=sub.match(/^play\/(\d+)$/);if(play)return proxyBinary(res,'https://cine.xcasper.tech/api/play/'+play[1],'video/mp4',await movieName('movie',play[1],null,null,u.searchParams.get('title')));
  }

  return json(res,404,{error:'not found',docs:'/'});
 }catch(e){return json(res,502,{error:String(e.message||e)})}
}
if(require.main===module)http.createServer(handler).listen(process.env.PORT||8096,()=>console.log('Bera API on '+(process.env.PORT||8096)));
module.exports=handler;
