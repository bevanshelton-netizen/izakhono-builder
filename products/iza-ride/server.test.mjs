import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createIzaRideServer } from "./server.mjs";

function adapters(){
 return {
  fortress:{authenticate:async()=>null,authorize:async()=>({decision:"deny"}),audit:async()=>{}},
  nav:{getProviderClearance:async()=>null},identity:{getPassengerIdentity:async()=>null},
  database:{ping:async()=>({healthy:false}),transaction:async fn=>fn({query:async()=>({rows:[]})})},
  routing:{getRoute:async()=>null,resolvePlace:async()=>null},
  payments:{createIntent:async()=>null,verifyWebhook:async()=>({verified:false})},
  safety:{createIncident:async()=>null,notifyOnCall:async()=>null},
  notifications:{send:async()=>null},
  configuration:{getFarePolicy:async()=>null,getDispatchPolicy:async()=>null}
 };
}
test("owned Node HTTP adapter serves only the explicit PWA asset allowlist",async()=>{
 const server=createIzaRideServer({adapters:adapters()});server.listen(0,"127.0.0.1");await once(server,"listening");
 try{
  const base="http://127.0.0.1:"+server.address().port;
  const home=await fetch(base+"/");assert.equal(home.status,200);assert.match(await home.text(),/IZA RIDE/);assert.match(home.headers.get("permissions-policy"),/geolocation=\(self\)/);assert.match(home.headers.get("content-security-policy"),/default-src 'self'/);
  const hidden=await fetch(base+"/src/http-api.mjs");assert.equal(hidden.status,404);
  const health=await fetch(base+"/api/health");assert.equal(health.status,200);const data=await health.json();assert.equal(data.production_verified,false);
 }finally{server.close();}
});
test("owned Node HTTP adapter rejects oversized request bodies",async()=>{
 const server=createIzaRideServer({adapters:adapters()});server.listen(0,"127.0.0.1");await once(server,"listening");
 try{
  const response=await fetch("http://127.0.0.1:"+server.address().port+"/api/v1/rides/quotes",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({payload:"x".repeat(70000)})});
  assert.equal(response.status,413);assert.equal((await response.json()).error,"PAYLOAD_TOO_LARGE");
 }finally{server.close();}
});
