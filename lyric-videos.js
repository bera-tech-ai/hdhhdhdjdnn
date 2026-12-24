'use strict';
// Lyric Videos inside Bera Songs: 26 templates, custom audio+lyrics (Groq Whisper AI sync,
// LRC, or manual even-split), Free 60s watermark 720p, paid full song HD no watermark
// (Single KES50 / Monthly KES200 / Yearly KES1000 via Daraja STK). Render queue: 1 at a time.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {spawn}=require('child_process');
const jobs={},enc=encodeURIComponent;
const DATA=process.env.VERCEL?'/tmp/bera-lyric-videos':path.join(__dirname,'.lyric-videos');
const PLANS={single:{price:50,label:'Single full video',days:0,uses:1},
 monthly:{price:200,label:'Monthly unlimited',days:30,uses:0},
 yearly:{price:1000,label:'Yearly unlimited',days:365,uses:0}};
function send(res,code,body){res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(body));}
function readRaw(req,limit){return new Promise((ok,no)=>{let s=0;const c=[];req.on('data',d=>{s+=d.length;if(s>limit){no(new Error('too large'));req.destroy();}c.push(d);});req.on('end',()=>ok(Buffer.concat(c)));req.on('error',no);});}
async function jget(url){const r=await fetch(url,{headers:{'user-agent':'BeraSongs/1.0'},signal:AbortSignal.timeout(25000)});if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}
function parseLRC(lrc){const out=[];for(const line of (lrc||'').split('\n')){const m=line.match(/\[(\d+):([\d.]+)\](.*)/);if(m&&m[3].trim())out.push({t:+m[1]*60+ +m[2],text:m[3].trim()});}return out.sort((a,b)=>a.t-b.t);}
const SYM=[[/dream|sleep|night|moon/i,'☾'],[/love|heart/i,'♥'],[/plane|fly|gone|leave/i,'✈'],[/wake|morning|sun/i,'☀'],[/fire|burn/i,'♨'],[/cry|tears|sad/i,'☂'],[/star|shine/i,'★'],[/rain/i,'☂'],[/phone|call/i,'☎']];
function symFor(t){for(const[r,e]of SYM)if(r.test(t))return e;return '♪';}
function assTime(s){s=Math.max(0,s);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),sec=(s%60).toFixed(2).padStart(5,'0');return `${h}:${String(m).padStart(2,'0')}:${sec}`;}
function esc(t){return String(t||'').replace(/[{}]/g,'').replace(/\n/g,' ');}
// 26 templates: style + background. bg: cover|video|gradient colors|black ; deco prefix/suffix symbols
const TEMPLATES={
 karaoke:{name:'Karaoke Cover',desc:'Blurred cover, word-by-word highlight',size:54,primary:'&H0000FFFF',secondary:'&H00FFFFFF',align:2,marginV:420,bold:1,spacing:0,bg:'cover'},
 bigwords:{name:'Big Words',desc:'Your own video, huge words pop',size:92,primary:'&H00FFFFFF',secondary:'&H00FFFFFF',align:5,marginV:0,bold:1,spacing:0,bg:'video',wordsOnly:1},
 emoji:{name:'Emoji Lyrics',desc:'Artist poster + emoji per line',size:52,primary:'&H0000D7FF',secondary:'&H00FFFFFF',align:2,marginV:380,bold:1,spacing:0,bg:'cover',emoji:1},
 sadnight:{name:'Sad Night Glow',desc:'Dark blue night, glowing words',size:56,primary:'&H00FFFFFF',secondary:'&H00AAAAAA',align:5,marginV:0,bold:1,spacing:1,bg:['0x0a1028','0x1b2a52','0x05070f']},
 glow:{name:'Glow Typewriter Hearts',desc:'Black, spaced glow, hearts',size:50,primary:'&H00FFFFFF',secondary:'&H00888888',align:5,marginV:0,bold:0,spacing:4,bg:'black',deco:'♥'},
 spotify:{name:'Spotify Player',desc:'Player card, cover, progress feel',size:50,primary:'&H0059D130',secondary:'&H00FFFFFF',align:2,marginV:300,bold:1,spacing:0,bg:'cover',deco:'♪'},
 neon:{name:'Neon Sign',desc:'Pink/blue neon glow on dark',size:58,primary:'&H00FF4FD8',secondary:'&H00FFE14F',align:5,marginV:0,bold:1,spacing:2,bg:['0x12001f','0x2b0057','0x000814'],deco:'★'},
 rain:{name:'Rain Window',desc:'Rainy night, soft white text',size:52,primary:'&H00FFFFFF',secondary:'&H00BBBBBB',align:5,marginV:0,bold:0,spacing:1,bg:['0x0b1622','0x1d3448','0x060b12'],deco:'☂'},
 brokenheart:{name:'Broken Heart',desc:'Red glow, heartbreak songs',size:58,primary:'&H003B3BFF',secondary:'&H00FFFFFF',align:5,marginV:0,bold:1,spacing:1,bg:['0x1a0005','0x3d0010','0x0d0002'],deco:'♥'},
 moonlight:{name:'Moonlight Drive',desc:'Night drive, city lights',size:54,primary:'&H00FFE9A8',secondary:'&H00FFFFFF',align:2,marginV:360,bold:1,spacing:1,bg:['0x050914','0x14264d','0x02040a'],deco:'☾'},
 gold:{name:'Gold Luxury',desc:'Black + gold shimmer text',size:56,primary:'&H0000C8FF',secondary:'&H00FFFFFF',align:5,marginV:0,bold:1,spacing:3,bg:'black',deco:'★'},
 slowmo:{name:'Slow Motion Sad',desc:'Your video slowed, glowing center',size:56,primary:'&H00FFFFFF',secondary:'&H00AAAAAA',align:5,marginV:0,bold:1,spacing:1,bg:'video',slow:1},
 cinematic:{name:'Cinematic Bars',desc:'Movie bars, film subtitles',size:46,primary:'&H00FFFFFF',secondary:'&H00FFD60A',align:2,marginV:170,bold:0,spacing:0,bg:'video',bars:1},
 glitch:{name:'Glitch Rap',desc:'Bold shaking words, rap energy',size:76,primary:'&H00FFFFFF',secondary:'&H0000FFFF',align:5,marginV:0,bold:1,spacing:0,bg:'video',wordsOnly:1,shake:1},
 velocity:{name:'Velocity Slow-Mo',desc:'CapCut velocity pulse on the beat',size:64,primary:'&H00FFFFFF',secondary:'&H0000FFFF',align:5,marginV:0,bold:1,spacing:0,bg:'video',fx:'velocity'},
 zoom3d:{name:'3D Zoom Photo',desc:'Photo slowly zooms like 3D',size:54,primary:'&H00FFFFFF',secondary:'&H0000D7FF',align:2,marginV:360,bold:1,spacing:1,bg:'cover',fx:'zoom3d'},
 beatflash:{name:'Beat Flash Blur',desc:'Flash + blur pulse every beat',size:68,primary:'&H00FFFFFF',secondary:'&H00FF4FD8',align:5,marginV:0,bold:1,spacing:0,bg:'video',fx:'beatflash'},
 photodump:{name:'Photo Dump Recap',desc:'Upload many photos, fast-cut recap',size:56,primary:'&H00FFFFFF',secondary:'&H0000FFFF',align:2,marginV:340,bold:1,spacing:0,bg:'photos',fx:'photodump'},
 triplesplit:{name:'Triple Split',desc:'Golden-hour three panels',size:52,primary:'&H00FFE9A8',secondary:'&H00FFFFFF',align:5,marginV:0,bold:1,spacing:1,bg:'video',fx:'triplesplit'},
 moodyframe:{name:'Moody Text Frame',desc:'Dark moody red/yellow lyric frame',size:54,primary:'&H0000FFFF',secondary:'&H003B3BFF',align:5,marginV:0,bold:1,spacing:1,bg:['0x140000','0x330a00','0x050505'],fx:'moodyframe'},
 butterfly:{name:'Butterfly Slowmo',desc:'Soft slow-mo portrait, dreamy',size:54,primary:'&H00FFFFFF',secondary:'&H00FFB6E8',align:2,marginV:380,bold:0,spacing:1,bg:'video',slow:1,fx:'butterfly',deco:'✿'},
 playerfloat:{name:'Music Player Floating',desc:'Floating player lyrics',size:50,primary:'&H00FFFFFF',secondary:'&H0059D130',align:5,marginV:0,bold:1,spacing:0,bg:'cover',fx:'playerfloat',deco:'♪'},
 fairylight:{name:'Fairy Light',desc:'Twinkling warm fairy lights',size:54,primary:'&H00FFE9A8',secondary:'&H00FFFFFF',align:5,marginV:0,bold:1,spacing:1,bg:['0x1a1200','0x3a2a00','0x070400'],fx:'fairylight',deco:'★'},
 nightwalk:{name:'Night Walk Quote',desc:'Night street lyric quote',size:56,primary:'&H00FFFFFF',secondary:'&H00AAAAAA',align:5,marginV:0,bold:0,spacing:1,bg:['0x02040a','0x0a1830','0x010204'],fx:'nightwalk'},
 massred:{name:'Mass Glowing Red',desc:'Attitude red glow, rap/mass edit',size:72,primary:'&H003B3BFF',secondary:'&H00FFFFFF',align:5,marginV:0,bold:1,spacing:2,bg:'black',fx:'massred'},
 moonmask:{name:'Moon Mask Cinematic',desc:'Moon circle cinematic frame',size:54,primary:'&H00FFFFFF',secondary:'&H00FFE9A8',align:2,marginV:320,bold:1,spacing:1,bg:['0x02040f','0x10204a','0x000000'],fx:'moonmask',deco:'☾'}};
