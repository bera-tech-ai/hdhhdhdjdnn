'use strict';
// Lyric Videos — feature inside Bera Songs. Search via own /api/music/search upstream,
// synced lyrics LRCLIB, 5 templates, FFmpeg 9:16 MP4 export with watermark.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {spawn}=require('child_process');
const jobs={},enc=encodeURIComponent;
const DATA=process.env.VERCEL?'/tmp/bera-lyric-videos':path.join(__dirname,'.lyric-videos');
function send(res,code,body){res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(body));}
function readRaw(req,limit){return new Promise((ok,no)=>{let s=0;const c=[];req.on('data',d=>{s+=d.length;if(s>limit){no(new Error('too large'));req.destroy();}c.push(d);});req.on('end',()=>ok(Buffer.concat(c)));req.on('error',no);});}
async function jget(url){const r=await fetch(url,{headers:{'user-agent':'BeraSongs/1.0'},signal:AbortSignal.timeout(25000)});if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}
function parseLRC(lrc){const out=[];for(const line of (lrc||'').split('\n')){const m=line.match(/\[(\d+):([\d.]+)\](.*)/);if(m&&m[3].trim())out.push({t:+m[1]*60+ +m[2],text:m[3].trim()});}return out.sort((a,b)=>a.t-b.t);}
// Symbols DejaVu renders in ASS (colour emoji does not render in libass)
const SYM=[[/dream|sleep|night|moon/i,'☾'],[/love|heart/i,'♥'],[/plane|fly|gone|leave/i,'✈'],[/wake|morning|sun/i,'☀'],[/fire|burn/i,'♨'],[/cry|tears|sad/i,'☂'],[/star|shine/i,'★'],[/rain/i,'☂'],[/phone|call/i,'☎']];
function symFor(t){for(const[r,e]of SYM)if(r.test(t))return e;return '♪';}
function assTime(s){s=Math.max(0,s);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),sec=(s%60).toFixed(2).padStart(5,'0');return `${h}:${String(m).padStart(2,'0')}:${sec}`;}
function esc(t){return String(t).replace(/[{}]/g,'').replace(/\n/g,' ');}
const STYLES={
 karaoke:{size:54,primary:'&H0000FFFF',secondary:'&H00FFFFFF',align:2,marginV:420,bold:1,spacing:0},
 bigwords:{size:92,primary:'&H00FFFFFF',secondary:'&H00FFFFFF',align:5,marginV:0,bold:1,spacing:0},
 emoji:{size:52,primary:'&H0000D7FF',secondary:'&H00FFFFFF',align:2,marginV:380,bold:1,spacing:0},
 sadnight:{size:56,primary:'&H00FFFFFF',secondary:'&H00AAAAAA',align:5,marginV:0,bold:1,spacing:1},
 glow:{size:50,primary:'&H00FFFFFF',secondary:'&H00888888',align:5,marginV:0,bold:0,spacing:4}};
