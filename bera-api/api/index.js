const handler=require("../server.js");
// Never let an async route rejection crash the function
// (FUNCTION_INVOCATION_FAILED); answer a clean 502 instead.
module.exports=(req,res)=>Promise.resolve(handler(req,res)).catch(e=>{
  console.error("unhandled route error",req.url,e&&e.message);
  if(!res.headersSent){res.writeHead(502,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});res.end(JSON.stringify({success:false,error:"upstream or server error - retry"}))}
  else{try{res.end()}catch{}}
});
