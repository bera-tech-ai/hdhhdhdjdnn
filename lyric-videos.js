'use strict';
// Lyric Videos inside Bera Songs: 26 templates, custom audio+lyrics (Groq Whisper AI sync,
// LRC, or manual even-split), Free 60s watermark 720p, paid full song HD no watermark
// (Single KES50 / Monthly KES200 / Yearly KES1000 via Daraja STK). Render queue: 1 at a time.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {spawn}=require('child_process');
const EMOJI_PNGS=require('./emoji-pngs');
const jobs={},enc=encodeURIComponent;
const DATA=process.env.VERCEL?'/tmp/bera-lyric-videos':path.join(__dirname,'.lyric-videos');
const PLANS={single:{price:50,label:'Single full video',days:0,uses:1},
 monthly:{price:200,label:'Monthly unlimited',days:30,uses:0},
 yearly:{price:1000,label:'Yearly unlimited',days:365,uses:0}};
function send(res,code,body){res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(body));}
function readRaw(req,limit){return new Promise((ok,no)=>{let s=0;const c=[];req.on('data',d=>{s+=d.length;if(s>limit){no(new Error('too large'));req.destroy();}c.push(d);});req.on('end',()=>ok(Buffer.concat(c)));req.on('error',no);});}
async function jget(url){const r=await fetch(url,{headers:{'user-agent':'BeraSongs/1.0'},signal:AbortSignal.timeout(25000)});if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}
function parseLRC(lrc){const out=[];
 for(const raw of (lrc||'').split('\n')){
  const heads=[...raw.matchAll(/\[(\d+):([\d.]+)\]/g)];if(!heads.length)continue;
  const body=raw.replace(/\[\d+:[\d.]+\]/g,'');
  // Enhanced LRC word tags: <mm:ss.xx>word
  const wt=[...body.matchAll(/<(\d+):([\d.]+)>([^<]*)/g)];
  const text=body.replace(/<\d+:[\d.]+>/g,'').trim();if(!text)continue;
  for(const h of heads){const t=+h[1]*60+ +h[2];
   const words=wt.length?wt.map(w=>({t:+w[1]*60+ +w[2],text:w[3].trim()})).filter(w=>w.text):null;
   out.push(words&&words.length?{t,text,words}:{t,text});}}
 return out.sort((a,b)=>a.t-b.t);}
