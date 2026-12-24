'use strict';
// Bera Songs — lightweight plain-Node server (no dependencies, low RAM for VPS)
const http = require('http');
const fs = require('fs');
const path = require('path');
const PORT = process.env.PORT || 8095;
const PUB = path.join(__dirname, 'public');
const lyricVideos=require('./lyric-videos');
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.svg':'image/svg+xml', '.ico':'image/x-icon' };

const jsonCache=new Map();
async function proxyJson(res, url, opts, retries=0) {
  const cacheable=!opts||!opts.method||opts.method==='GET';
  if(cacheable&&jsonCache.has(url)){const c=jsonCache.get(url);if(Date.now()-c.t<3600000){res.writeHead(200,{'content-type':'application/json','x-bera-cache':'hit'});return res.end(c.body);}}
  try {
    const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(opts&&opts.timeoutMs||60000), headers:{'user-agent':'BeraSongs/1.0', ...(opts&&opts.headers||{})} });
    const text = await r.text();
    let data=null; try{ data=JSON.parse(text); }catch(e){}
    // Upstream sometimes returns HTML error pages (429/502) — never pass HTML to frontend JSON parser
    if(!data){
      if(retries>0){ await new Promise(s=>setTimeout(s,3000)); return proxyJson(res,url,opts,retries-1); }
      res.writeHead(502,{'content-type':'application/json'});
      return res.end(JSON.stringify({success:false,error:'Service busy, try again in a minute (upstream '+r.status+')'}));
    }
    if((r.status===429||/429/.test(String(data.error||''))) && retries>0){ await new Promise(s=>setTimeout(s,8000)); return proxyJson(res,url,opts,retries-1); }
    if(r.status===429||/429/.test(String(data.error||''))){ res.writeHead(429,{'content-type':'application/json'}); return res.end(JSON.stringify({success:false,error:'Service busy right now — wait 1 minute and try again'})); }
    if(data&&typeof data==='object'){delete data.provider;delete data.creator;delete data.developer;delete data.owner;}
    const body=JSON.stringify(data);
    if(cacheable&&r.status===200)jsonCache.set(url,{t:Date.now(),body});
    res.writeHead(r.status, {'content-type':'application/json','cache-control':'public, s-maxage=600, stale-while-revalidate=3600'});
    res.end(body);
  } catch(e){
    if(retries>0){ await new Promise(s=>setTimeout(s,3000)); return proxyJson(res,url,opts,retries-1); }
    res.writeHead(502,{'content-type':'application/json'}); res.end(JSON.stringify({success:false,error:String(e.message||e)}));
  }
}