function fxChain(s,W,H){if(!s.fx)return '';
 const b=Math.max(8,Math.round(18*W/720));
 switch(s.fx){
  case 'velocity':return `,zoompan=z='1.12+0.10*sin(2*PI*on/30)':d=1:s=${W}x${H}:fps=30`;
  case 'zoom3d':return `,zoompan=z='min(1.35,1+on*0.0009)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30`;
  case 'beatflash':return `,eq=brightness='0.10*max(0,sin(2*PI*t*2))':eval=frame,boxblur=2:1`;
  case 'moodyframe':return `,drawbox=x=${b}:y=${b}:w=iw-${2*b}:h=ih-${2*b}:color=red@0.85:t=${Math.max(4,b/3)},drawbox=x=${2*b}:y=${2*b}:w=iw-${4*b}:h=ih-${4*b}:color=yellow@0.55:t=3,vignette=PI/4`;
  case 'butterfly':return `,eq=saturation=1.25:brightness=0.04,hue=h=8,noise=alls=4:allf=t`;
  case 'playerfloat':return `,drawbox=x=iw*0.08:y=ih*0.62:w=iw*0.84:h=ih*0.20:color=black@0.55:t=fill,drawbox=x=iw*0.12:y=ih*0.78:w=iw*0.76:h=6:color=white@0.8:t=fill`;
  case 'fairylight':return `,eq=brightness=0.03:saturation=1.2,noise=alls=18:allf=t+u,vignette=PI/4.5`;
  case 'nightwalk':return `,eq=brightness=-0.08:saturation=0.8,vignette=PI/3.9`;
  case 'massred':return `,eq=saturation=1.1,drawbox=x=0:y=ih*0.42:w=iw:h=ih*0.16:color=red@0.18:t=fill,vignette=PI/4`;
  case 'moonmask':return `,vignette=PI/3.2,eq=brightness=-0.04`;
  default:return '';}}
