// Termux test: signed MovieBox mobile play-info/v2 (Kenya IP), variant matrix.
// jadx 2026-12-27: APK packed (Bangcle oqg.hd.kl4h, 6 loader classes);
// string pools plain. No visitor-login endpoint in APK; token header is
// X-User JSON. Extra app headers: X-Client-Build/Vpn, X-Family-Mode,
// X-Idle-Data, X-Lab-Info, x-real-ch, X-Country/Language/Model.
// Run: node mb-mobile-test.js [subjectId] [se] [ep]
const crypto=require('crypto'),fs=require('fs'),os=require('os'),path=require('path');
const SECRET='76iRl07s0xSN9jqmEWAt79EBJZulIQIsV64FZr2O',VER='4.0.05.1217.03',CODE=50020142;
const md5=s=>crypto.createHash('md5').update(s).digest('hex');
// Stable device identity across runs (app device_id/gaid persist; fresh
// random device every run may look like a new untrusted install).
const IDFILE=path.join(os.homedir(),'.mb-device.json');
let ids;try{ids=JSON.parse(fs.readFileSync(IDFILE,'utf8'))}catch(e){}
if(!ids||!ids.device){ids={device:crypto.randomBytes(16).toString('hex'),gaid:crypto.randomUUID()};try{fs.writeFileSync(IDFILE,JSON.stringify(ids))}catch(e){}}
const DEVICE=ids.device,GAID=ids.gaid;
function headers(url,method='GET',body='',token='',extra=true){
 const ts=Date.now(),u=new URL(url);
 const q=[...u.searchParams.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
 const canon=[method,'application/json','application/json;charset=UTF-8',body?String(Buffer.byteLength(body)):'',String(ts),body?md5(body):'',u.pathname+(q.length?'?'+q.map(([k,v])=>k+'='+v).join('&'):'')].join('\n');
 const sign=crypto.createHmac('md5',Buffer.from(SECRET,'base64')).update(canon).digest('base64');
 const info={package_name:'com.community.oneroom',version_name:VER,version_code:CODE,os:'android',os_version:'14',install_ch:'ps',device_id:DEVICE,install_store:'ps',gaid:GAID,brand:'Redmi',model:'23078RKD5C',system_language:'en',net:'NETWORK_WIFI',region:'KE',timezone:'Africa/Nairobi',sp_code:'63902','X-Play-Mode':'2'};
 const h={'user-agent':`com.community.oneroom/${CODE} (Linux; U; Android 14; en_US; 23078RKD5C; Build/UQ1A.240105.004; Cronet/135.0.7012.3)`,accept:'application/json','content-type':'application/json;charset=UTF-8','x-m-version':VER,referer:u.origin+'/','x-sign-version':'2.0','x-client-token':`${ts},${md5(String(ts).split('').reverse().join(''))}`,'x-client-info':JSON.stringify(info),'x-client-status':'0','x-play-mode':'2',appid:'4U01pxRu278GqCZKY9',region:'KE',lang:'en',os:'android','x-timestamp':String(ts),'x-tr-signature':`${ts}|2|${sign}`};
 if(extra)Object.assign(h,{'x-client-build':String(CODE),'x-client-vpn':'0','x-family-mode':'0','x-idle-data':'0','x-lab-info':'','x-real-ch':'ps','x-country':'KE','x-language':'en','x-model':'23078RKD5C','x-tr-region':'KE','x-tr-devtype':'phone','x-geo':'KE'});
 if(token){h.authorization='Bearer '+token;h['x-user']=JSON.stringify({token});}
 return h;
}
async function call(label,url,method='GET',body='',token='',extra=true){
 try{
  const r=await fetch(url,{method,body:body||undefined,headers:headers(url,method,body,token,extra),signal:AbortSignal.timeout(15000)});
  const j=await r.json().catch(()=>({}));
  const d=j.data||{};const raw=[...(d.streams||[]),...(d.streamList||[]),...(d.resources||[]),...(d.downloads||[])];
  const real=raw.filter(x=>!/macdn\.aoneroom\.com\/other\//.test(x.url||x.resourceLink||''));
  console.log(label,'HTTP',r.status,'code',j.code,j.message||'','streams',raw.length,'real',real.length);
  for(const x of raw.slice(0,4))console.log(' ',x.resolutions||x.resolution||x.quality||'',x.format||'',String(x.url||x.resourceLink||'').slice(0,90),'signCookie',x.signCookie?'yes':'no');
  return{j,r,real};
 }catch(e){console.log(label,'ERR',e.message);return{j:{},real:[]}}
}
(async()=>{
 const [sid='3819281169544270880',se='1',ep='1']=process.argv.slice(2);
 const host='api6.aoneroom.com',base=`https://${host}/wefeed-mobile-bff`;
 // App warm-up calls a real install makes before playback.
 await call('config',`${base}/app/config/v2`);
 await call('check-update',`${base}/app/check-update`);
 let token='';
 const login=await call('visitor-login',`${base}/user-api/visitor-login`,'POST','{}');
 const xu=login.r&&login.r.headers.get('x-user');
 try{token=login.j.data?.token||login.j.data?.accessToken||(xu?JSON.parse(xu).token:'')||''}catch(e){}
 console.log('token',token?'yes':'no');
 // subject get first (real app opens detail before play); capture detailPath
 const get=await call('subject-get',`${base}/subject-api/get?subjectId=${sid}`,'GET','',token);
 const dp=get.j.data?.detailPath||get.j.data?.subject?.detailPath||'';
 console.log('detailPath',dp||'(none)');
 const variants=[
  ['play api6 detailPath+lang',`${base}/subject-api/play-info/v2?subjectId=${sid}&se=${se}&ep=${ep}&lang=en${dp?'&detailPath='+encodeURIComponent(dp):''}`,token,true],
 ];
 for(const hst of ['api3.aoneroom.com','api5.aoneroom.com','api7.aoneroom.com','api4.aoneroom.com'])
  variants.push([`play ${hst}`,`https://${hst}/wefeed-mobile-bff/subject-api/play-info/v2?subjectId=${sid}&se=${se}&ep=${ep}&host=${hst}`,token,true]);
 variants.push(
  ['resource/v2 detailPath',`${base}/subject-api/resource/v2?subjectId=${sid}&se=${se}&ep=${ep}&lang=en${dp?'&detailPath='+encodeURIComponent(dp):''}`,token,true],
  ['play no-token detailPath',`${base}/subject-api/play-info/v2?subjectId=${sid}&se=${se}&ep=${ep}&lang=en${dp?'&detailPath='+encodeURIComponent(dp):''}`,'',true],
 );
 for(const [label,url,tok,extra] of variants){
  const out=await call(label,url,'GET','',tok,extra);
  if(out.real.length){console.log('WINNER:',label);break;}
 }
})();