const CACHE=process.env.VERCEL?'/tmp/bera-cache':path.join(__dirname,'.cache'); try{fs.mkdirSync(CACHE,{recursive:true});}catch(e){}
function safeName(n){return String(n||'song').replace(/[^\w \-().]/g,'').trim().slice(0,80)||'song';}
function serveFile(req,res,file,type,downloadName){
  const size=fs.statSync(file).size; const range=req.headers.range;
  const h={'content-type':type,'accept-ranges':'bytes','cache-control':'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400','cdn-cache-control':'public, s-maxage=604800, immutable','vercel-cdn-cache-control':'public, s-maxage=604800, immutable'};
  if(downloadName)h['content-disposition']=`attachment; filename="${safeName(downloadName)}"`;
  if(range){const m=/bytes=(\d*)-(\d*)/.exec(range);let a=m&&m[1]?+m[1]:0;let b=m&&m[2]?+m[2]:size-1;
    if(a===0&&!(m&&m[2])){h['content-length']=size;res.writeHead(200,h);return fs.createReadStream(file).pipe(res);}
    if(a>=size){res.writeHead(416,{'content-range':`bytes */${size}`});return res.end();}
    b=Math.min(b,size-1);h['content-range']=`bytes ${a}-${b}/${size}`;h['content-length']=b-a+1;
    res.writeHead(206,h);return fs.createReadStream(file,{start:a,end:b}).pipe(res);}
  h['content-length']=size;res.writeHead(200,h);fs.createReadStream(file).pipe(res);
}
const inflight=new Map();
// Persistent cache: Vercel Blob (connected store bera-songs-cache). Convert once, play instant forever.
let blob=null; try{ if(process.env.BLOB_READ_WRITE_TOKEN) blob=require('@vercel/blob'); }catch(e){}
let blobDead=false; // store suspended (quota, 2026-12-22): fail fast, never hold a stream open
const blobKey=id=>'songs/'+id.replace(/[^\w.-]/g,'_')+'.mp3';
const withTimeout=(pr,ms)=>Promise.race([pr,new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout')),ms))]);
async function blobUrl(id){ if(!blob||blobDead)return null; try{ const h=await withTimeout(blob.head(blobKey(id)),3000); return h&&h.size>10000?h.url:null; }catch(e){ blobDead=true; return null; } }
async function blobPut(id,buf){ if(!blob||blobDead||!buf||buf.length<10000)return; try{ await withTimeout(blob.put(blobKey(id),buf,{access:'public',contentType:'audio/mpeg',addRandomSuffix:false,allowOverwrite:true,cacheControlMaxAge:31536000}),5000); }catch(e){ blobDead=true; } }
async function serveBlob(req,res,url,type,downloadName){
  const headers={}; if(req.headers.range)headers.range=req.headers.range;
  const r=await fetch(url,{headers});
  if(!r.ok&&r.status!==206)throw new Error('blob '+r.status);
  const h={'content-type':type,'accept-ranges':'bytes','cache-control':'public, max-age=86400, s-maxage=604800','x-bera-cache':'blob'};
  if(downloadName)h['content-disposition']=`attachment; filename="${safeName(downloadName)}"`;
  const cl=r.headers.get('content-length'); if(cl)h['content-length']=cl;
  const cr=r.headers.get('content-range'); if(cr)h['content-range']=cr;
  res.writeHead(r.status===206?206:200,h);
  const {Readable}=require('stream'); Readable.fromWeb(r.body).pipe(res);
}
// Race working converters in parallel; first real audio response wins, loser aborted.
// Measured 2026-12-20: ytv mp3 TTFB 11.2s vs ytm 17.4s same song; s1/s2/s3 fail, /player LOGIN_REQUIRED.
async function raceFetch(urls){
  const ctrls=urls.map(()=>new AbortController());
  const tries=urls.map((url,i)=>fetch(url,{headers:{'user-agent':'BeraSongs/1.0'},signal:AbortSignal.any([ctrls[i].signal,AbortSignal.timeout(45000)])})
    .then(r=>{if(!r.ok||!r.body||!/audio|video|octet/.test(r.headers.get('content-type')||''))throw new Error('upstream '+r.status);return {r,i};}));
  try{const {r,i}=await Promise.any(tries);ctrls.forEach((c,j)=>{if(j!==i)c.abort();});return r;}
  catch(e){throw new Error('all converters busy');}
}
function audioUrls(id){return [`https://ytm.xcasper.tech/api/s4/${enc(id)}`,`https://ytv.xcasper.tech/api/s4/${enc(id)}`,`https://ytv.xcasper.tech/api/download/${enc(id)}?format=mp3&bitrate=128`];} // s4 measured 7.4s TTFB vs ytv128 11.2s, ytm 17.4s (2026-12-20)

// Instant direct stream (2026-12-22): InnerTube VISIONOS client + visitorData returns
// plain googlevideo audio URLs (itag 140 m4a) even from datacenter IPs, where
// ANDROID/IOS/WEB_REMIX/ANDROID_VR all return LOGIN_REQUIRED bot-wall.
// Measured: resolve ~250-300ms, stream headers ~1.8-2.6s from VM egress vs
// converter TTFB 11-20s. visitorData is required (without it: LOGIN_REQUIRED).
const VIS_UA='com.google.ios.youtube/20.10.4 (RealityDevice14,1; U; CPU visionOS 2_0_1 like Mac OS X;)';
let visitorData=null, visitorDataAt=0, visitorInflight=null;
async function getVisitorData(force){
  if(!force&&visitorData&&Date.now()-visitorDataAt<3600000)return visitorData;
  if(visitorInflight)return visitorInflight;
  visitorInflight=(async()=>{
    const r=await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false',{method:'POST',
      headers:{'content-type':'application/json','user-agent':'Mozilla/5.0',origin:'https://music.youtube.com',referer:'https://music.youtube.com/'},
      body:JSON.stringify({context:{client:{clientName:'WEB_REMIX',clientVersion:'1.20250310.01.00',hl:'en',gl:'US'}},query:'song'}),
      signal:AbortSignal.timeout(10000)});
    const d=await r.json().catch(()=>null);
    const vd=d&&d.responseContext&&d.responseContext.visitorData;
    if(!vd)throw new Error('no visitorData');
    visitorData=vd; visitorDataAt=Date.now(); return vd;
  })().finally(()=>{visitorInflight=null;});
  return visitorInflight;
}
const directCache=new Map(); // id -> {url,type,clen,at}
let directDeadUntil=0; // Vercel iad1 IP bot-walled 2026-12-22: don't tax every play
async function resolveDirect(id,force){
  const c=directCache.get(id);
  if(!force&&c&&Date.now()-c.at<4*3600000)return c;
  for(let attempt=0;attempt<2;attempt++){
    const vd=await getVisitorData(attempt>0);
    const r=await fetch('https://music.youtube.com/youtubei/v1/player?prettyPrint=false',{method:'POST',
      headers:{'content-type':'application/json','user-agent':VIS_UA,'x-goog-visitor-id':vd},
      body:JSON.stringify({context:{client:{clientName:'VISIONOS',clientVersion:'1.02',deviceMake:'Apple',deviceModel:'RealityDevice14,1',osName:'visionOS',osVersion:'2.0.1.21N301',hl:'en',gl:'US',utcOffsetMinutes:0}},videoId:id,contentCheckOk:true,racyCheckOk:true}),
      signal:AbortSignal.timeout(10000)});
    const d=await r.json().catch(()=>null);
    const fmts=((d&&d.streamingData&&d.streamingData.adaptiveFormats)||[]).filter(f=>/^audio/.test(f.mimeType||'')&&f.url&&!f.drmFamilies);
    const f=fmts.find(x=>x.itag===140)||fmts.find(x=>x.itag===251)||fmts[0];
    if(f){const out={url:f.url,type:(f.mimeType||'audio/mp4').split(';')[0],clen:+(f.contentLength||0),at:Date.now()};
      directCache.set(id,out); return out;}
    if(attempt===0)continue; // stale visitorData: refresh once
    throw new Error('direct '+(d&&d.playabilityStatus&&d.playabilityStatus.status||r.status));
  }
}
async function directStream(req,res,id){
  if(Date.now()<directDeadUntil)throw new Error('direct circuit open');
  const range=req.headers.range;
  const m=range&&/bytes=(\d*)-(\d*)/.exec(range);
  const start=m&&m[1]?+m[1]:0;
  let lastErr=null;
  for(let attempt=0;attempt<2;attempt++){
    try{
      const d=await resolveDirect(id,attempt>0);
      const headers={'user-agent':VIS_UA};
      if(range&&!(start===0&&!m?.[2]))headers.range=range;
      const r=await fetch(d.url,{headers,signal:AbortSignal.timeout(30000)});
      if(!r.ok&&r.status!==206)throw new Error('googlevideo '+r.status);
      const h={'content-type':r.headers.get('content-type')||d.type,'accept-ranges':'bytes','x-bera-source':'direct','x-bera-cache':'direct'};
      if(start===0&&!m?.[2]){ // full body from 0: edge-cache it so repeats/seeks are instant
        h['cache-control']='public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400';
        h['cdn-cache-control']='public, s-maxage=604800, immutable';
        h['vercel-cdn-cache-control']='public, s-maxage=604800, immutable';
      } else h['cache-control']='no-store';
      const cl=r.headers.get('content-length'); if(cl)h['content-length']=cl;
      const cr=r.headers.get('content-range'); if(cr)h['content-range']=cr;
      res.writeHead(r.status===206?206:200,h);
      const {Readable}=require('stream');
      const src=Readable.fromWeb(r.body);
      req.on('close',()=>{try{src.destroy();}catch(e){}});
      src.on('error',()=>{try{res.end();}catch(e){}});
      src.pipe(res);
      return true;
    }catch(e){ lastErr=e; directCache.delete(id); if(res.headersSent)return true; }
  }
  directDeadUntil=Date.now()+600000;
  throw lastErr||new Error('direct failed');
}
async function cachedStream(req,res,urls,cacheKey,type,downloadName){
  const songId=cacheKey.replace(/\.mp3$/,'');
  const bu=await blobUrl(songId); if(bu){ try{ return await serveBlob(req,res,bu,type,downloadName); }catch(e){} }
  const file=path.join(CACHE,cacheKey.replace(/[^\w.-]/g,'_'));
  if(fs.existsSync(file)&&fs.statSync(file).size>10000)return serveFile(req,res,file,type,downloadName);
  if(inflight.has(cacheKey)){try{await inflight.get(cacheKey);}catch(e){}
    if(fs.existsSync(file)&&fs.statSync(file).size>10000)return serveFile(req,res,file,type,downloadName);}
  try{
    const r=await raceFetch(Array.isArray(urls)?urls:[urls]);
    if(!r.ok||!r.body)throw new Error('upstream '+r.status);
    const rangeM=req.headers.range&&/bytes=(\d+)-/.exec(req.headers.range);
    const tmp=file+'.part';const ws=fs.createWriteStream(tmp);
    const {Readable}=require('stream');const src=Readable.fromWeb(r.body);
    const chunks=[]; src.on('data',c=>chunks.push(c));
    src.pipe(ws);
    if(rangeM&&+rangeM[1]>0){ // cold seek: buffer full conversion, then proper 206
      await new Promise((resolve,reject)=>{src.on('end',resolve);src.on('error',reject);});
      const buf=Buffer.concat(chunks);
      if(buf.length>10000){try{fs.writeFileSync(file,buf);}catch(e){} blobPut(songId,buf).catch(()=>{});}
      if(fs.existsSync(file)&&fs.statSync(file).size>10000)return serveFile(req,res,file,type,downloadName);
      throw new Error('seek buffer failed');
    }
    const h={'content-type':type,'accept-ranges':'bytes','cache-control':'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400','cdn-cache-control':'public, s-maxage=604800, immutable','vercel-cdn-cache-control':'public, s-maxage=604800, immutable','x-bera-source':'converter'};
    if(downloadName)h['content-disposition']=`attachment; filename="${safeName(downloadName)}"`;
    const cl=r.headers.get('content-length'); if(cl)h['content-length']=cl;
    res.writeHead(200,h);
    src.on('end',()=>{ try{res.end();}catch(e){} blobPut(songId,Buffer.concat(chunks)).catch(()=>{}); }); // end first: suspended Blob must never hold stream open
    src.pipe(res,{end:false});
    ws.on('finish',()=>{try{if(fs.statSync(tmp).size>10000)fs.renameSync(tmp,file);else fs.unlinkSync(tmp);}catch(e){}});
    src.on('error',()=>{try{ws.destroy();fs.unlinkSync(tmp);res.end();}catch(e){}});
  }catch(e){ if(!res.headersSent){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({success:false,error:'Stream busy, try again'}));} }
}
async function proxyStream(req,res,url,downloadName){
  try{
    const r=await raceFetch(Array.isArray(url)?url:[url]);
    const h={'content-type':r.headers.get('content-type')||'application/octet-stream','accept-ranges':'bytes'};
    if(downloadName)h['content-disposition']=`attachment; filename="${safeName(downloadName)}"`;
    else{const cd=r.headers.get('content-disposition');if(cd)h['content-disposition']=cd;}
    const cl=r.headers.get('content-length'); if(cl)h['content-length']=cl;
    res.writeHead(200,h);
    const {Readable}=require('stream'); Readable.fromWeb(r.body).pipe(res);
  }catch(e){ if(!res.headersSent){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({success:false,error:'Download failed, try again'}));} }
}
function readBody(req){return new Promise((resolve,reject)=>{let s=0;const c=[];req.on('data',d=>{s+=d.length;if(s>15*1024*1024){reject(new Error('too large'));req.destroy();}c.push(d);});req.on('end',()=>resolve(Buffer.concat(c).toString()));req.on('error',reject);});}
const enc=encodeURIComponent;

