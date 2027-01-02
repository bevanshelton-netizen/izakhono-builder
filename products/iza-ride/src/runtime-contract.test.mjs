import test from "node:test";
import assert from "node:assert/strict";
import { inspectRuntimeAdapters, assertRuntimeAdapters, authorizeRuntimeRequest, requireCurrentNavProvider, inspectRuntimeHealth } from "./runtime-contract.mjs";
function adapters(overrides = {}) {
 const value = {
  fortress:{authenticate:async()=>({id:"subject-1",tenantId:"tenant-server",role:"passenger",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},
  nav:{getProviderClearance:async()=>({status:"verified",agreementStatus:"signed",permissions:["iza_ride"],validUntil:"2027-12-31T23:59:59.000Z",lastCheckedAt:"2027-01-02T11:59:00.000Z"})},
  identity:{getPassengerIdentity:async()=>({status:"verified"})},
  database:{ping:async()=>({healthy:true,evidenceRef:"db-check-1"}),query:async()=>({rows:[]}),transaction:async fn=>fn({query:async()=>({rows:[]})})},
  routing:{getRoute:async()=>({})},payments:{createIntent:async()=>({}),verifyWebhook:async()=>({})},
  safety:{createIncident:async()=>({}),notifyOnCall:async()=>({})},notifications:{send:async()=>({})},configuration:{getFarePolicy:async()=>({}),getDispatchPolicy:async()=>({})}
 };
 const merged={...value,...overrides};
 for(const key of Object.keys(overrides)) if(value[key] && overrides[key]) merged[key]={...value[key],...overrides[key]};
 return merged;
}
test("missing native capabilities block runtime",()=>{const r=inspectRuntimeAdapters({});assert.equal(r.ready,false);assert.ok(r.missing.includes("fortress.authenticate"));assert.throws(()=>assertRuntimeAdapters({}),e=>e.code==="IZA_RIDE_RUNTIME_INCOMPLETE");});
test("complete adapters remain configured but unverified",()=>{const r=assertRuntimeAdapters(adapters());assert.equal(r.state,"configured_unverified");assert.equal(r.productionVerified,false);});
test("tenant identity comes from FORTRESS, not request data",async()=>{let event;const a=adapters({fortress:{authenticate:async()=>({id:"s",tenantId:"trusted",authenticated:true,verified:true}),authorize:async({principal})=>({decision:principal.tenantId==="trusted"?"allow":"deny"}),audit:async e=>{event=e;}}});const c=await authorizeRuntimeRequest({request:{headers:{"x-tenant-id":"attacker"},body:{tenantId:"attacker"}},adapters:a,action:"create",resource:"service:iza-ride"});assert.equal(c.tenantId,"trusted");await c.audit({outcome:"accepted"});assert.equal(event.tenantId,"trusted");});
test("FORTRESS missing or unverified principals fail closed",async()=>{await assert.rejects(()=>authorizeRuntimeRequest({request:{},adapters:adapters({fortress:undefined}),action:"read",resource:"service:iza-ride"}),e=>e.code==="FORTRESS_UNAVAILABLE");const a=adapters({fortress:{authenticate:async()=>({id:"s",tenantId:"t",authenticated:true,verified:false})}});await assert.rejects(()=>authorizeRuntimeRequest({request:{},adapters:a,action:"read",resource:"service:iza-ride"}),e=>e.code==="FORTRESS_AUTHENTICATION_REQUIRED");});
test("NAV clearance must be signed, permitted, current and fresh",async()=>{const now=new Date("2027-01-02T12:00:00.000Z");await requireCurrentNavProvider({adapters:adapters(),tenantId:"t",providerId:"p",now});const stale=adapters({nav:{getProviderClearance:async()=>({status:"verified",agreementStatus:"signed",permissions:["iza_ride"],validUntil:"2027-12-31T23:59:59.000Z",lastCheckedAt:"2027-01-02T11:00:00.000Z"})}});await assert.rejects(()=>requireCurrentNavProvider({adapters:stale,tenantId:"t",providerId:"p",now}),e=>e.code==="NAV_PROVIDER_NOT_CLEARED");});
test("database ping cannot mark runtime production-ready",async()=>{const h=await inspectRuntimeHealth(adapters());assert.equal(h.status,"configured_unverified");assert.equal(h.ready,false);assert.equal(h.productionVerified,false);const bad=await inspectRuntimeHealth(adapters({database:{ping:async()=>{throw Error("offline");}}}));assert.equal(bad.status,"degraded");});
test("NAV outage fails closed",async()=>{await assert.rejects(()=>requireCurrentNavProvider({adapters:adapters({nav:undefined}),tenantId:"t",providerId:"p"}),e=>e.code==="NAV_UNAVAILABLE");});