// Background filters: preview CSS mirrors these FFmpeg chains.
const FILTERS={
 none:{name:'None',desc:'Original colours',ffmpeg:''},
 vintage:{name:'Vintage',desc:'Film frame, grain, faded warm',ffmpeg:'eq=saturation=0.62:contrast=0.92:brightness=0.02,colorbalance=rs=0.16:gs=0.05:bs=-0.16,noise=alls=12:allf=t,vignette=PI/4.5,FRAME'},
 bw:{name:'Black & White',desc:'Classic monochrome',ffmpeg:'hue=s=0,eq=contrast=1.06'},
 sepia:{name:'Sepia',desc:'Warm old-photo brown',ffmpeg:'colorchannelmixer=0.393:0.769:0.189:0:0.349:0.686:0.168:0:0.272:0.534:0.131'},
 faded:{name:'Faded',desc:'Soft washed-out look',ffmpeg:'eq=saturation=0.52:contrast=0.84:brightness=0.07,colorbalance=rs=0.06:bs=0.06'},
 moody:{name:'Dark Moody',desc:'Deep shadows, cinematic',ffmpeg:'eq=brightness=-0.13:contrast=1.16:saturation=0.78,vignette=PI/4.2'},
 animesad:{name:'Anime Sad',desc:'B&W, hard contrast, vignette',ffmpeg:'hue=s=0,eq=contrast=1.28:brightness=-0.05,noise=alls=6:allf=t,vignette=PI/3.8'},
 grain:{name:'Film Grain',desc:'Moving film grain',ffmpeg:'noise=alls=20:allf=t+u'},
 vignette:{name:'Vignette',desc:'Darkened edges, focus centre',ffmpeg:'vignette=PI/4'},
 photoframe:{name:'Photo Frame',desc:'Black grain bg, your photo/video framed centre, B&W',ffmpeg:'hue=s=0,eq=contrast=1.15',frame:1}};
function filterChain(name,W){const f=FILTERS[name];if(!f||!f.ffmpeg)return '';
 const t=Math.max(10,Math.round(30*W/720));
 return ','+f.ffmpeg.replace('FRAME',`drawbox=x=0:y=0:w=iw:h=ih:color=black@0.92:t=${t}`);}