async function handler(req,res){
  const u=new URL(req.url,'http://x'); let p=u.pathname; if(u.searchParams.get('__path')){p='/api/'+u.searchParams.get('__path');u.searchParams.delete('__path');}
  res.setHeader('access-control-allow-origin','*');
  res.setHeader('access-control-allow-headers','content-type,range');
  res.setHeader('access-control-expose-headers','content-length,content-range,content-disposition');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  if(p.startsWith('/api/prewarm/')){const id=p.split('/').pop();
    try{ await resolveDirect(id); }catch(e){}
    res.writeHead(202,{'content-type':'application/json'});return res.end(JSON.stringify({success:true,prewarming:id}));}
  try{
    if(p==='/lyrics-video'){res.writeHead(200,{'content-type':'text/html','cache-control':'no-cache'});return res.end(fs.readFileSync(path.join(PUB,'lyrics-video.html')));}
    if(p.startsWith('/api/lyric-video/')&&await lyricVideos.handle(req,res,p,u,PORT))return;
    if(p==='/api/cron-prewarm'){
      const ids=new Set();
      for(const src of ['https://ytm.xcasper.tech/api/home','https://ytm.xcasper.tech/api/search?q='+enc('top songs'),'https://ytm.xcasper.tech/api/search?q='+enc('Juice WRLD'),'https://ytm.xcasper.tech/api/search?q='+enc('Kenya top songs')]){
        try{const d=await (await fetch(src,{signal:AbortSignal.timeout(20000)})).json();
          (d.shelves||[]).forEach(sh=>(sh.items||[]).forEach(i=>{if(i.id&&i.type==='song'&&ids.size<3)ids.add(i.id);}));
          (d.results||[]).forEach(i=>{if(i.id&&i.type==='song'&&ids.size<3)ids.add(i.id);});}catch(e){}
      }
      const list=[...ids]; let done=0,cached=0;
      await Promise.all(list.map(async id=>{
        if(await blobUrl(id)){cached++;return;}
        try{const r=await raceFetch(audioUrls(id));const buf=Buffer.from(await r.arrayBuffer());
          if(buf.length>10000){await blobPut(id,buf);done++;}}catch(e){}
      }));
      res.writeHead(200,{'content-type':'application/json'});
      return res.end(JSON.stringify({success:true,prewarmed:done,alreadyCached:cached,total:list.length,blob:!!blob}));}
    if(p==='/api/health')return proxyJson(res,'https://ytm.xcasper.tech/api/health');
    if(p==='/api/music/search'){getVisitorData().catch(()=>{});return proxyJson(res,`https://ytm.xcasper.tech/api/search?q=${enc(u.searchParams.get('q')||'')}`);}
    if(p==='/api/music/suggestions')return proxyJson(res,`https://ytm.xcasper.tech/api/suggestions?q=${enc(u.searchParams.get('q')||'')}`);
    if(p==='/api/music/charts')return proxyJson(res,'https://ytm.xcasper.tech/api/charts');
    if(p==='/api/music/home'){getVisitorData().catch(()=>{});return proxyJson(res,'https://ytm.xcasper.tech/api/home');}
    if(p==='/api/music/moods')return proxyJson(res,'https://ytm.xcasper.tech/api/moods');
    if(p==='/api/music/explore')return proxyJson(res,'https://ytm.xcasper.tech/api/explore');
    if(p==='/api/music/new-releases')return proxyJson(res,'https://ytm.xcasper.tech/api/new-releases');
    if(p.startsWith('/api/music/artist/'))return proxyJson(res,`https://ytm.xcasper.tech/api/artist/${enc(p.split('/').pop())}`);
    if(p.startsWith('/api/music/album/'))return proxyJson(res,`https://ytm.xcasper.tech/api/album/${enc(p.split('/').pop())}`);
    if(p.startsWith('/api/music/playlist/'))return proxyJson(res,`https://ytm.xcasper.tech/api/playlist/${enc(p.split('/').pop())}`);
    if(p.startsWith('/api/radio/')){const id=enc(p.split('/').pop());return proxyJson(res,`https://ytm.xcasper.tech/api/next?videoId=${id}&playlistId=RDAMVM${id}`);}
    if(p.startsWith('/api/music/lyrics/'))return proxyJson(res,`https://ytm.xcasper.tech/api/lyrics/${enc(p.split('/').pop())}`);
    if(p.startsWith('/api/stream/')||p.startsWith('/api/download/')){
      // Old APKs built /api/download/<id>&title=... (missing '?'): unglue params
      let rawSeg=p.split('/').pop();const amp=rawSeg.indexOf('&');
      if(amp>=0){for(const kv of rawSeg.slice(amp+1).split('&')){const eq=kv.indexOf('=');
        if(eq>0&&!u.searchParams.has(kv.slice(0,eq)))u.searchParams.set(kv.slice(0,eq),decodeURIComponent(kv.slice(eq+1)));}rawSeg=rawSeg.slice(0,amp);}
      const rawId=decodeURIComponent(rawSeg);const id=enc(rawId);const f=u.searchParams.get('format');
      const dl=p.startsWith('/api/download/')||u.searchParams.get('dl')==='1';
      const title=u.searchParams.get('title')||rawId;
      if(f==='mp4')return proxyStream(req,res,[`https://ytv.xcasper.tech/api/download/${id}?format=mp4&quality=720`,`https://ytm.xcasper.tech/api/download/${id}?format=mp4`],dl?title+'.mp4':null);
      if(!dl&&u.searchParams.get('src')!=='convert'){
        const file=path.join(CACHE,(rawId+'.mp3').replace(/[^\w.-]/g,'_'));
        if(fs.existsSync(file)&&fs.statSync(file).size>10000)return serveFile(req,res,file,'audio/mpeg',null);
        try{ return await directStream(req,res,rawId); }catch(e){ if(res.headersSent)return; console.log('direct failed',rawId,String(e&&e.message||e)); try{res.setHeader('x-bera-direct-error',String(e&&e.message||e).slice(0,120));}catch(_){} }
      }
      return cachedStream(req,res,audioUrls(rawId),rawId+'.mp3','audio/mpeg',dl?title+'.mp3':null);}
    if(p.startsWith('/api/video/download/')){const raw=p.split('/').pop();const id=enc(raw);const fmt=u.searchParams.get('format')||'mp4';const title=u.searchParams.get('title');
      // Fastest measured first, fallback raced: mp3 ytv(bitrate)+ytm; mp4 ytv(quality)+ytm
      const urls=fmt==='mp3'
        ?[`https://ytv.xcasper.tech/api/download/${id}?format=mp3&bitrate=${enc(u.searchParams.get('bitrate')||'128')}`,`https://ytm.xcasper.tech/api/download/${id}`]
        :[`https://ytv.xcasper.tech/api/download/${id}?format=mp4&quality=${enc(u.searchParams.get('quality')||'720')}`,`https://ytm.xcasper.tech/api/download/${id}?format=mp4`];
      return proxyStream(req,res,urls,title?title+'.'+fmt:null);}
    if(p.startsWith('/api/audiomack/download/'))return proxyStream(req,res,`https://am.xcasper.tech/api/download/${enc(p.split('/').pop())}`,(u.searchParams.get('title')||'song')+'.mp3');
    if(p==='/api/video/search')return proxyJson(res,`https://ytv.xcasper.tech/api/search?q=${enc(u.searchParams.get('q')||'')}`);
    if(p==='/api/audiomack/search')return proxyJson(res,`https://am.xcasper.tech/api/search?q=${enc(u.searchParams.get('q')||'')}`);
    if(p==='/api/synced-lyrics'){
      let title=u.searchParams.get('title')||'',artist=(u.searchParams.get('artist')||'').split('•')[0].trim();
      const dash=title.split(/\s[-–—]\s/); if(dash.length>1&&!artist){artist=dash[0].trim();title=dash.slice(1).join(' - ');}
      title=title.replace(/\([^)]*\)|\[[^\]]*\]/g,'').replace(/\b(official|music|video|audio|lyrics?|hd|4k|visualizer|remaster(ed)?)\b/gi,'').replace(/\s+/g,' ').trim();
      artist=artist.replace(/\bVEVO\b|\s-\sTopic$/gi,'').trim();
      const ck='lyr:'+title+'|'+artist;
      if(jsonCache.has(ck)){res.writeHead(200,{'content-type':'application/json','x-bera-cache':'hit'});return res.end(jsonCache.get(ck).body);}
      const send=lines=>{const body=JSON.stringify({success:true,result:{track:title,artist,lines,lineCount:lines.length}});
        jsonCache.set(ck,{t:Date.now(),body});res.writeHead(200,{'content-type':'application/json'});res.end(body);};
      try{const r=await fetch(`https://lyricsdev.xcasper.tech/api/lyrics?title=${enc(title)}&artist=${enc(artist)}`,{signal:AbortSignal.timeout(20000)});
        const d=await r.json().catch(()=>null);const lines=d&&d.result&&d.result.lines;
        if(r.ok&&lines&&lines.length)return send(lines);}catch(e){}
      try{const r=await fetch(`https://lrclib.net/api/get?track_name=${enc(title)}&artist_name=${enc(artist)}`,{headers:{'user-agent':'BeraSongs/1.0'},signal:AbortSignal.timeout(20000)});
        const d=await r.json().catch(()=>null);
        if(r.ok&&d&&d.syncedLyrics){const lines=d.syncedLyrics.split(/\r?\n/).map(l=>{const m=/\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)/.exec(l);
          return m?{time:+m[1]*60+ +m[2],text:m[3]}:null;}).filter(x=>x&&x.text);
          if(lines.length)return send(lines);}}catch(e){}
      res.writeHead(404,{'content-type':'application/json'});
      return res.end(JSON.stringify({success:false,error:'Synced lyrics not found'}));}
    if(p==='/api/shazam')return proxyJson(res,`https://shazam.xcasper.tech/api/identify?url=${enc(u.searchParams.get('url')||'')}`);
    if(p==='/api/link'){
      const link=u.searchParams.get('url')||'';
      let target=null;
      if(/tiktok\.com/.test(link))target=`https://tk.xcasper.tech/api/scrape?url=${enc(link)}`;
      else if(/instagram\.com/.test(link))target=`https://ig.xcasper.tech/api/scrape?url=${enc(link)}`;
      else if(/facebook\.com|fb\.watch/.test(link))target=`https://fb.xcasper.tech/scrape-best?url=${enc(link)}`;
      if(!target){res.writeHead(400,{'content-type':'application/json'});return res.end(JSON.stringify({success:false,error:'Paste a TikTok, Instagram or Facebook link'}));}
      return proxyJson(res,target);
    }
    if(req.method==='POST'&&['/api/transcribe','/api/vocal'].includes(p)){
      const body=await readBody(req);
      const target=p==='/api/transcribe'?'https://ais.xcasper.tech/api/transcribe':'https://ais.xcasper.tech/api/vocal/split';
      return proxyJson(res,target,{method:'POST',headers:{'content-type':'application/json'},body,timeoutMs:60000});
    }
    // static
    let file=p==='/'?'index.html':p.slice(1);
    if(file.includes('..')){res.writeHead(403);return res.end();}
    const fp=path.join(PUB,file);
    fs.readFile(fp,(e,data)=>{ if(e){res.writeHead(404);return res.end('Not found');}
      res.writeHead(200,{'content-type':MIME[path.extname(fp)]||'application/octet-stream','cache-control':'no-cache'});res.end(data);});
  }catch(e){res.writeHead(500,{'content-type':'application/json'});res.end(JSON.stringify({success:false,error:String(e.message||e)}));}
}
if(require.main===module){http.createServer(handler).listen(PORT,()=>console.log(`Bera Songs on http://localhost:${PORT}`));}
module.exports=handler;
