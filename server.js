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
    const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(90000), headers:{'user-agent':'BeraSongs/1.0', ...(opts&&opts.headers||{})} });
    const text = await r.text();
    let data=null; try{ data=JSON.parse(text); }catch(e){}
    // Upstream sometimes returns HTML error pages (429/502) — never pass HTML to frontend JSON parser
    if(!data){
      if(retries>0){ await new Promise(s=>setTimeout(s,3000)); return proxyJson(res,url,opts,retries-1); }
      res.writeHead(502,{'content-type':'application/json'});
      return res.end(JSON.stringify({success:false,error:'Service busy, try again in a minute (upstream '+r.status+')'}));
    }
    if(r.status===429 && retries>0){ await new Promise(s=>setTimeout(s,10000)); return proxyJson(res,url,opts,retries-1); }
    if(r.status===429){ res.writeHead(429,{'content-type':'application/json'}); return res.end(JSON.stringify({success:false,error:'OCR busy right now — wait 1 minute and upload again'})); }
    res.writeHead(r.status, {'content-type':'application/json'});
    res.end(JSON.stringify(data));
  } catch(e){
    if(retries>0){ await new Promise(s=>setTimeout(s,3000)); return proxyJson(res,url,opts,retries-1); }
    res.writeHead(502,{'content-type':'application/json'}); res.end(JSON.stringify({success:false,error:String(e.message||e)}));
  }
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
    if(p.startsWith('/api/music/lyrics/'))return proxyJson(res,`https://ytm.xcasper.tech/api/lyrics/${enc(p.split('/').pop())}`);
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
    if(req.method==='POST'&&['/api/ocr','/api/transcribe','/api/vocal'].includes(p)){
      const body=await readBody(req);
      const target=p==='/api/ocr'?'https://ais.xcasper.tech/api/ocr/extract':p==='/api/transcribe'?'https://ais.xcasper.tech/api/transcribe':'https://ais.xcasper.tech/api/vocal/split';
      return proxyJson(res,target,{method:'POST',headers:{'content-type':'application/json'},body}, p==='/api/ocr'?2:0);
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
