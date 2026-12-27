// Termux test: signed MovieBox mobile play-info/v2 (Kenya IP).
// Run: node mb-mobile-test.js [subjectId] [se] [ep]
const crypto=require('crypto');
const SECRET='76iRl07s0xSN9jqmEWAt79EBJZulIQIsV64FZr2O',VER='4.0.05.1217.03',CODE=50020142;
const md5=s=>crypto.createHash('md5').update(s).digest('hex');
const DEVICE=crypto.randomBytes(16).toString('hex'),GAID=crypto.randomUUID();
function headers(url,method='GET',body='',token=''){
 const ts=Date.now(),u=new URL(url);
 const q=[...u.searchParams.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
 const canon=[method,'application/json','application/json;charset=UTF-8',body?String(Buffer.byteLength(body)):'',String(ts),body?md5(body):'',u.pathname+(q.length?'?'+q.map(([k,v])=>k+'='+v).join('&'):'')].join('\n');
 const sign=crypto.createHmac('md5',Buffer.from(SECRET,'base64')).update(canon).digest('base64');
 const info={package_name:'com.community.oneroom',version_name:VER,version_code:CODE,os:'android',os_version:'14',install_ch:'ps',device_id:DEVICE,install_store:'ps',gaid:GAID,brand:'Redmi',model:'23078RKD5C',system_language:'en',net:'NETWORK_WIFI',region:'KE',timezone:'Africa/Nairobi',sp_code:'63902','X-Play-Mode':'2'};
 return{'user-agent':`com.community.oneroom/${CODE} (Linux; U; Android 14; en_US; 23078RKD5C; Build/UQ1A.240105.004; Cronet/135.0.7012.3)`,accept:'application/json','content-type':'application/json;charset=UTF-8','x-m-version':VER,referer:u.origin+'/','x-sign-version':'2.0','x-client-token':`${ts},${md5(String(ts).split('').reverse().join(''))}`,'x-client-info':JSON.stringify(info),'x-client-status':'0','x-play-mode':'2',appid:'4U01pxRu278GqCZKY9',region:'KE',lang:'en',os:'android','x-timestamp':String(ts),'x-tr-signature':`${ts}|2|${sign}`,...(token?{authorization:'Bearer '+token}:{})};
}
(async()=>{
 const [sid='3819281169544270880',se='1',ep='1']=process.argv.slice(2);
 let token='';
 for(const host of ['api6.aoneroom.com']){
  const url=`https://${host}/wefeed-mobile-bff/user-api/visitor-login`;
  try{const body='{}';const r=await fetch(url,{method:'POST',body,headers:headers(url,'POST',body),signal:AbortSignal.timeout(15000)});
   const j=await r.json().catch(()=>({}));const xu=r.headers.get('x-user');
   token=j.data?.token||j.data?.accessToken||(xu?JSON.parse(xu).token:'')||'';
   console.log('visitor-login',host,'HTTP',r.status,'code',j.code,j.message||'','token',token?'yes':'no','userId',j.data?.userId||j.data?.id||'');
  }catch(e){console.log('visitor-login ERR',e.message)}
 }
 for(const host of ['api6.aoneroom.com','api5.aoneroom.com','api3.aoneroom.com']){
  const url=`https://${host}/wefeed-mobile-bff/subject-api/play-info/v2?subjectId=${sid}&se=${se}&ep=${ep}&host=${host}`;
  try{
   const r=await fetch(url,{headers:headers(url,'GET','',token),signal:AbortSignal.timeout(15000)});
   const j=await r.json().catch(()=>({}));
   const d=j.data||{};const raw=[...(d.streams||[]),...(d.streamList||[]),...(d.resources||[]),...(d.downloads||[])];
   console.log(host,'HTTP',r.status,'code',j.code,j.message||'','streams',raw.length);
   for(const x of raw.slice(0,6))console.log(' ',x.resolutions||x.resolution||x.quality||'',x.format||'',String(x.url||x.resourceLink||'').slice(0,90),'signCookie',x.signCookie?'yes':'no');
  }catch(e){console.log(host,'ERR',e.message)}
 }
})();
