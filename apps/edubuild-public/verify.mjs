import fs from "node:fs";
const root=new URL("./",import.meta.url);
const html=fs.readFileSync(new URL("index.html",root),"utf8");
const portal=fs.readFileSync(new URL("portal/index.html",root),"utf8");
const worker=fs.readFileSync(new URL("external-worker.js",root),"utf8");
for(const marker of ["SAQA 97542","131 credits","30 Dec 2026","edubuildshelton.org.za/form/","info@edubuildshelton.org.za","Student Portal","href=\"/portal/\""]){
  if(!html.includes(marker)) throw new Error("Missing marker: "+marker);
}
for(const obsolete of ["Level 4 Certificate (140 Credits)","ECD Level 4 Certificate (140 Credits)"]){
  if(html.includes(obsolete)) throw new Error("Obsolete Level 4 wording found");
}
for(const guard of ["tracking: false","learner_writes: false","payment_writes: false","EDUBUILD_360_ORIGIN","target.protocol === \"https:\"","target.hostname.endsWith(\".edubuildshelton.org.za\")"]){
  if(!worker.includes(guard)) throw new Error("Missing boundary: "+guard);
}
for(const marker of ["Secure campus access is being prepared","edubuildshelton.org.za/form/","info@edubuildshelton.org.za"]){
  if(!portal.includes(marker)) throw new Error("Missing portal fallback marker: "+marker);
}

const gateway=(await import("./external-worker.js")).default;
const requestedAssets=[];
const assets={fetch:async request=>{
  const path=new URL(request.url).pathname;
  requestedAssets.push(path);
  return new Response("ASSET:"+path,{status:200,headers:{"Content-Type":"text/html"}});
}};
const fallback=await gateway.fetch(new Request("https://gateway.test/portal/"),{ASSETS:assets});
if(fallback.status!==200) throw new Error("Portal fallback did not return HTTP 200");
if(!requestedAssets.includes("/portal/index.html")) throw new Error("Portal fallback did not serve the holding page");
if(fallback.headers.get("X-Frame-Options")!=="DENY") throw new Error("Portal fallback lost the frame-deny security header");
const redirect=await gateway.fetch(new Request("https://gateway.test/portal/"),{
  ASSETS:assets,
  EDUBUILD_360_ORIGIN:"https://digitalfutures.edubuildshelton.org.za/"
});
if(redirect.status!==302) throw new Error("Approved portal origin did not return HTTP 302");
if(redirect.headers.get("Location")!=="https://digitalfutures.edubuildshelton.org.za/") throw new Error("Portal redirect destination mismatch");
if(redirect.headers.get("Cache-Control")!=="no-store") throw new Error("Portal redirect must not be cached");
for(const invalidOrigin of ["http://digitalfutures.edubuildshelton.org.za/","https://evil.example/","https://digitalfutures.edubuildshelton.org.za/private/"]){
  const rejected=await gateway.fetch(new Request("https://gateway.test/portal/"),{ASSETS:assets,EDUBUILD_360_ORIGIN:invalidOrigin});
  if(rejected.status!==503) throw new Error("Unsafe portal origin was not rejected: "+invalidOrigin);
}

console.log("EDUBUILD_PUBLIC_VERIFY=PASS");