// LRCLIB lyricsfile (YAML) carries true word-level sync when hasWordSync.
function parseLyricsFile(y){
 if(!y||typeof y!=='string'||!y.includes('start_ms'))return null;
 const lines=[];let cur=null,word=null;
 const unq=v=>{v=v.trim();if(v.startsWith("'")&&v.endsWith("'"))return v.slice(1,-1).replace(/''/g,"'");
  if(v.startsWith('"')&&v.endsWith('"')){try{return JSON.parse(v);}catch(e){return v.slice(1,-1);}}return v;};
 for(const raw of y.split('\n')){
  let m;
  if(m=raw.match(/^- text:\s?(.*)$/)){cur={t:0,text:unq(m[1]),words:[]};lines.push(cur);word=null;}
  else if(cur&&(m=raw.match(/^  start_ms:\s*(\d+)/)))cur.t=+m[1]/1000;
  else if(cur&&(m=raw.match(/^  end_ms:\s*(\d+)/)))cur.end=+m[1]/1000;
  else if(cur&&(m=raw.match(/^  - text:\s?(.*)$/))){word={t:cur.t,text:unq(m[1]).trim()};if(word.text)cur.words.push(word);else word=null;}
  else if(word&&(m=raw.match(/^    start_ms:\s*(\d+)/)))word.t=+m[1]/1000;
 }
 const out=lines.filter(l=>l.text&&l.text.trim()).map(l=>{
  l.text=l.text.trim();if(!l.words.length)delete l.words;return l;});
 return out.length?out:null;
}
async function fetchLyrics(title,artist){
 let d;try{d=await jget(`https://lrclib.net/api/get?track_name=${enc(title)}&artist_name=${enc(artist)}`);}
 catch(e){const s=await jget(`https://lrclib.net/api/search?track_name=${enc(title)}&artist_name=${enc(artist)}`);
  d=(s||[]).find(x=>x.syncedLyrics);if(!d)throw new Error('No synced lyrics found');}
 const wordLines=parseLyricsFile(d.lyricsfile);
 if(wordLines)return{lines:wordLines,duration:d.duration,sync:'word'};
 const lines=parseLRC(d.syncedLyrics);
 return{lines,duration:d.duration,sync:lines.some(l=>l.words)?'word':'line'};
}
// Real word start times: provider word sync if present, else spread by word
// length across the line's ACTUAL sung span (line end / next line), never a
// fixed pace cap that rushes words ahead of the voice.
function wordTimes(line,nextT){
 const words=line.text.split(/\s+/).filter(Boolean);
 if(line.words&&line.words.length){
  const ws=line.words.map(w=>({t:w.t,text:w.text}));
  const end=line.end||nextT||ws[ws.length-1].t+0.6;
  return{words:ws,end:Math.max(end,ws[ws.length-1].t+0.25)};
 }
 const weights=words.map(w=>Math.max(2,w.replace(/[^A-Za-z0-9']/g,'').length)+1.2);
 const total=weights.reduce((a,b)=>a+b,0);
 let end=line.end||0;
 if(!end||end<=line.t){
  const gap=nextT?nextT-line.t:0;
  const natural=words.length*0.52+0.4;
  end=line.t+(gap>0?Math.min(gap,Math.max(natural,gap*0.92)):natural);
 }
 let acc=line.t;const span=Math.max(0.6,end-line.t);
 const ws=words.map((w,i)=>{const t=acc;acc+=span*weights[i]/total;return{t:+t.toFixed(3),text:w};});
 return{words:ws,end};
}
const EMOJI_MAP={love:'❤️',heart:'❤️',baby:'❤️',kiss:'❤️',beautiful:'❤️',girl:'❤️',darling:'❤️',happy:'😊',smile:'😊',joy:'😊',sad:'😢',cry:'😢',tears:'😢',hurt:'😢',pain:'😢',alone:'😢',lost:'😢',broken:'💔',heartbreak:'💔',fire:'🔥',hot:'🔥',burn:'🔥',dream:'🌙',night:'🌙',moon:'🌙',sleep:'😴',home:'🏠',house:'🏠',king:'👑',queen:'👑',money:'💰',rain:'🌧️',shadow:'🌑',dark:'🌑',star:'⭐',fly:'✈️',plane:'✈️',car:'🚗',drive:'🚗',ocean:'🌊',waves:'🌊',sun:'☀️',cold:'❄️',snow:'❄️',rose:'🥀',diamond:'💎',shine:'💎',pray:'🙏',god:'🙏',angel:'👼',devil:'😈',party:'🍾',drink:'🍾',pills:'💊',gun:'🔫',death:'⚰️',die:'⚰️',eyes:'👁️',see:'👁️',mind:'🧠',head:'🧠',think:'💭',time:'⏰',wake:'⏰',phone:'📱',call:'📱',leave:'🚪',run:'🏃',dance:'💃',music:'🎵',song:'🎵'};
function emojiForWord(t){const w=String(t||'').toLowerCase().replace(/[^a-z']/g,'');return EMOJI_MAP[w]||null;}
// DejaVu advance widths (per 1000em, ASCII 32-126) to place emoji PNG overlays
// inline exactly where the preview shows the emoji replacing the word.
const FONT_W={"sans": [318, 401, 460, 838, 636, 950, 780, 275, 390, 390, 500, 838, 318, 361, 318, 337, 636, 636, 636, 636, 636, 636, 636, 636, 636, 636, 337, 337, 838, 838, 838, 531, 1000, 684, 686, 698, 770, 632, 575, 775, 752, 295, 295, 656, 557, 863, 748, 787, 603, 787, 695, 635, 611, 732, 684, 989, 685, 611, 685, 390, 337, 390, 838, 500, 500, 613, 635, 550, 635, 615, 352, 635, 634, 278, 278, 579, 278, 974, 634, 612, 635, 635, 411, 521, 392, 634, 592, 818, 592, 592, 525, 636, 337, 636, 838], "sansB": [348, 456, 521, 838, 696, 1002, 872, 306, 457, 457, 523, 838, 380, 415, 380, 365, 696, 696, 696, 696, 696, 696, 696, 696, 696, 696, 400, 400, 838, 838, 838, 580, 1000, 774, 762, 734, 830, 683, 683, 821, 837, 372, 372, 775, 637, 995, 837, 850, 733, 850, 770, 720, 682, 812, 774, 1103, 771, 724, 725, 457, 365, 457, 838, 500, 500, 675, 716, 593, 716, 678, 435, 716, 712, 343, 343, 665, 343, 1042, 712, 687, 716, 716, 493, 595, 478, 712, 652, 924, 645, 652, 582, 712, 365, 712, 838], "serif": [318, 402, 460, 838, 636, 950, 890, 275, 390, 390, 500, 838, 318, 338, 318, 337, 636, 636, 636, 636, 636, 636, 636, 636, 636, 636, 337, 337, 838, 838, 838, 536, 1000, 722, 735, 765, 802, 730, 694, 799, 872, 395, 401, 747, 664, 1024, 875, 820, 673, 820, 753, 685, 667, 843, 722, 1028, 712, 660, 695, 390, 337, 390, 838, 500, 500, 596, 640, 560, 640, 592, 370, 640, 644, 320, 310, 606, 320, 948, 644, 602, 640, 640, 478, 513, 402, 644, 565, 856, 564, 565, 527, 636, 337, 636, 838], "serifB": [348, 439, 521, 838, 696, 950, 903, 306, 473, 473, 523, 838, 348, 415, 348, 365, 696, 696, 696, 696, 696, 696, 696, 696, 696, 696, 369, 369, 838, 838, 838, 586, 1000, 776, 845, 796, 867, 762, 710, 854, 945, 468, 473, 869, 703, 1107, 914, 871, 752, 871, 831, 722, 744, 872, 776, 1123, 776, 714, 730, 473, 365, 473, 838, 500, 500, 648, 699, 609, 699, 636, 430, 699, 727, 380, 362, 693, 380, 1058, 727, 667, 699, 699, 527, 563, 462, 727, 581, 861, 596, 581, 568, 643, 364, 643, 838], "mono": [602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602], "monoB": [602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602, 602]};
function textWidth(text,font,bold,size,spacing){
 const table=FONT_W[(font==='serif'?'serif':font==='mono'?'mono':'sans')+(bold?'B':'')]||FONT_W.sans;
 let w=0;for(const ch of String(text)){const c=ch.codePointAt(0);
  w+=(c>=32&&c<=126?table[c-32]:600)/1000*size+(spacing||0);}
 return w*0.88;} // libass renders ~0.88x nominal advance at PlayRes scale (frame-measured)
function assTime(s){s=Math.max(0,s);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),sec=(s%60).toFixed(2).padStart(5,'0');return `${h}:${String(m).padStart(2,'0')}:${sec}`;}
function esc(t){return String(t||'').replace(/[{}]/g,'').replace(/\n/g,' ');}
// 38 templates: style + background. bg: cover|video|gradient colors|black ; deco prefix/suffix symbols
const TEMPLATES={
 karaoke:{name:'Karaoke Cover',desc:'Bright cover, word-by-word highlight',size:54,primary:'&H0000FFFF',secondary:'&H00FFFFFF',align:2,marginV:420,bold:1,spacing:0,bg:'cover'},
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
 moonmask:{name:'Moon Mask Cinematic',desc:'Moon circle cinematic frame',size:54,primary:'&H00FFFFFF',secondary:'&H00FFE9A8',align:2,marginV:320,bold:1,spacing:1,bg:['0x02040f','0x10204a','0x000000'],fx:'moonmask',deco:'☾'},
 y2kchrome:{name:'Y2K Chrome',desc:'CapCut Y2K chrome shine',size:58,primary:'&H00FFFFFF',secondary:'&H00FFE14F',align:5,marginV:0,bold:1,spacing:2,bg:['0x0f172a','0x581c87','0x020617'],fx:'y2kchrome',deco:'★'},
 loveletter:{name:'Love Letter',desc:'Handwritten love letter',size:54,primary:'&H00FFFFFF',secondary:'&H00FFB6E8',align:5,marginV:0,bold:0,spacing:1,bg:['0x2a0a1a','0x5b1230','0x12040c'],fx:'loveletter',deco:'♥'},
 concertstage:{name:'Concert Stage',desc:'Stage lights, crowd energy',size:62,primary:'&H00FFFFFF',secondary:'&H0000D7FF',align:5,marginV:0,bold:1,spacing:1,bg:'video',fx:'concertstage'},
 galaxystars:{name:'Galaxy Stars',desc:'Dreamy galaxy stars',size:54,primary:'&H00FFFFFF',secondary:'&H00FFB6E8',align:5,marginV:0,bold:1,spacing:2,bg:['0x020617','0x1e1b4b','0x000000'],fx:'galaxystars',deco:'★'},
 beachsunset:{name:'Beach Sunset',desc:'Waves and orange sunset',size:54,primary:'&H00FFFFFF',secondary:'&H00FFE9A8',align:2,marginV:360,bold:1,spacing:1,bg:['0x431407','0x9a3412','0x111827'],fx:'beachsunset'},
 snowwinter:{name:'Snow Winter',desc:'Falling snow, soft sad',size:54,primary:'&H00FFFFFF',secondary:'&H00FFB24F',align:5,marginV:0,bold:0,spacing:2,bg:['0x0f172a','0x334155','0x020617'],fx:'snowwinter',deco:'❄'},
 graffiti:{name:'Graffiti Wall',desc:'Spray-paint bold words',size:68,primary:'&H0000FFFF',secondary:'&H00FF4FD8',align:5,marginV:0,bold:1,spacing:1,bg:'video',fx:'graffiti'},
 comicpop:{name:'Comic Pop',desc:'Comic bubble fun lyrics',size:56,primary:'&H00000000',secondary:'&H003B3BFF',align:5,marginV:0,bold:1,spacing:0,bg:['0xfacc15','0xf472b6','0x2563eb'],fx:'comicpop'},
 vinyl:{name:'Vinyl Record',desc:'Retro vinyl spinning feel',size:54,primary:'&H00FFFFFF',secondary:'&H00FFE9A8',align:2,marginV:340,bold:1,spacing:3,bg:'black',fx:'vinyl',deco:'♪'},
 matrix:{name:'Matrix Code',desc:'Green code rain rap',size:56,primary:'&H0059D130',secondary:'&H00FFFFFF',align:5,marginV:0,bold:1,spacing:2,bg:'black',fx:'matrix'},
 splitduet:{name:'Split Duet',desc:'Split-screen duet style',size:54,primary:'&H00FFFFFF',secondary:'&H0000FFFF',align:5,marginV:0,bold:1,spacing:1,bg:'video',fx:'splitduet'},
 vhsretro:{name:'VHS Retro',desc:'Old camera VHS date feel',size:54,primary:'&H00FFFFFF',secondary:'&H0000FFFF',align:2,marginV:300,bold:1,spacing:2,bg:'video',fx:'vhsretro'}};
function fxChain(s,W,H,beat){if(!s.fx)return '';const bpm=Math.min(200,Math.max(50,(beat&&beat.bpm)||120)),bo=(beat&&beat.offset)||0,bf=(bpm/60).toFixed(4);
 const b=Math.max(8,Math.round(18*W/720));
 switch(s.fx){
  case 'velocity':return `,zoompan=z='1.12+0.10*max(0,sin(2*PI*${bf}*(on/30-${bo.toFixed(3)})))':d=1:s=${W}x${H}:fps=30`;
  case 'zoom3d':return `,zoompan=z='min(1.35,1+on*0.0009)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30`;
  case 'beatflash':return `,eq=brightness='0.12*pow(max(0,sin(2*PI*${bf}*(t-${bo.toFixed(3)}))),3)':eval=frame,boxblur=2:1`;
  case 'moodyframe':return `,drawbox=x=${b}:y=${b}:w=iw-${2*b}:h=ih-${2*b}:color=red@0.85:t=${Math.max(4,b/3)},drawbox=x=${2*b}:y=${2*b}:w=iw-${4*b}:h=ih-${4*b}:color=yellow@0.55:t=3,vignette=PI/4`;
  case 'butterfly':return `,eq=saturation=1.25:brightness=0.04,hue=h=8,noise=alls=4:allf=t`;
  case 'playerfloat':return `,drawbox=x=iw*0.08:y=ih*0.62:w=iw*0.84:h=ih*0.20:color=black@0.55:t=fill,drawbox=x=iw*0.12:y=ih*0.78:w=iw*0.76:h=6:color=white@0.8:t=fill`;
  case 'fairylight':return `,eq=brightness=0.03:saturation=1.2,noise=alls=18:allf=t+u,vignette=PI/4.5`;
  case 'nightwalk':return `,eq=brightness=-0.08:saturation=0.8,vignette=PI/3.9`;
  case 'massred':return `,eq=saturation=1.1,drawbox=x=0:y=ih*0.42:w=iw:h=ih*0.16:color=red@0.18:t=fill,vignette=PI/4`;
  case 'moonmask':return `,vignette=PI/3.2,eq=brightness=-0.04`;
  case 'y2kchrome':return `,eq=saturation=1.35:contrast=1.1,hue=h=12,vignette=PI/4.5`;
  case 'loveletter':return `,eq=saturation=1.15:brightness=0.03,vignette=PI/4.2`;
  case 'concertstage':return `,eq=saturation=1.3:contrast=1.12,drawbox=x=0:y=ih*0.82:w=iw:h=ih*0.18:color=black@0.65:t=fill`;
  case 'galaxystars':return `,noise=alls=28:allf=u,eq=brightness=0.02,vignette=PI/4`;
  case 'beachsunset':return `,colorbalance=rs=0.22:gs=0.05:bs=-0.18,eq=saturation=1.25`;
  case 'snowwinter':return `,noise=alls=22:allf=u,eq=saturation=0.75:brightness=0.04`;
  case 'graffiti':return `,eq=saturation=1.45:contrast=1.15`;
  case 'comicpop':return `,eq=saturation=1.35:contrast=1.08`;
  case 'vinyl':return `,noise=alls=10:allf=t,vignette=PI/3.6`;
  case 'matrix':return `,hue=h=90:s=1.4,eq=contrast=1.2:brightness=-0.05,noise=alls=14:allf=t`;
  case 'splitduet':return `,drawbox=x=iw/2-2:y=0:w=4:h=ih:color=white@0.85:t=fill`;
  case 'vhsretro':return `,noise=alls=18:allf=t,eq=saturation=0.8:contrast=0.95,rgbashift=rh=3:bh=-3`;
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
const TEXT_COLORS={yellow:'&H000AD6FF',white:'&H00FFFFFF',pink:'&H00E28AFF',green:'&H0060D71E',red:'&H005B5BFF',blue:'&H00FFB24F'};
const TEXT_FONTS={sans:'DejaVu Sans',serif:'DejaVu Serif',mono:'DejaVu Sans Mono',condensed:'DejaVu Sans Condensed'};
const TEXT_ANIMS=['none','pop','fade','typewriter','slide','emoji'];
const TEXT_POS={top:8,center:5,bottom:2};
function buildASS(lines,tpl,start,dur,title,artist,W,H,watermark,offset,opts){offset=+offset||0;opts=opts||{};
 const textScale=Math.min(1.5,Math.max(0.6,+opts.textScale||1));
 const fontName=TEXT_FONTS[opts.font]||'DejaVu Sans';
 const outlineW=Math.min(10,Math.max(0,opts.outline==null?3:+opts.outline||0));
 const glowW=Math.min(10,Math.max(0,+opts.glow||0));
 const s=TEMPLATES[tpl]||TEMPLATES.karaoke,k=W/720;
 const fontSize=Math.round(s.size*k*textScale);
 const bold=opts.bold==null?s.bold:(opts.bold?1:0);
 const align=TEXT_POS[opts.position]||s.align;
 const marginV=opts.position==='top'?Math.round(150*k):opts.position==='bottom'?Math.round(300*k):Math.round(s.marginV*k);
 const anim=TEXT_ANIMS.includes(opts.animation)?opts.animation:'none';
 const showEmo=(anim==='emoji'||!!s.emoji);
 const animTag=anim==='emoji'?'':anim==='fade'||anim==='typewriter'?'{\\fad(250,250)}':anim==='pop'?'{\\fscx60\\fscy60\\t(0,220,\\fscx100\\fscy100)}':
  anim==='slide'?'{\\fad(180,180)\\fscx92\\fscy92\\t(0,260,\\fscx100\\fscy100)}':
  glowW>0?`{\\blur${(glowW*0.7).toFixed(1)}}`:'';
 let a=`[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 2\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n`;
 a+=`Style: Main,${fontName},${fontSize},${TEXT_COLORS[opts.textColor]||s.primary},${s.secondary},&H00000000,${glowW>0?(TEXT_COLORS[opts.textColor]||s.primary):'&H64000000'},${bold},${opts.italic?1:0},0,0,100,100,${s.spacing},0,1,${outlineW},${glowW>0?Math.round(glowW*k):2},${align},40,40,${marginV},1\n`;
 a+=`Style: Head,DejaVu Sans,${Math.round(40*k)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,2,1,8,40,40,${Math.round(70*k)},1\n`;
 a+=`Style: Mark,DejaVu Sans,${Math.round(30*k)},&H99FFFFFF,&H99FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,1,0,2,40,40,${Math.round(36*k)},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
 a+=`Dialogue: 0,${assTime(0)},${assTime(dur)},Head,,0,0,0,,${esc(title)}\\N{\\fs${Math.round(30*k)}}${esc(artist)}\n`;
 if(watermark)a+=`Dialogue: 0,${assTime(0)},${assTime(dur)},Mark,,0,0,0,,Made with Bera Songs\n`;
 const emojis=[]; // {emoji,t0,t1,x,y,h} colour PNG overlays, inline replacing the word
 const emoH=Math.round(fontSize*1.02),emoBoxW=Math.round(fontSize*1.02);
 const spaceW=textWidth(' ',opts.font,bold,fontSize,s.spacing);
 // Include a line already singing at `start` (preview shows it; export dropped it).
 const sel=lines.map(l=>({t:l.t+offset,end:l.end?l.end+offset:undefined,text:l.text,words:l.words?l.words.map(w=>({t:w.t+offset,text:w.text})):undefined}))
  .filter((l,i,arr)=>l.t<start+dur&&((arr[i+1]?arr[i+1].t:l.t+4)>start));
 sel.forEach((l,i)=>{
  const nextAbs=sel[i+1]?sel[i+1].t:null;
  const wt=wordTimes(l,nextAbs);
  const t0=Math.max(0,l.t-start);
  const t1=Math.min(dur,Math.max(t0+0.5,wt.end-start));
  if(t1<=0)return;
  if(s.wordsOnly){
    wt.words.forEach((w,j)=>{
     const ws=Math.max(0,w.t-start);
     const we=Math.min(dur,j+1<wt.words.length?wt.words[j+1].t-start:t1);
     if(we<=0||ws>=dur)return;
     const emo=showEmo?emojiForWord(w.text):null;
     if(emo){const dim=EMOJI_PNGS.dim[emo]||[96,96],h=Math.round(fontSize*1.5),wpx=Math.round(h*dim[0]/dim[1]);
      emojis.push({emoji:emo,t0:ws,t1:Math.max(ws+0.15,we),x:Math.round((W-wpx)/2),y:Math.round((H-h)/2),h});
      a+=`Dialogue: 0,${assTime(ws)},${assTime(Math.max(ws+0.15,we))},Main,,0,0,0,,${animTag}\\h\n`;return;}
     a+=`Dialogue: 0,${assTime(ws)},${assTime(Math.max(ws+0.15,we))},Main,,0,0,0,,${s.shake?'{\\fscx115\\fscy115}':animTag}${esc(w.text).toUpperCase()}\n`;});
    return;
  }
  // Tokens with measured widths; we wrap ourselves (WrapStyle 2) so emoji
  // overlay x/y is known exactly, matching the preview's inline emoji.
  const tokens=wt.words.map((w,j)=>{
   const ws=w.t,we=j+1<wt.words.length?wt.words[j+1].t:wt.end;
   const lead=j===0?Math.max(0,ws-l.t):0;
   const emo=showEmo?emojiForWord(w.text):null;
   return{emo,text:w.text,kf:Math.max(5,Math.round((we-ws+lead)*100)),
    width:emo?emoBoxW:textWidth(w.text,opts.font,bold,fontSize,s.spacing)};});
  if(s.deco){const dw=textWidth(s.deco,opts.font,bold,fontSize,s.spacing);
   tokens.unshift({deco:1,text:s.deco,kf:0,width:dw});
   tokens.push({deco:1,text:s.deco,kf:0,width:dw});}
  const maxW=W-80,visual=[];let cur=[],curW=0;
  for(const tok of tokens){
   const add=(cur.length?spaceW:0)+tok.width;
   if(cur.length&&curW+add>maxW){visual.push({toks:cur,width:curW});cur=[tok];curW=tok.width;}
   else{cur.push(tok);curW+=add;}}
  if(cur.length)visual.push({toks:cur,width:curW});
  const lineH=Math.round(fontSize*1.32),totalH=lineH*visual.length;
  const topY=align===5?Math.round((H-totalH)/2):align===8?marginV:H-marginV-totalH;
  const kk=visual.map((vl,vi)=>{
   let x=(W-vl.width)/2;
   const parts=vl.toks.map(tok=>{
    const tx=x;x+=tok.width+spaceW;
    if(tok.emo){const dim=EMOJI_PNGS.dim[tok.emo]||[96,96],wpx=Math.round(emoH*dim[0]/dim[1]);
     emojis.push({emoji:tok.emo,t0,t1,x:Math.round(tx+(emoBoxW-wpx)/2),
      y:Math.round(topY+vi*lineH+(lineH-emoH)/2),h:emoH});
     // hard spaces reserve the emoji's slot in the ASS line
     return `{\\kf${tok.kf}}`+'\\h'.repeat(Math.max(1,Math.round(emoBoxW/Math.max(1,spaceW))));}
    return tok.deco?esc(tok.text):`{\\kf${tok.kf}}${esc(tok.text)}`;});
   return parts.join(' ');}).join('\\N');
  a+=`Dialogue: 0,${assTime(t0)},${assTime(t1)},Main,,0,0,0,,${animTag}${kk}\n`;
 });
 return{ass:a,emojis};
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
   fd.append('timestamp_granularities[]','word');
   fd.append('timestamp_granularities[]','segment');
   if(plain.length)fd.append('prompt',plain.join(' ').slice(0,800));
   const r=await fetch('https://api.groq.com/openai/v1/audio/transcriptions',
    {method:'POST',headers:{authorization:'Bearer '+process.env.GROQ_API_KEY},body:fd,signal:AbortSignal.timeout(120000)});
   const d=await r.json();
   const segs=(d.segments||[]).filter(s=>s.text&&s.text.trim());
   const heard=(d.words||[]).filter(w=>w.word&&String(w.word).trim())
    .map(w=>({t:+w.start,end:+w.end,text:String(w.word).trim()}));
   if(heard.length&&plain.length){
    // Align pasted lyrics onto heard word times by sequence (word count walk,
    // resync on exact matches) so highlight follows the actual voice.
    const norm=w=>w.toLowerCase().replace(/[^a-z0-9']/g,'');
    let hi=0;const out=[];
    for(const lineText of plain){
     const ws=lineText.split(/\s+/).filter(Boolean);const timed=[];
     for(const w of ws){
      let found=-1;
      for(let k=hi;k<Math.min(heard.length,hi+14);k++)if(norm(heard[k].text)===norm(w)){found=k;break;}
      if(found>=0){hi=found;timed.push({t:heard[hi].t,text:w});hi++;}
      else if(hi<heard.length){timed.push({t:heard[hi].t,text:w});hi++;}
      else timed.push({t:timed.length?timed[timed.length-1].t+0.4:(out.length?out[out.length-1].end||0:0),text:w});
     }
     if(timed.length)out.push({t:timed[0].t,end:Math.min(heard.length&&hi<heard.length?heard[hi].t:timed[timed.length-1].t+0.8,timed[timed.length-1].t+1.2),text:lineText,words:timed});
    }
    if(out.length)return{lines:out,method:'ai-word-aligned',sync:'word'};
   }
   if(segs.length){
    if(plain.length&&Math.abs(plain.length-segs.length)<=Math.max(4,segs.length*0.5))
     return{lines:segs.map((s,i)=>({t:s.start,end:s.end,text:plain[Math.min(i,plain.length-1)]})),method:'ai-aligned',sync:'line'};
    return{lines:segs.map(s=>({t:s.start,end:s.end,text:s.text.trim()})),method:'ai-transcribed',sync:'line'};
   }
  }catch(e){/* fall through to manual */}
 }
 if(!plain.length)throw new Error('Paste your lyrics or add a Groq key for AI sync');
 const dur=Math.max(10,+duration||180),step=dur/plain.length;
 return{lines:plain.map((text,i)=>({t:+(i*step).toFixed(2),text})),method:'manual-even'};
}

// ---- beat detection: hear the music flow (no API key) ----
// Decode mono PCM via ffmpeg, onset envelope from energy rises, tempo by
// autocorrelation 55-190 BPM, phase from strongest onsets. Cached per key.
const beatCache={};
function decodePCM(input,seconds){
 return new Promise((ok,no)=>{
  const args=['-v','error'];if(seconds)args.push('-t',String(seconds));
  args.push('-i',input,'-ac','1','-ar','11025','-f','s16le','-');
  const p=spawn('ffmpeg',args);const chunks=[];let size=0;
  p.stdout.on('data',d=>{size+=d.length;if(size<40*1024*1024)chunks.push(d);});
  const killer=setTimeout(()=>p.kill('SIGKILL'),45000);
  p.on('error',e=>{clearTimeout(killer);no(e);});
  p.on('close',c=>{clearTimeout(killer);c===0&&chunks.length?ok(Buffer.concat(chunks)):no(new Error('beat decode failed'));});
 });
}
function fftMag(frame){ // iterative radix-2 FFT, returns magnitudes
 const N=frame.length,re=new Float64Array(frame),im=new Float64Array(N);
 for(let i=1,j=0;i<N;i++){let bit=N>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;
  if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
 for(let len=2;len<=N;len<<=1){const ang=-2*Math.PI/len;
  for(let i=0;i<N;i+=len)for(let k=0;k<len/2;k++){
   const wr=Math.cos(ang*k),wi=Math.sin(ang*k);
   const ur=re[i+k],ui=im[i+k];
   const vr=re[i+k+len/2]*wr-im[i+k+len/2]*wi,vi=re[i+k+len/2]*wi+im[i+k+len/2]*wr;
   re[i+k]=ur+vr;im[i+k]=ui+vi;re[i+k+len/2]=ur-vr;im[i+k+len/2]=ui-vi;}}
 const mag=new Float32Array(N/2);
 for(let i=0;i<N/2;i++)mag[i]=Math.hypot(re[i],im[i]);
 return mag;
}
function beatsFromPCM(buf){
 const sr=11025,N=1024,hop=256,total=Math.floor(buf.length/2);
 const frames=Math.floor((total-N)/hop);
 if(frames<200)return null;
 // Spectral flux onset: rises in frequency energy = drum/voice attacks,
 // far more musical than raw loudness (which locks onto arpeggios).
 const onset=new Float32Array(frames);let prev=null,mean=0;
 const win=new Float32Array(N);
 for(let i=0;i<N;i++)win[i]=0.5-0.5*Math.cos(2*Math.PI*i/(N-1));
 for(let f=0;f<frames;f++){
  const frame=new Float32Array(N),base=f*hop;
  for(let i=0;i<N;i++)frame[i]=buf.readInt16LE((base+i)*2)/32768*win[i];
  const mag=fftMag(frame);
  if(prev){let flux=0;
   for(let i=1;i<mag.length;i++){const d=Math.log1p(mag[i]*20)-Math.log1p(prev[i]*20);if(d>0)flux+=d;}
   onset[f]=flux;mean+=flux;}
  prev=mag;
 }
 const n=frames;mean/=n;
 for(let i=0;i<n;i++)onset[i]=Math.max(0,onset[i]-mean*0.7);
 const fps=sr/hop;
 const ac=lag=>{let sc=0;for(let i=0;i+lag<n;i++)sc+=onset[i]*onset[i+lag];return sc/Math.max(1,n-lag);};
 const scoreAt=bpm=>{const lag=Math.max(2,Math.round(fps*60/bpm));
  return{score:ac(lag)+0.5*ac(2*lag)+0.33*ac(3*lag),lag};};
 let best=null;
 for(let bpm=55;bpm<=190;bpm+=0.5){
  const{score,lag}=scoreAt(bpm);
  const w=1-Math.abs(Math.log2(bpm/105))*0.10;
  if(!best||score*w>best.score)best={bpm,score:score*w,raw:score,lag};
 }
 if(!best||best.score<=0)return null;
 // Subdivisions (dotted-eighth arpeggio = 4/3x, double-time = 2x) can win;
 // if a musical subharmonic scores nearly as well, that slower pulse is the beat.
 for(const div of[2,1.5,4/3]){
  const cand=best.bpm/div;if(cand<58)continue;
  const{score,lag}=scoreAt(cand);
  if(score>=best.raw*0.92){best={bpm:+cand.toFixed(1),score,raw:score,lag};break;}
 }
 let bestPhase=0,bestSum=-1;
 for(let ph=0;ph<best.lag;ph++){let sum=0;for(let i=ph;i<n;i+=best.lag)sum+=onset[i];
  if(sum>bestSum){bestSum=sum;bestPhase=ph;}}
 return{bpm:+best.bpm.toFixed(1),offset:+(bestPhase/fps).toFixed(3),
  confidence:+Math.min(1,best.raw/8000).toFixed(2)};
}
async function detectBeats(key,input,seconds){
 if(beatCache[key])return beatCache[key];
 try{const b=beatsFromPCM(await decodePCM(input,seconds||240));
  if(b)beatCache[key]=b;return b;}catch(e){return null;}
}

// ---- render queue: strictly 1 at a time ----
let queueChain=Promise.resolve();
function enqueue(job,port){
 job.status='queued';
 queueChain=queueChain.then(async()=>{job.status='rendering';
  try{await render(job,port);}catch(e){job.status='error';job.error=e.message;refundPass(job.passToken);}});
}
async function render(job,port){
 const{template,start,duration,uploadId,imageId,audioUploadId,paid,offset,photoIds}=job;
 const bg=Object.assign({blur:0,darken:0,brightness:0,zoom:1,saturation:1,filter:'none'},job.bg||{});
 const W=paid?1080:720,H=paid?1920:1280;
 const dir=path.join(DATA,'exports');fs.mkdirSync(dir,{recursive:true});
 const tmp=path.join(dir,job.id);fs.mkdirSync(tmp,{recursive:true});
 let lines=job.lines;
 if(!lines){lines=(await fetchLyrics(job.title,job.artist)).lines;}
 if(!lines||!lines.length)throw new Error('No synced lyrics for this song');
 const ass=path.join(tmp,'lyrics.ass');
 const built=buildASS(lines,template,start,duration,job.title,job.artist,W,H,!paid,offset,{textScale:job.textScale,textColor:job.textColor,font:job.font,bold:job.bold,italic:job.italic,outline:job.outline,glow:job.glow,animation:job.animation,position:job.position});
 fs.writeFileSync(ass,built.ass);
 const audioInput=audioUploadId?path.join(DATA,'uploads',path.basename(audioUploadId))
  :`http://127.0.0.1:${port}/api/stream/${enc(job.songId)}`;
 const s=TEMPLATES[template]||TEMPLATES.karaoke;
 let inputs=[],vf='';
 const zoom=Math.min(2.5,Math.max(1,+bg.zoom||1));
 const scaleCrop=`scale=${Math.round(W*zoom)}:${Math.round(H*zoom)}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
 const blurPx=Math.round(Math.min(30,Math.max(0,+bg.blur||0))*(W/720));
 const mult=Math.max(0.05,Math.min(1.6,1-Math.min(0.8,Math.max(0,+bg.darken||0))+(+bg.brightness||0)));
 const sat=Math.min(2,Math.max(0,+bg.saturation||1));
 const bgFx=scaleCrop+(blurPx>0?`,boxblur=${blurPx}:2`:'')+`,lutrgb=r='min(255,val*${mult.toFixed(3)})':g='min(255,val*${mult.toFixed(3)})':b='min(255,val*${mult.toFixed(3)})',eq=saturation=${sat.toFixed(2)}`;
 // Uploaded video ALWAYS becomes the background (any template), never silently dropped.
 if(uploadId){
   const up=path.join(DATA,'uploads',path.basename(uploadId));
   if(!fs.existsSync(up))throw new Error('Uploaded video not found on server — upload it again');
   inputs=['-stream_loop','-1','-i',up];
   vf=bgFx+filterChain(bg.filter,W)+fxChain(s,W,H,job.beat)+(s.slow?',setpts=1.6*PTS':'')+(s.bars?`,drawbox=y=0:h=${Math.round(H*0.09)}:color=black:t=fill,drawbox=y=${Math.round(H*0.91)}:h=${Math.round(H*0.09)}:color=black:t=fill`:'');
 }else if(imageId){
   const img=path.join(DATA,'uploads',path.basename(imageId));
   if(!fs.existsSync(img))throw new Error('Uploaded image not found on server — upload it again');
   inputs=['-loop','1','-framerate','30','-i',img];
   vf=bgFx+filterChain(bg.filter,W)+fxChain(s,W,H,job.beat)+(s.bars?`,drawbox=y=0:h=${Math.round(H*0.09)}:color=black:t=fill,drawbox=y=${Math.round(H*0.91)}:h=${Math.round(H*0.09)}:color=black:t=fill`:'');
 }else if((s.bg==='cover'||bg.filter==='photoframe')&&job.thumb){
   const img=path.join(tmp,'cover.jpg');
   const r=await fetch(job.thumb);fs.writeFileSync(img,Buffer.from(await r.arrayBuffer()));
   inputs=['-loop','1','-framerate','30','-i',img];
   vf='COVERFILL';
 }else if(Array.isArray(s.bg)){
   inputs=['-f','lavfi','-i',`gradients=s=${W}x${H}:c0=${s.bg[0]}:c1=${s.bg[1]}:c2=${s.bg[2]}:c3=${s.bg[0]}:speed=0.002`];vf=bgFx+filterChain(bg.filter,W)+fxChain(s,W,H,job.beat);
 }else{
   inputs=['-f','lavfi','-i',`color=c=black:s=${W}x${H}:r=30`];vf=bgFx+filterChain(bg.filter,W)+fxChain(s,W,H,job.beat);
 }
 const out=path.join(dir,job.id+'.mp4');
 const assF='ass='+ass.replace(/:/g,'\\:');
 const scrim=`,drawbox=x=0:y=0:w=iw:h=${Math.round(H*0.18)}:color=black@0.45:t=fill,drawbox=x=0:y=${Math.round(H*0.82)}:w=iw:h=${Math.round(H*0.18)}:color=black@0.45:t=fill`;
 const adjFx=(blurPx>0?`,boxblur=${blurPx}:2`:'')+`,lutrgb=r='min(255,val*${mult.toFixed(3)})':g='min(255,val*${mult.toFixed(3)})':b='min(255,val*${mult.toFixed(3)})',eq=saturation=${sat.toFixed(2)}`;
 // Photo Frame: black grain background, uploaded media inset centre with white border, B&W.
 const fc=(vf==='COVERFILL'&&bg.filter==='photoframe')
  ? `[0:v]split=2[bgs][fgs];[bgs]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},hue=s=0,eq=brightness=-0.94:contrast=1.3,noise=alls=26:allf=t+u[bg2];[fgs]scale=${Math.round(W*0.84)}:${Math.round(H*0.84)}:force_original_aspect_ratio=increase,crop=${Math.round(W*0.84)}:${Math.round(H*0.84)}${adjFx},hue=s=0,eq=contrast=1.15,pad=iw+14:ih+14:7:7:white[fg2];[bg2][fg2]overlay=(W-w)/2:(H-h)/2${fxChain(s,W,H,job.beat)}${scrim},${assF}[v]`
  :(vf==='COVERFILL')
  ? `[0:v]split=2[bgs][fgs];[bgs]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=24:2,eq=brightness=-0.18:saturation=1.2[bg2];[fgs]scale=${Math.round(W*zoom)}:${Math.round(H*zoom)}:force_original_aspect_ratio=decrease${adjFx}[fg2];[bg2][fg2]overlay=(W-w)/2:(H-h)/2${scrim}${filterChain(bg.filter,W)}${fxChain(s,W,H,job.beat)},${assF}[v]`
  :(bg.filter==='photoframe'&&vf!=='COVERFILL')
  ? `[0:v]${bgFx},split=2[bgs][fgs];[bgs]hue=s=0,eq=brightness=-0.94:contrast=1.3,noise=alls=26:allf=t+u[bg2];[fgs]scale=${Math.round(W*0.84)}:${Math.round(H*0.84)}:force_original_aspect_ratio=increase,crop=${Math.round(W*0.84)}:${Math.round(H*0.84)},hue=s=0,eq=contrast=1.15,pad=iw+14:ih+14:7:7:white[fg2];[bg2][fg2]overlay=(W-w)/2:(H-h)/2${s.slow?',setpts=1.6*PTS':''}${fxChain(s,W,H,job.beat)}${scrim},${assF}[v]`
  : `[0:v]${vf}${scrim},${assF}[v]`;
 let fcFinal=fc,inputsFinal=inputs,audioIdx=1;
 if(s.fx==='triplesplit'&&vf!=='COVERFILL'&&bg.filter!=='photoframe'){
  const ph=Math.floor(H/3);
  fcFinal=`[0:v]${bgFx},split=3[a][b][c];[a]crop=${W}:${ph}:0:0[p1];[b]crop=${W}:${ph}:0:${ph}[p2];[c]crop=${W}:${ph}:0:${2*ph}[p3];[p1][p2][p3]vstack=inputs=3${scrim},${assF}[v]`;
 }
 if(s.fx==='photodump'&&Array.isArray(photoIds)&&photoIds.length){
  const ids=photoIds.slice(0,20).map(id=>path.join(DATA,'uploads',path.basename(id))).filter(f=>fs.existsSync(f));
  if(ids.length){
   inputsFinal=[];ids.forEach(f=>inputsFinal.push('-loop','1','-t',String(Math.max(1.2,duration/ids.length)),'-i',f));
   const parts=ids.map((_,i)=>`[${i}:v]${bgFx}${filterChain(bg.filter,W)},fps=30,format=yuv420p[v${i}]`).join(';');
   fcFinal=parts+';'+ids.map((_,i)=>`[v${i}]`).join('')+`concat=n=${ids.length}:v=1:a=0,loop=loop=-1:size=32767,trim=duration=${duration}${scrim},${assF}[v]`;
   audioIdx=ids.length;
  }
 }
 // Colour emoji overlays: one input per unique emoji, enabled per line timing.
 let fcOut=fcFinal;const emojiInputs=[];
 if(built.emojis.length){
  const uniq=[...new Set(built.emojis.map(e=>e.emoji))];
  const idx={};
  uniq.forEach((e,i)=>{const f=path.join(tmp,'emo'+i+'.png');
   fs.writeFileSync(f,Buffer.from(EMOJI_PNGS.png[e],'base64'));
   idx[e]=audioIdx+1+i;emojiInputs.push('-loop','1','-framerate','30','-i',f);});
  let cur='v';const chains=[];
  built.emojis.forEach((e,i)=>{
   const dim=EMOJI_PNGS.dim[e.emoji]||[96,96],wpx=Math.round(e.h*dim[0]/dim[1]);
   chains.push(`[${idx[e.emoji]}:v]scale=${wpx}:${e.h}[emo${i}]`);
   chains.push(`[${cur}][emo${i}]overlay=${e.x}:${e.y}:enable='between(t,${e.t0.toFixed(2)},${e.t1.toFixed(2)})'[v${i}]`);
   cur='v'+i;});
  fcOut=fcFinal.replace(/\[v\]$/,'[vbase]')+';'+chains.join(';').replace('[v][emo0]','[vbase][emo0]');
  fcOut=fcOut.replace(new RegExp('\\[v'+(built.emojis.length-1)+'\\]$'),'[v]');
 }
 const args=['-y',...inputsFinal,'-ss',String(start),'-t',String(duration),'-i',audioInput,...emojiInputs,
  '-filter_complex',fcOut,
  '-map','[v]','-map',audioIdx+':a','-t',String(duration),'-r','30','-c:v','libx264','-preset','veryfast',
  '-crf',paid?'20':'23','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-shortest',out];
 await new Promise((ok,no)=>{const p=spawn('ffmpeg',args);let err='';p.stderr.on('data',d=>err+=d);
  p.on('error',no);p.on('close',c=>c===0?ok():no(new Error('Render failed, try again')));});
 job.file='/api/lyric-video/file/'+job.id+'.mp4';job.status='done';
}

// ---- expanded song search: YouTube Music InnerTube (20/page + continuation
// for Load More) merged with Casper YTM/YTV. Dedupe by videoId only, so
// versions/albums of the same song all show instead of a handful.
async function fetchJson(url,opts,ms){
 const r=await fetch(url,{...(opts||{}),signal:AbortSignal.timeout(ms||15000)});
 if(!r.ok)throw new Error('HTTP '+r.status);return r.json();}
function parseInnerItems(d){
 const items=[];let continuation=null;
 (function walk(o){
  if(!o||typeof o!=='object')return;
  if(o.musicResponsiveListItemRenderer)items.push(o.musicResponsiveListItemRenderer);
  if(typeof o.continuation==='string'&&o.continuation.length>20&&!continuation)continuation=o.continuation;
  for(const v of Object.values(o))walk(v);
 })(d);
 const results=[];
 for(const it of items){
  const id=it.playlistItemData&&it.playlistItemData.videoId;if(!id)continue;
  const cols=it.flexColumns||[];
  const txt=c=>{const runs=(((c||{}).musicResponsiveListItemFlexColumnRenderer||{}).text||{}).runs||[];
   return runs.map(r=>r.text||'').join('');};
  const title=txt(cols[0]).trim();if(!title)continue;
  const parts=txt(cols[1]).split('•').map(s=>s.trim()).filter(Boolean);
  let duration='',album='';
  if(parts.length&&/^\d+:\d{2}(:\d{2})?$/.test(parts[parts.length-1]))duration=parts.pop();
  const artist=parts.shift()||'';
  if(parts.length)album=parts.join(' • ');
  const thumbs=(((it.thumbnail||{}).musicThumbnailRenderer||{}).thumbnail||{}).thumbnails||[];
  let thumb=thumbs.length?thumbs[thumbs.length-1].url:'';
  thumb=thumb.replace(/=w\d+-h\d+/,'=w544-h544');
  results.push({id,title,artist,album,duration,thumb,source:'ytmusic'});
 }
 return{results,continuation};
}
async function innertubeSearch(q,continuation){
 const body={context:{client:{clientName:'WEB_REMIX',clientVersion:'1.20250310.01.00',hl:'en',gl:'US'}}};
 if(continuation)body.continuation=continuation;
 else{body.query=q;body.params='EgWKAQIIAWoMEAMQBBAJEAoQBRAV';} // Songs filter
 const d=await fetchJson('https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
  {method:'POST',headers:{'content-type':'application/json','user-agent':'Mozilla/5.0',
   origin:'https://music.youtube.com',referer:'https://music.youtube.com/'},
   body:JSON.stringify(body)},20000);
 return parseInnerItems(d);
}
async function casperSearch(q){
 const urls=[`https://ytm.xcasper.tech/api/search?q=${enc(q)}`,
             `https://ytv.xcasper.tech/api/search?q=${enc(q)}`];
 const settled=await Promise.allSettled(urls.map(u=>fetchJson(u,{headers:{'user-agent':'BeraSongs/1.0'}},12000)));
 const out=[];
 for(const s of settled){
  if(s.status!=='fulfilled')continue;const d=s.value;
  const rows=[...(d.topResult?[d.topResult]:[]),...(d.results||[])];
  for(const r of rows){
   const id=r.videoId||r.id;if(!id||!r.title)continue;
   if(r.type&&!['song','video'].includes(r.type))continue;
   const artist=(r.artists||[]).map(a=>a.name).join(', ')||r.artist||r.channel||r.author||
    (r.subtitle||'').split('•')[1]?.trim()||'';
   out.push({id,title:r.title,artist,album:(r.album&&r.album.name)||r.album||'',
    duration:r.duration||'',thumb:r.thumbnail||(r.thumbnails&&r.thumbnails[0]&&r.thumbnails[0].url)||'',source:'casper'});
  }
 }
 return out;
}
function fixThumb(r){let th=typeof r.thumb==='string'?r.thumb:'';
 if(th&&!/^https?:\/\//.test(th))th='';
 if(!th&&r.id)th='https://i.ytimg.com/vi/'+r.id+'/hqdefault.jpg';
 return Object.assign({},r,{thumb:th});}
function dedupeSongs(rows){const seen=new Map();
 for(const raw of rows){if(!raw.id||!raw.title)continue;const r=fixThumb(raw);
  const norm=s=>String(s||'').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
  const key=norm(r.title)+'|'+norm(String(r.artist||'').split(',')[0]);
  const prev=seen.get(key);
  const score=x=>(x.source==='ytmusic'?2:0)+(x.thumb?1:0)+(x.duration?1:0)+(x.album?1:0);
  if(!prev||score(r)>score(prev))seen.set(key,r);}
 return[...seen.values()];}
async function searchSongs(q,continuation){
 if(continuation){
  const page=await innertubeSearch(null,continuation);
  const results=dedupeSongs(page.results);
  return{results,count:results.length,continuation:page.continuation,hasMore:!!page.continuation};
 }
 const casperP=casperSearch(q).then(v=>({status:'fulfilled',value:v}),e=>({status:'rejected',reason:e}));
 const [inner,casper]=await Promise.all([innertubeSearch(q).then(v=>({status:'fulfilled',value:v}),e=>({status:'rejected',reason:e})),
  Promise.race([casperP,new Promise(r=>setTimeout(()=>r({status:'timeout'}),6000))])]);
 let results=[],cont=null;const sources=[];
 if(inner.status==='fulfilled'){results.push(...inner.value.results);cont=inner.value.continuation;sources.push('ytmusic');}
 if(casper.status==='fulfilled'&&casper.value.length){results.push(...casper.value);sources.push('casper');}
 if(results.length<10){ // widen: variant queries on both sources
  const extra=await Promise.allSettled([innertubeSearch(q+' songs'),casperSearch(q+' official audio')]);
  if(extra[0].status==='fulfilled')results.push(...extra[0].value.results);
  if(extra[1].status==='fulfilled')results.push(...extra[1].value.results);
 }
 results=dedupeSongs(results).slice(0,60);
 return{results,count:results.length,continuation:cont,hasMore:!!cont,sources};
}
async function handle(req,res,p,u,port){
 try{
  if(p==='/api/lyric-video/templates'){
    send(res,200,{templates:Object.entries(TEMPLATES).map(([id,t])=>({id,name:t.name,desc:t.desc,video:t.bg==='video',
     bg:Array.isArray(t.bg)?t.bg:(t.bg||'black'),size:t.size,primary:t.primary,secondary:t.secondary,
     align:t.align,marginV:t.marginV,bold:t.bold,spacing:t.spacing,deco:t.deco||'',emoji:!!t.emoji,
     wordsOnly:!!t.wordsOnly,slow:!!t.slow,bars:!!t.bars})),
     filters:Object.entries(FILTERS).map(([id,f])=>({id,name:f.name,desc:f.desc})),
     plans:{free:{price:0,maxSeconds:60,watermark:true,hd:false},...PLANS},
     paymentsConfigured:darajaConfigured(),aiSync:!!process.env.GROQ_API_KEY});return true;}
  if(p==='/api/lyric-video/search'){
    const q=(u.searchParams.get('q')||'').trim();
    const cont=u.searchParams.get('continuation')||'';
    if(!q&&!cont){send(res,400,{error:'Search for a song first'});return true;}
    send(res,200,await searchSongs(q,cont||null));return true;}
  if(p==='/api/lyric-video/lyrics'){
    const title=u.searchParams.get('title')||'',artist=u.searchParams.get('artist')||'';
    const out=await fetchLyrics(title,artist);
    const songId=u.searchParams.get('id');
    if(songId)out.beat=await detectBeats('song:'+songId,`http://127.0.0.1:${port}/api/stream/${enc(songId)}`,90);
    send(res,200,out);return true;}
  if(p==='/api/lyric-video/upload'&&req.method==='POST'){
    const kindRaw=u.searchParams.get('kind');const kind=['audio','photo','image'].includes(kindRaw)?(kindRaw==='image'?'photo':kindRaw):'video';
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
    if(audioPath)out.beat=await detectBeats('up:'+path.basename(audioPath),audioPath,90);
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
     uploadId:b.uploadId||null,imageId:b.imageId||null,beat:b.beat&&+b.beat.bpm?{bpm:Math.min(200,Math.max(50,+b.beat.bpm)),offset:Math.max(0,Math.min(2,+b.beat.offset||0))}:null,photoIds:Array.isArray(b.photoIds)?b.photoIds.slice(0,20):[],audioUploadId:b.audioUploadId||null,lines:b.lines||null,
     paid:!!pass,passToken:pass?b.passToken:null,
     offset:Math.max(-10,Math.min(10,+b.offset||0)),
     textScale:Math.min(1.5,Math.max(0.6,+b.textScale||1)),textColor:TEXT_COLORS[b.textColor]?b.textColor:null,
     font:TEXT_FONTS[b.font]?b.font:'sans',bold:b.bold==null?null:!!b.bold,italic:!!b.italic,
     outline:Math.min(10,Math.max(0,b.outline==null?3:+b.outline||0)),
     glow:Math.min(10,Math.max(0,+b.glow||0)),
     animation:TEXT_ANIMS.includes(b.animation)?b.animation:'none',
     position:TEXT_POS[b.position]?b.position:null,
     bg:b.bg&&typeof b.bg==='object'?{blur:+b.bg.blur,darken:+b.bg.darken,brightness:+b.bg.brightness,zoom:+b.bg.zoom,saturation:+b.bg.saturation,filter:FILTERS[b.bg.filter]?b.bg.filter:'none'}:null};
    jobs[id]=job;enqueue(job,port);
    send(res,200,{jobId:id,paid:job.paid,duration:job.duration});return true;}
  if(p.startsWith('/api/lyric-video/job/')){
    const j=jobs[p.split('/').pop()];if(!j){send(res,404,{error:'job not found'});return true;}
    send(res,200,{status:j.status,file:j.file||null,error:j.error||null,paid:!!j.paid});return true;}
  if(p.startsWith('/api/lyric-video/file/')){
    const f=path.join(DATA,'exports',path.basename(p));
    if(!fs.existsSync(f)){send(res,404,{error:'not found'});return true;}
    const j=jobs[path.basename(p).replace(/\.mp4$/,'')];
    const clean=v=>String(v||'').replace(/[\\/:*?"<>|]/g,'').trim().slice(0,60);
    const name=(j&&clean(j.artist)?clean(j.artist)+' - ':'')+(j?clean(j.title)||'Song':'Song')+' (Bera Songs Lyric Video).mp4';
    res.writeHead(200,{'content-type':'video/mp4','content-disposition':`attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`});
    fs.createReadStream(f).pipe(res);return true;}
 }catch(e){send(res,500,{error:e.message});return true;}
 return false;
}
module.exports={handle,_internals:{searchSongs,innertubeSearch,parseInnerItems,dedupeSongs,TEMPLATES,FILTERS,filterChain,PLANS,parseLRC,parseLyricsFile,fetchLyrics,wordTimes,beatsFromPCM,detectBeats,syncLyrics,issuePass,checkPass,handleCallback,normPhone,buildASS}};
