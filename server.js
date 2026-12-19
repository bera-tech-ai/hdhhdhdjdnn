'use strict';
// Bera Songs — lightweight plain-Node server (no dependencies, low RAM for VPS)
const http = require('http');
const fs = require('fs');
const path = require('path');
const PORT = process.env.PORT || 8095;
const PUB = path.join(__dirname, 'public');
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.svg':'image/svg+xml', '.ico':'image/x-icon' };

async function proxyJson(res, url, opts, retries=0) {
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
    if(r.status===429||/429/.test(String(data.error||''))){ res.writeHead(429,{'content-type':'application/json'}); return res.end(JSON.stringify({success:false,error:'OCR busy right now — wait 1 minute and upload again'})); }
    if(data&&typeof data==='object'){delete data.provider;delete data.creator;delete data.developer;delete data.owner;}
    res.writeHead(r.status, {'content-type':'application/json'});
    res.end(JSON.stringify(data));
  } catch(e){
    if(retries>0){ await new Promise(s=>setTimeout(s,3000)); return proxyJson(res,url,opts,retries-1); }
    res.writeHead(502,{'content-type':'application/json'}); res.end(JSON.stringify({success:false,error:String(e.message||e)}));
  }
}

async function proxyStream(res,url){
  try{
    const r=await fetch(url,{headers:{'user-agent':'BeraSongs/1.0'},signal:AbortSignal.timeout(120000)});
    if(!r.ok||!r.body){res.writeHead(502,{'content-type':'application/json'});return res.end(JSON.stringify({success:false,error:'Download busy, try again'}));}
    const h={'content-type':r.headers.get('content-type')||'application/octet-stream'};
    const cd=r.headers.get('content-disposition'); if(cd)h['content-disposition']=cd;
    const cl=r.headers.get('content-length'); if(cl)h['content-length']=cl;
    res.writeHead(200,h);
    const {Readable}=require('stream'); Readable.fromWeb(r.body).pipe(res);
  }catch(e){ if(!res.headersSent){res.writeHead(502,{'content-type':'application/json'});res.end(JSON.stringify({success:false,error:'Download failed, try again'}));} }
}
function readBody(req){return new Promise((resolve,reject)=>{let s=0;const c=[];req.on('data',d=>{s+=d.length;if(s>15*1024*1024){reject(new Error('too large'));req.destroy();}c.push(d);});req.on('end',()=>resolve(Buffer.concat(c).toString()));req.on('error',reject);});}
const enc=encodeURIComponent;

const server=http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://x'); const p=u.pathname;
  try{
    if(p==='/api/health')return proxyJson(res,'https://ytm.xcasper.tech/api/health');
    if(p==='/api/music/search')return proxyJson(res,`https://ytm.xcasper.tech/api/search?q=${enc(u.searchParams.get('q')||'')}`);
    if(p==='/api/music/suggestions')return proxyJson(res,`https://ytm.xcasper.tech/api/suggestions?q=${enc(u.searchParams.get('q')||'')}`);
    if(p==='/api/music/charts')return proxyJson(res,'https://ytm.xcasper.tech/api/charts');
    if(p==='/api/music/home')return proxyJson(res,'https://ytm.xcasper.tech/api/home');
    if(p==='/api/music/moods')return proxyJson(res,'https://ytm.xcasper.tech/api/moods');
    if(p==='/api/music/explore')return proxyJson(res,'https://ytm.xcasper.tech/api/explore');
    if(p==='/api/music/new-releases')return proxyJson(res,'https://ytm.xcasper.tech/api/new-releases');
    if(p.startsWith('/api/music/artist/'))return proxyJson(res,`https://ytm.xcasper.tech/api/artist/${enc(p.split('/').pop())}`);
    if(p.startsWith('/api/music/album/'))return proxyJson(res,`https://ytm.xcasper.tech/api/album/${enc(p.split('/').pop())}`);
    if(p.startsWith('/api/music/playlist/'))return proxyJson(res,`https://ytm.xcasper.tech/api/playlist/${enc(p.split('/').pop())}`);
    if(p.startsWith('/api/music/lyrics/'))return proxyJson(res,`https://ytm.xcasper.tech/api/lyrics/${enc(p.split('/').pop())}`);
    if(p.startsWith('/api/stream/')){const id=enc(p.split('/').pop());const f=u.searchParams.get('format');return proxyStream(res,`https://ytm.xcasper.tech/api/download/${id}${f?`?format=${enc(f)}`:''}`);}
    if(p.startsWith('/api/video/download/')){const id=enc(p.split('/').pop());const qs=u.searchParams.toString();return proxyStream(res,`https://ytv.xcasper.tech/api/download/${id}${qs?`?${qs}`:''}`);}
    if(p.startsWith('/api/audiomack/download/'))return proxyStream(res,`https://am.xcasper.tech/api/download/${enc(p.split('/').pop())}`);
    if(p==='/api/video/search')return proxyJson(res,`https://ytv.xcasper.tech/api/search?q=${enc(u.searchParams.get('q')||'')}`);
    if(p==='/api/audiomack/search')return proxyJson(res,`https://am.xcasper.tech/api/search?q=${enc(u.searchParams.get('q')||'')}`);
    if(p==='/api/synced-lyrics')return proxyJson(res,`https://lyricsdev.xcasper.tech/api/lyrics?title=${enc(u.searchParams.get('title')||'')}&artist=${enc(u.searchParams.get('artist')||'')}`);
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
    if(req.method==='POST'&&p==='/api/ocr'){
      const body=await readBody(req);
      // Primary OCR, fallback Image Vision OCR (different upstream quota)
      for(const target of ['https://ais.xcasper.tech/api/ocr/extract','https://ais.xcasper.tech/api/vision/ocr']){
        try{
          const r=await fetch(target,{method:'POST',headers:{'content-type':'application/json','user-agent':'BeraSongs/1.0'},body,signal:AbortSignal.timeout(45000)});
          const data=await r.json().catch(()=>null);
          const text=data&&(data.text||(data.result&&data.result.text));
          if(r.ok&&text){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({success:true,text}));}
        }catch(e){}
        await new Promise(s2=>setTimeout(s2,2000));
      }
      res.writeHead(429,{'content-type':'application/json'});
      return res.end(JSON.stringify({success:false,error:'AI reader busy right now — wait 1 minute and upload again'}));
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
});
server.listen(PORT,()=>console.log(`Bera Songs on http://localhost:${PORT}`));