function buildASS(lines,tpl,start,dur,title,artist,W,H,watermark,offset){offset=+offset||0;
 const s=TEMPLATES[tpl]||TEMPLATES.karaoke,k=W/720;
 let a=`[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n`;
 a+=`Style: Main,DejaVu Sans,${Math.round(s.size*k)},${s.primary},${s.secondary},&H00000000,&H64000000,${s.bold},0,0,0,100,100,${s.spacing},0,1,3,2,${s.align},40,40,${Math.round(s.marginV*k)},1\n`;
 a+=`Style: Head,DejaVu Sans,${Math.round(40*k)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,2,1,8,40,40,${Math.round(70*k)},1\n`;
 a+=`Style: Mark,DejaVu Sans,${Math.round(30*k)},&H99FFFFFF,&H99FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,1,0,2,40,40,${Math.round(36*k)},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
 a+=`Dialogue: 0,${assTime(0)},${assTime(dur)},Head,,0,0,0,,${esc(title)}\\N{\\fs${Math.round(30*k)}}${esc(artist)}\n`;
 if(watermark)a+=`Dialogue: 0,${assTime(0)},${assTime(dur)},Mark,,0,0,0,,Made with Bera Songs\n`;
 const sel=lines.map(l=>({t:l.t+offset,text:l.text})).filter(l=>l.t>=start-0.1&&l.t<start+dur);
 sel.forEach((l,i)=>{
  const t0=Math.max(0,l.t-start),next=sel[i+1]?sel[i+1].t-start:dur;
  // Cap sung duration: words highlight at singing pace, not stretched/rushed across gaps to next line.
  const wc=l.text.split(/\s+/).length,sung=Math.max(1.2,wc*0.42+0.5);
  const t1=Math.min(dur,Math.max(t0+0.8,Math.min(next,t0+sung)));
  let text=esc(l.text);
  if(s.wordsOnly){
    const words=text.split(/\s+/),wd=(t1-t0)/words.length;
    words.forEach((w,j)=>{a+=`Dialogue: 0,${assTime(t0+j*wd)},${assTime(t0+(j+1)*wd)},Main,,0,0,0,,${s.shake?'{\\fscx115\\fscy115}':''}${w.toUpperCase()}\n`;});
    return;
  }
  const words=text.split(/\s+/),per=Math.max(10,Math.round((t1-t0)*100/words.length));
  let kk=words.map(w=>`{\\k${per}}${w}`).join(' ');
  if(s.emoji)kk=symFor(text)+' '+kk;
  if(s.deco)kk=`${s.deco} ${kk} ${s.deco}`;
  a+=`Dialogue: 0,${assTime(t0)},${assTime(t1)},Main,,0,0,0,,${kk}\n`;
 });
 return a;
}
// ---- persistent orders/passes (JSON file, atomic-ish) ----
function storeFile(n){fs.mkdirSync(DATA,{recursive:true});return path.join(DATA,n);}
function loadJSON(n,d){try{return JSON.parse(fs.readFileSync(storeFile(n),'utf8'));}catch(e){return d;}}
function saveJSON(n,v){const f=storeFile(n);fs.writeFileSync(f+'.tmp',JSON.stringify(v));fs.renameSync(f+'.tmp',f);}
const hash=t=>crypto.createHash('sha256').update(String(t)).digest('hex');
function issuePass(plan){
 const token='LV-'+crypto.randomBytes(12).toString('hex').toUpperCase();
 const passes=loadJSON('passes.json',{});
 passes[hash(token)]={plan,usesLeft:PLANS[plan].uses||0,
  expiresAt:PLANS[plan].days?Date.now()+PLANS[plan].days*864e5:Date.now()+90*864e5,createdAt:Date.now()};
 saveJSON('passes.json',passes);return token;
}
function checkPass(token,consume){
 if(!token)return null;
 const passes=loadJSON('passes.json',{}),p=passes[hash(token)];
 if(!p||p.expiresAt<Date.now())return null;
 if(p.plan==='single'&&p.usesLeft<=0)return null;
 if(consume&&p.plan==='single'){p.usesLeft--;saveJSON('passes.json',passes);}
 return p;
}
function refundPass(token){if(!token)return;const passes=loadJSON('passes.json',{}),p=passes[hash(token)];
 if(p&&p.plan==='single'){p.usesLeft++;saveJSON('passes.json',passes);}}
// ---- Daraja (same pattern as Bera API) ----
const darajaConfigured=()=>!!(process.env.DARAJA_CONSUMER_KEY&&process.env.DARAJA_CONSUMER_SECRET&&process.env.DARAJA_PASSKEY);
const dShort=()=>String(process.env.DARAJA_SHORTCODE||'8727875');
const dTill=()=>String(process.env.DARAJA_TILL_NUMBER||'6520888');
const dBase=()=>String(process.env.DARAJA_BASE_URL||'https://api.safaricom.co.ke').replace(/\/$/,'');
const dTs=()=>new Date(Date.now()+3*3600e3).toISOString().replace(/[-:T.Z]/g,'').slice(0,14);
let dTok=null;
async function darajaToken(){
 if(dTok&&Date.now()<dTok.exp)return dTok.token;
 const auth='Basic '+Buffer.from(process.env.DARAJA_CONSUMER_KEY+':'+process.env.DARAJA_CONSUMER_SECRET).toString('base64');
 const r=await fetch(dBase()+'/oauth/v1/generate?grant_type=client_credentials',{headers:{authorization:auth},signal:AbortSignal.timeout(30000)});
 const d=await r.json();if(!d.access_token)throw new Error('Daraja auth failed');
 dTok={token:d.access_token,exp:Date.now()+Math.max(60,(+d.expires_in||3599)-120)*1000};return dTok.token;
}
async function darajaPost(p,body){
 const token=await darajaToken();
 const r=await fetch(dBase()+p,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 return r.json();
}
function normPhone(p){p=String(p||'').replace(/\D/g,'');
 if(/^0[17]\d{8}$/.test(p))return '254'+p.slice(1);
 if(/^254[17]\d{8}$/.test(p))return p;
 if(/^[17]\d{8}$/.test(p))return '254'+p;
 return null;}
async function createOrder(plan,phone){
 if(!PLANS[plan])throw new Error('Unknown plan');
 const ph=normPhone(phone);if(!ph)throw new Error('Enter a valid M-Pesa number');
 if(!darajaConfigured()){const e=new Error('Payments not configured yet');e.code=503;throw e;}
 const id=crypto.randomBytes(10).toString('hex');
 const orders=loadJSON('orders.json',{});
 orders[id]={id,plan,amount:PLANS[plan].price,phone:ph,status:'pending',createdAt:Date.now()};
 saveJSON('orders.json',orders);
 const ts=dTs(),ref=('LV'+id.slice(-8)).toUpperCase();
 const cb=(process.env.LV_CALLBACK_URL||((process.env.PUBLIC_URL||'https://songs.beratech.loc.cc')+'/api/lyric-video/daraja/callback'));
 const d=await darajaPost('/mpesa/stkpush/v1/processrequest',{
  BusinessShortCode:dShort(),Password:Buffer.from(dShort()+process.env.DARAJA_PASSKEY+ts).toString('base64'),
  Timestamp:ts,TransactionType:'CustomerBuyGoodsOnline',Amount:PLANS[plan].price,
  PartyA:ph,PartyB:dTill(),PhoneNumber:ph,CallBackURL:cb,AccountReference:ref,
  TransactionDesc:'Bera Songs Lyric Video '+plan});
 if(!d.CheckoutRequestID){orders[id].status='failed';saveJSON('orders.json',orders);
  throw new Error(d.errorMessage||d.ResponseDescription||'STK push failed');}
 orders[id].checkoutId=d.CheckoutRequestID;saveJSON('orders.json',orders);
 return {orderId:id,amount:PLANS[plan].price,message:'Check your phone and enter M-Pesa PIN'};
}
function handleCallback(body){
 const cb=body&&body.Body&&body.Body.stkCallback;if(!cb)return false;
 const orders=loadJSON('orders.json',{});
 const order=Object.values(orders).find(o=>o.checkoutId===cb.CheckoutRequestID);
 if(!order||order.status==='paid')return !!order;
 if(cb.ResultCode!==0){order.status='failed';order.failReason=cb.ResultDesc||'';saveJSON('orders.json',orders);return true;}
 const items={};((cb.CallbackMetadata||{}).Item||[]).forEach(i=>items[i.Name]=i.Value);
 if(+items.Amount!==order.amount||normPhone(items.PhoneNumber)!==order.phone){
  order.status='review';saveJSON('orders.json',orders);return true;}
 order.status='paid';order.receipt=items.MpesaReceiptNumber||'';order.paidAt=Date.now();
 order.token=issuePass(order.plan);saveJSON('orders.json',orders);return true;
}
// ---- AI sync: Groq Whisper, else LRC/manual ----
async function syncLyrics(audioPath,lyricsText,duration){
 const lrc=parseLRC(lyricsText);
 if(lrc.length)return{lines:lrc,method:'lrc'};
 const plain=(lyricsText||'').split('\n').map(s=>s.trim()).filter(Boolean);
 if(process.env.GROQ_API_KEY&&audioPath){
  try{
   const fd=new FormData();
   fd.append('file',new Blob([fs.readFileSync(audioPath)]),path.basename(audioPath));
   fd.append('model',process.env.GROQ_WHISPER_MODEL||'whisper-large-v3-turbo');
   fd.append('response_format','verbose_json');
   const r=await fetch('https://api.groq.com/openai/v1/audio/transcriptions',
    {method:'POST',headers:{authorization:'Bearer '+process.env.GROQ_API_KEY},body:fd,signal:AbortSignal.timeout(120000)});
   const d=await r.json();
   const segs=(d.segments||[]).filter(s=>s.text&&s.text.trim());
   if(segs.length){
    if(plain.length&&Math.abs(plain.length-segs.length)<=Math.max(4,segs.length*0.5))
     return{lines:segs.map((s,i)=>({t:s.start,text:plain[Math.min(i,plain.length-1)]})),method:'ai-aligned'};
    return{lines:segs.map(s=>({t:s.start,text:s.text.trim()})),method:'ai-transcribed'};
   }
  }catch(e){/* fall through to manual */}
 }
 if(!plain.length)throw new Error('Paste your lyrics or add a Groq key for AI sync');
 const dur=Math.max(10,+duration||180),step=dur/plain.length;
 return{lines:plain.map((text,i)=>({t:+(i*step).toFixed(2),text})),method:'manual-even'};
}
// ---- render queue: strictly 1 at a time ----
let queueChain=Promise.resolve();
function enqueue(job,port){
 job.status='queued';
 queueChain=queueChain.then(async()=>{job.status='rendering';
  try{await render(job,port);}catch(e){job.status='error';job.error=e.message;refundPass(job.passToken);}});
}
async function render(job,port){
 const{template,start,duration,uploadId,audioUploadId,paid,offset,photoIds}=job;
 const bg=Object.assign({blur:6,darken:0.35,brightness:0,zoom:1.1,saturation:1.1,filter:'none'},job.bg||{});
 const W=paid?1080:720,H=paid?1920:1280;
 const dir=path.join(DATA,'exports');fs.mkdirSync(dir,{recursive:true});
 const tmp=path.join(dir,job.id);fs.mkdirSync(tmp,{recursive:true});
 let lines=job.lines;
 if(!lines){const d=await jget(`https://lrclib.net/api/get?track_name=${enc(job.title)}&artist_name=${enc(job.artist)}`);lines=parseLRC(d.syncedLyrics);}
 if(!lines||!lines.length)throw new Error('No synced lyrics for this song');
 const ass=path.join(tmp,'lyrics.ass');
 fs.writeFileSync(ass,buildASS(lines,template,start,duration,job.title,job.artist,W,H,!paid,offset));
 const audioInput=audioUploadId?path.join(DATA,'uploads',path.basename(audioUploadId))
  :`http://127.0.0.1:${port}/api/stream/${enc(job.songId)}`;
 const s=TEMPLATES[template]||TEMPLATES.karaoke;
 let inputs=[],vf='';
 const zoom=Math.min(2.5,Math.max(1,+bg.zoom||1));
 const scaleCrop=`scale=${Math.round(W*zoom)}:${Math.round(H*zoom)}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
 const blurPx=Math.round(Math.min(30,Math.max(0,+bg.blur||0))*(W/720));
 const bright=Math.max(-0.8,Math.min(0.5,(+bg.brightness||0)-Math.min(0.8,Math.max(0,+bg.darken||0))));
 const sat=Math.min(2,Math.max(0,+bg.saturation||1));
 const bgFx=scaleCrop+(blurPx>0?`,boxblur=${blurPx}:2`:'')+`,eq=brightness=${bright.toFixed(2)}:saturation=${sat.toFixed(2)}`;
 // Uploaded video ALWAYS becomes the background (any template), never silently dropped.
 if(uploadId){
   const up=path.join(DATA,'uploads',path.basename(uploadId));
   if(!fs.existsSync(up))throw new Error('Uploaded video not found on server — upload it again');
   inputs=['-stream_loop','-1','-i',up];
   vf=bgFx+filterChain(bg.filter,W)+fxChain(s,W,H)+(s.slow?',setpts=1.6*PTS':'')+(s.bars?`,drawbox=y=0:h=${Math.round(H*0.09)}:color=black:t=fill,drawbox=y=${Math.round(H*0.91)}:h=${Math.round(H*0.09)}:color=black:t=fill`:'');
 }else if(s.bg==='cover'&&job.thumb){
   const img=path.join(tmp,'cover.jpg');
   const r=await fetch(job.thumb);fs.writeFileSync(img,Buffer.from(await r.arrayBuffer()));
   inputs=['-loop','1','-i',img];
   vf=bgFx+filterChain(bg.filter,W)+fxChain(s,W,H);
 }else if(Array.isArray(s.bg)){
   inputs=['-f','lavfi','-i',`gradients=s=${W}x${H}:c0=${s.bg[0]}:c1=${s.bg[1]}:c2=${s.bg[2]}:c3=${s.bg[0]}:speed=0.01`];vf=(filterChain(bg.filter,W)+fxChain(s,W,H)).slice(1)||'null';
 }else{
   inputs=['-f','lavfi','-i',`color=c=black:s=${W}x${H}:r=30`];vf=(filterChain(bg.filter,W)+fxChain(s,W,H)).slice(1)||'null';
 }
 const out=path.join(dir,job.id+'.mp4');
 const assF='ass='+ass.replace(/:/g,'\\:');
 // Photo Frame: black grain background, uploaded media inset centre with white border, B&W.
 const fc=(bg.filter==='photoframe'&&uploadId)
  ? `[0:v]${bgFx},split=2[bgs][fgs];[bgs]hue=s=0,eq=brightness=-0.94:contrast=1.3,noise=alls=26:allf=t+u[bg2];[fgs]scale=${Math.round(W*0.84)}:${Math.round(H*0.84)}:force_original_aspect_ratio=increase,crop=${Math.round(W*0.84)}:${Math.round(H*0.84)},hue=s=0,eq=contrast=1.15,pad=iw+14:ih+14:7:7:white[fg2];[bg2][fg2]overlay=(W-w)/2:(H-h)/2${s.slow?',setpts=1.6*PTS':''},${assF}[v]`
  : `[0:v]${vf},${assF}[v]`;
 let fcFinal=fc,inputsFinal=inputs,audioIdx=1;
 if(s.fx==='triplesplit'&&uploadId){
  const ph=Math.floor(H/3);
  fcFinal=`[0:v]${bgFx},split=3[a][b][c];[a]crop=${W}:${ph}:0:0[p1];[b]crop=${W}:${ph}:0:${ph}[p2];[c]crop=${W}:${ph}:0:${2*ph}[p3];[p1][p2][p3]vstack=inputs=3,${assF}[v]`;
 }
 if(s.fx==='photodump'&&Array.isArray(photoIds)&&photoIds.length){
  const ids=photoIds.slice(0,20).map(id=>path.join(DATA,'uploads',path.basename(id))).filter(f=>fs.existsSync(f));
  if(ids.length){
   inputsFinal=[];ids.forEach(f=>inputsFinal.push('-loop','1','-t',String(Math.max(1.2,duration/ids.length)),'-i',f));
   const parts=ids.map((_,i)=>`[${i}:v]${scaleCrop},fps=30,format=yuv420p[v${i}]`).join(';');
   fcFinal=parts+';'+ids.map((_,i)=>`[v${i}]`).join('')+`concat=n=${ids.length}:v=1:a=0,loop=loop=-1:size=32767,trim=duration=${duration},${assF}[v]`;
   audioIdx=ids.length;
  }
 }
 const args=['-y',...inputsFinal,'-ss',String(start),'-t',String(duration),'-i',audioInput,
  '-filter_complex',fcFinal,
  '-map','[v]','-map',audioIdx+':a','-t',String(duration),'-r','30','-c:v','libx264','-preset','veryfast',
  '-crf',paid?'20':'23','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-shortest',out];
 await new Promise((ok,no)=>{const p=spawn('ffmpeg',args);let err='';p.stderr.on('data',d=>err+=d);
  p.on('error',no);p.on('close',c=>c===0?ok():no(new Error('Render failed, try again')));});
 job.file='/api/lyric-video/file/'+job.id+'.mp4';job.status='done';
}
async function handle(req,res,p,u,port){
 try{
  if(p==='/api/lyric-video/templates'){
    send(res,200,{templates:Object.entries(TEMPLATES).map(([id,t])=>({id,name:t.name,desc:t.desc,video:t.bg==='video'})),
     filters:Object.entries(FILTERS).map(([id,f])=>({id,name:f.name,desc:f.desc})),
     plans:{free:{price:0,maxSeconds:60,watermark:true,hd:false},...PLANS},
     paymentsConfigured:darajaConfigured(),aiSync:!!process.env.GROQ_API_KEY});return true;}
  if(p==='/api/lyric-video/search'){
    const d=await jget(`https://ytm.xcasper.tech/api/search?q=${enc(u.searchParams.get('q')||'')}`);
    const results=(d.results||[]).filter(r=>r.videoId&&r.type==='song').map(r=>({id:r.videoId,title:r.title,artist:(r.artists||[]).map(a=>a.name).join(', ')||'',thumb:r.thumbnail}));
    if(d.topResult)results.unshift({id:d.topResult.videoId,title:d.topResult.title,artist:(d.topResult.subtitle||'').split('•')[1]?.trim()||'',thumb:d.topResult.thumbnail});
    const seen=new Set();const uniq=results.filter(r=>{const k=(r.title+'|'+r.artist).toLowerCase().replace(/[^a-z0-9]/g,'');if(seen.has(r.id)||seen.has(k))return false;seen.add(r.id);seen.add(k);return true;});
    send(res,200,{results:uniq.slice(0,15)});return true;}
  if(p==='/api/lyric-video/lyrics'){
    const title=u.searchParams.get('title')||'',artist=u.searchParams.get('artist')||'';
    let d;try{d=await jget(`https://lrclib.net/api/get?track_name=${enc(title)}&artist_name=${enc(artist)}`);}
    catch(e){const s=await jget(`https://lrclib.net/api/search?track_name=${enc(title)}&artist_name=${enc(artist)}`);d=(s||[]).find(x=>x.syncedLyrics);if(!d)throw new Error('No synced lyrics found');}
    send(res,200,{lines:parseLRC(d.syncedLyrics),duration:d.duration});return true;}
  if(p==='/api/lyric-video/upload'&&req.method==='POST'){
    const kind=['audio','photo'].includes(u.searchParams.get('kind'))?u.searchParams.get('kind'):'video';
    const nameExt=path.extname(u.searchParams.get('name')||'').toLowerCase();
    const okExt=kind==='audio'?['.mp3','.m4a','.wav','.ogg','.aac']:kind==='photo'?['.jpg','.jpeg','.png','.webp']:['.mp4','.mov','.webm','.mkv','.m4v'];
    const ext=okExt.includes(nameExt)?nameExt:(kind==='audio'?'.mp3':kind==='photo'?'.jpg':'.mp4');
    const buf=await readRaw(req,80*1024*1024);
    const id=crypto.randomBytes(8).toString('hex')+ext;
    fs.mkdirSync(path.join(DATA,'uploads'),{recursive:true});fs.writeFileSync(path.join(DATA,'uploads',id),buf);
    send(res,200,{uploadId:id,kind});return true;}
  if(p==='/api/lyric-video/sync'&&req.method==='POST'){
    const b=JSON.parse(await readRaw(req,512*1024));
    const audioPath=b.audioUploadId?path.join(DATA,'uploads',path.basename(b.audioUploadId)):null;
    if(audioPath&&!fs.existsSync(audioPath))throw new Error('Audio upload not found');
    const out=await syncLyrics(audioPath,b.lyrics||'',b.duration);
    send(res,200,out);return true;}
  if(p==='/api/lyric-video/pay'&&req.method==='POST'){
    const b=JSON.parse(await readRaw(req,64*1024));
    try{send(res,200,await createOrder(b.plan,b.phone));}
    catch(e){send(res,e.code||400,{error:e.message});}
    return true;}
  if(p==='/api/lyric-video/daraja/callback'&&req.method==='POST'){
    const b=JSON.parse(await readRaw(req,256*1024).catch(()=>Buffer.from('{}')));
    handleCallback(b);send(res,200,{ResultCode:0,ResultDesc:'Accepted'});return true;}
  if(p.startsWith('/api/lyric-video/order/')){
    const orders=loadJSON('orders.json',{}),o=orders[p.split('/').pop()];
    if(!o){send(res,404,{error:'order not found'});return true;}
    send(res,200,{status:o.status,plan:o.plan,amount:o.amount,token:o.status==='paid'?o.token:null,
     error:o.status==='failed'?'Payment not completed. Try again.':null});return true;}
  if(p==='/api/lyric-video/pass'){
    const pass=checkPass(u.searchParams.get('token'),false);
    send(res,200,pass?{valid:true,plan:pass.plan,usesLeft:pass.usesLeft,expiresAt:pass.expiresAt}:{valid:false});return true;}
  if(p==='/api/lyric-video/render'&&req.method==='POST'){
    const b=JSON.parse(await readRaw(req,2*1024*1024));
    const duration=Math.min(600,Math.max(10,+b.duration||30));
    const wantsPaid=duration>60||b.full||b.hd||b.noWatermark;
    let pass=null;
    if(wantsPaid){
      pass=checkPass(b.passToken,true);
      if(!pass){send(res,402,{error:'Full song / HD / no watermark needs a paid pass. Free is 60s with watermark.',
        plans:PLANS});return true;}
    }
    const id=crypto.randomBytes(8).toString('hex');
    const job={id,status:'queued',songId:b.songId,title:b.title||'Song',artist:b.artist||'',
     thumb:b.thumb||'',template:TEMPLATES[b.template]?b.template:'karaoke',
     start:Math.max(0,+b.start||0),duration:wantsPaid?duration:Math.min(60,duration),
     uploadId:b.uploadId||null,photoIds:Array.isArray(b.photoIds)?b.photoIds.slice(0,20):[],audioUploadId:b.audioUploadId||null,lines:b.lines||null,
     paid:!!pass,passToken:pass?b.passToken:null,
     offset:Math.max(-10,Math.min(10,+b.offset||0)),
     bg:b.bg&&typeof b.bg==='object'?{blur:+b.bg.blur,darken:+b.bg.darken,brightness:+b.bg.brightness,zoom:+b.bg.zoom,saturation:+b.bg.saturation,filter:FILTERS[b.bg.filter]?b.bg.filter:'none'}:null};
    jobs[id]=job;enqueue(job,port);
    send(res,200,{jobId:id,paid:job.paid,duration:job.duration});return true;}
  if(p.startsWith('/api/lyric-video/job/')){
    const j=jobs[p.split('/').pop()];if(!j){send(res,404,{error:'job not found'});return true;}
    send(res,200,{status:j.status,file:j.file||null,error:j.error||null,paid:!!j.paid});return true;}
  if(p.startsWith('/api/lyric-video/file/')){
    const f=path.join(DATA,'exports',path.basename(p));
    if(!fs.existsSync(f)){send(res,404,{error:'not found'});return true;}
    res.writeHead(200,{'content-type':'video/mp4','content-disposition':'attachment; filename="bera-lyric-video.mp4"'});
    fs.createReadStream(f).pipe(res);return true;}
 }catch(e){send(res,500,{error:e.message});return true;}
 return false;
}
module.exports={handle,_internals:{TEMPLATES,FILTERS,filterChain,PLANS,parseLRC,syncLyrics,issuePass,checkPass,handleCallback,normPhone,buildASS}};