function buildASS(lines,tpl,start,dur,title,artist){
 const s=STYLES[tpl]||STYLES.karaoke;
 let a=`[Script Info]\nScriptType: v4.00+\nPlayResX: 720\nPlayResY: 1280\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n`;
 a+=`Style: Main,DejaVu Sans,${s.size},${s.primary},${s.secondary},&H00000000,&H64000000,${s.bold},0,0,0,100,100,${s.spacing},0,1,3,2,${s.align},40,40,${s.marginV},1\n`;
 a+=`Style: Head,DejaVu Sans,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,2,1,8,40,40,70,1\n`;
 a+=`Style: Mark,DejaVu Sans,30,&H99FFFFFF,&H99FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,1,0,2,40,40,36,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
 a+=`Dialogue: 0,${assTime(0)},${assTime(dur)},Head,,0,0,0,,${esc(title)}\\N{\\fs30}${esc(artist)}\n`;
 a+=`Dialogue: 0,${assTime(0)},${assTime(dur)},Mark,,0,0,0,,Made with Bera Songs\n`;
 const sel=lines.filter(l=>l.t>=start-0.1&&l.t<start+dur);
 sel.forEach((l,i)=>{
  const t0=Math.max(0,l.t-start),next=sel[i+1]?sel[i+1].t-start:dur,t1=Math.min(dur,Math.max(t0+0.8,next));
  let text=esc(l.text);
  if(tpl==='glow')text='♥ '+text+' ♥';
  if(tpl==='bigwords'){
    const words=text.split(/\s+/),wd=(t1-t0)/words.length;
    words.forEach((w,j)=>{a+=`Dialogue: 0,${assTime(t0+j*wd)},${assTime(t0+(j+1)*wd)},Main,,0,0,0,,${w.toUpperCase()}\n`;});
    return;
  }
  const words=text.split(/\s+/),per=Math.max(10,Math.round((t1-t0)*100/words.length));
  let k=words.map(w=>`{\\k${per}}${w}`).join(' ');
  if(tpl==='emoji')k=symFor(text)+' '+k;
  a+=`Dialogue: 0,${assTime(t0)},${assTime(t1)},Main,,0,0,0,,${k}\n`;
 });
 return a;
}
async function render(job,port){
 const {id,title,artist,thumb,template,start,duration,uploadId}=job;
 const dir=path.join(DATA,'exports');fs.mkdirSync(dir,{recursive:true});
 const tmp=path.join(dir,id);fs.mkdirSync(tmp,{recursive:true});
 let lines=job.lines;
 if(!lines){const d=await jget(`https://lrclib.net/api/get?track_name=${enc(title)}&artist_name=${enc(artist)}`);lines=parseLRC(d.syncedLyrics);}
 if(!lines||!lines.length)throw new Error('No synced lyrics for this song');
 const ass=path.join(tmp,'lyrics.ass');fs.writeFileSync(ass,buildASS(lines,template,start,duration,title,artist));
 const audioUrl=`http://127.0.0.1:${port}/api/stream/${enc(job.songId)}`;
 const out=path.join(dir,id+'.mp4');
 let inputs=[],vf='';
 if(template==='bigwords'&&uploadId){
   inputs=['-stream_loop','-1','-i',path.join(DATA,'uploads',path.basename(uploadId))];
   vf='scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,eq=brightness=-0.25';
 }else if((template==='karaoke'||template==='emoji')&&thumb){
   const img=path.join(tmp,'cover.jpg');
   const r=await fetch(thumb);fs.writeFileSync(img,Buffer.from(await r.arrayBuffer()));
   inputs=['-loop','1','-i',img];
   vf='scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,boxblur=18:2,eq=brightness=-0.35:saturation=1.2';
 }else if(template==='sadnight'){
   inputs=['-f','lavfi','-i','gradients=s=720x1280:c0=0x0a1028:c1=0x1b2a52:c2=0x05070f:c3=0x0a1028:speed=0.01'];vf='null';
 }else{
   inputs=['-f','lavfi','-i','color=c=black:s=720x1280:r=30'];vf='null';
 }
 const args=['-y',...inputs,'-ss',String(start),'-t',String(duration),'-i',audioUrl,
  '-filter_complex',`[0:v]${vf},ass=${ass.replace(/:/g,'\\:')}[v]`,
  '-map','[v]','-map','1:a','-t',String(duration),'-r','30','-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-shortest',out];
 await new Promise((ok,no)=>{const p=spawn('ffmpeg',args);let err='';p.stderr.on('data',d=>err+=d);p.on('error',no);p.on('close',c=>c===0?ok():no(new Error('Render failed, try again')));});
 job.file='/api/lyric-video/file/'+id+'.mp4';job.status='done';
}
// returns true if handled
async function handle(req,res,p,u,port){
 try{
  if(p==='/api/lyric-video/search'){
    const d=await jget(`https://ytm.xcasper.tech/api/search?q=${enc(u.searchParams.get('q')||'')}`);
    const results=(d.results||[]).filter(r=>r.videoId&&r.type==='song').map(r=>({id:r.videoId,title:r.title,artist:(r.artists||[]).map(a=>a.name).join(', ')||'',thumb:r.thumbnail}));
    if(d.topResult)results.unshift({id:d.topResult.videoId,title:d.topResult.title,artist:(d.topResult.subtitle||'').split('•')[1]?.trim()||'',thumb:d.topResult.thumbnail});
    send(res,200,{results:[...new Map(results.map(r=>[r.id,r])).values()].slice(0,15)});return true;}
  if(p==='/api/lyric-video/lyrics'){
    const title=u.searchParams.get('title')||'',artist=u.searchParams.get('artist')||'';
    let d;try{d=await jget(`https://lrclib.net/api/get?track_name=${enc(title)}&artist_name=${enc(artist)}`);}
    catch(e){const s=await jget(`https://lrclib.net/api/search?track_name=${enc(title)}&artist_name=${enc(artist)}`);d=(s||[]).find(x=>x.syncedLyrics);if(!d)throw new Error('No synced lyrics found');}
    send(res,200,{lines:parseLRC(d.syncedLyrics),duration:d.duration});return true;}
  if(p==='/api/lyric-video/upload'&&req.method==='POST'){
    const buf=await readRaw(req,80*1024*1024);
    const id=crypto.randomBytes(8).toString('hex')+'.mp4';
    fs.mkdirSync(path.join(DATA,'uploads'),{recursive:true});fs.writeFileSync(path.join(DATA,'uploads',id),buf);
    send(res,200,{uploadId:id});return true;}
  if(p==='/api/lyric-video/render'&&req.method==='POST'){
    const b=JSON.parse(await readRaw(req,2*1024*1024));
    const id=crypto.randomBytes(8).toString('hex');
    const job={id,status:'rendering',songId:b.songId,title:b.title||'Song',artist:b.artist||'',thumb:b.thumb||'',template:b.template||'karaoke',start:Math.max(0,+b.start||0),duration:Math.min(60,Math.max(10,+b.duration||30)),uploadId:b.uploadId||null,lines:b.lines||null};
    jobs[id]=job;render(job,port).catch(e=>{job.status='error';job.error=e.message;});
    send(res,200,{jobId:id});return true;}
  if(p.startsWith('/api/lyric-video/job/')){
    const j=jobs[p.split('/').pop()];if(!j){send(res,404,{error:'job not found'});return true;}
    send(res,200,{status:j.status,file:j.file||null,error:j.error||null});return true;}
  if(p.startsWith('/api/lyric-video/file/')){
    const f=path.join(DATA,'exports',path.basename(p));
    if(!fs.existsSync(f)){send(res,404,{error:'not found'});return true;}
    res.writeHead(200,{'content-type':'video/mp4','content-disposition':'attachment; filename="bera-lyric-video.mp4"'});
    fs.createReadStream(f).pipe(res);return true;}
 }catch(e){send(res,500,{error:e.message});return true;}
 return false;
}
module.exports={handle};
