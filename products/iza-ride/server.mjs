import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRideApi } from "./src/http-api.mjs";

const here=dirname(fileURLToPath(import.meta.url));
const publicFiles=Object.freeze({
 "/": ["app/index.html","text/html; charset=utf-8"],
 "/index.html": ["app/index.html","text/html; charset=utf-8"],
 "/app.js": ["app/app.js","text/javascript; charset=utf-8"],
 "/styles.css": ["app/styles.css","text/css; charset=utf-8"],
 "/manifest.webmanifest": ["app/manifest.webmanifest","application/manifest+json; charset=utf-8"],
 "/sw.js": ["app/sw.js","text/javascript; charset=utf-8"],
});
const securityHeaders={
 "cache-control":"no-store",
 "x-content-type-options":"nosniff",
 "referrer-policy":"strict-origin-when-cross-origin",
 "x-frame-options":"DENY",
 "permissions-policy":"camera=(), microphone=(), geolocation=(self), payment=()",
 "content-security-policy":"default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'",
};
async function requestBody(req,maxBytes=65536){
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>maxBytes){const e=new Error("PAYLOAD_TOO_LARGE");e.statusCode=413;throw e;}chunks.push(chunk);}
 return Buffer.concat(chunks);
}
function send(res,status,headers,body){
 res.writeHead(status,{...securityHeaders,...headers});
 res.end(body);
}
export function createIzaRideServer({adapters}){
 if(!adapters)throw new Error("IZAKHONO_RUNTIME_ADAPTERS_REQUIRED");
 const api=createRideApi({adapters});
 return http.createServer(async(req,res)=>{
  try{
   const url=new URL(req.url||"/","http://iza-ride.internal");
   if(req.method==="GET"&&publicFiles[url.pathname]){
    const [relative,type]=publicFiles[url.pathname];
    const data=await readFile(join(here,relative));
    return send(res,200,{"content-type":type},data);
   }
   if(!url.pathname.startsWith("/api/"))return send(res,404,{"content-type":"application/json; charset=utf-8"},JSON.stringify({ok:false,error:"NOT_FOUND"}));
   const method=req.method||"GET";
   const body=["POST","PUT","PATCH","DELETE"].includes(method)?await requestBody(req):undefined;
   const request=new Request(url,{method,headers:req.headers,body:body?.length?body:undefined,duplex:body?.length?"half":undefined});
   const response=await api(request);
   const responseBody=Buffer.from(await response.arrayBuffer());
   return send(res,response.status,Object.fromEntries(response.headers.entries()),responseBody);
  }catch(error){
   const status=error?.statusCode||500;
   return send(res,status,{"content-type":"application/json; charset=utf-8"},JSON.stringify({ok:false,error:status===413?"PAYLOAD_TOO_LARGE":"SERVICE_UNAVAILABLE"}));
  }
 });
}
export function startIzaRideServer({adapters,host="127.0.0.1",port=Number(process.env.PORT||8099)}){
 const server=createIzaRideServer({adapters});
 return new Promise((resolve,reject)=>{
  server.once("error",reject);
  server.listen(port,host,()=>resolve(server));
 });
}
