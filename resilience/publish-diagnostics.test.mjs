import assert from "node:assert/strict";
import {publishIroDiagnostics} from "./publish-diagnostics.mjs";

const now=new Date("2026-12-13T10:00:00.000Z");
const report={schema:"izakhono.iro.diagnostics",version:1,status:"ready",checkedAt:"2026-12-13T09:59:00.000Z",summary:{total:1,passed:1,failed:0},checks:[{name:"storage:owned",status:"pass"}]};
let captured;
const result=await publishIroDiagnostics({
 report,endpoint:"https://registry.example.test",token:"a-long-test-bearer-token",
 clock:()=>now,fetchImpl:async(url,init)=>{captured={url:String(url),init};return new Response(JSON.stringify({ok:true,accepted:true}),{status:200});}
});
assert.equal(result.accepted,true);
assert.equal(captured.url,"https://registry.example.test/control-plane/recovery-status");
assert.equal(captured.init.redirect,"error");
assert.equal(captured.init.headers.authorization,"Bearer a-long-test-bearer-token");
await assert.rejects(()=>publishIroDiagnostics({report:{...report,checkedAt:"2026-12-13T08:00:00.000Z"},endpoint:"https://registry.example.test",token:"a-long-test-bearer-token",clock:()=>now}),/stale/);
await assert.rejects(()=>publishIroDiagnostics({report,endpoint:"http://registry.example.test",token:"a-long-test-bearer-token",clock:()=>now}),/HTTPS/);
await assert.rejects(()=>publishIroDiagnostics({report,endpoint:"https://registry.example.test",token:"short",clock:()=>now}),/REGISTRY_TOKEN/);
await assert.rejects(()=>publishIroDiagnostics({report,endpoint:"https://registry.example.test",token:"a-long-test-bearer-token",clock:()=>now,fetchImpl:async()=>new Response("{}",{status:401})}),/rejected/);
console.log("IRO diagnostics publisher tests: PASS");
