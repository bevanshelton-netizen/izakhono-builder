import test from "node:test";
import assert from "node:assert/strict";
import { inspectRuntimeAdapters, assertRuntimeAdapters, authorizeRuntimeRequest, requireCurrentNavProvider, inspectRuntimeHealth } from "./runtime-contract.mjs";
function adapters(overrides = {}) {
 const value = {
  fortress:{authenticate:async()=>({id:"subject-1",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"passenger",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},
  nav:{getProviderClearance:async({tenantId,providerId})=>({tenantId,providerId,providerType:"driver",status:"verified",identityStatus:"verified",complianceStatus:"active",suspended:false,agreementStatus:"signed",agreementRef:"nav-agreement:test",evidenceRef:"nav-evidence:test",permissions:["iza_ride"],validUntil:"2027-12-31T23:59:59.000Z",lastCheckedAt:"2027-01-02T11:59:00.000Z"})},
  identity:{getPassengerIdentity:async()=>({status:"verified"})},
  database:{ping:async()=>({healthy:true,evidenceRef:"db-check-1"}),transaction:async fn=>fn({})},
  routing:{getRoute:async()=>({}),resolvePlace:async()=>({lat:-25.7,lng:27.2})},payments:{createIntent:async()=>({}),verifyWebhook:async()=>({})},
  safety:{createIncident:async()=>({}),notifyOnCall:async()=>({})},notifications:{send:async()=>({})},configuration:{getFarePolicy:async()=>({}),getDispatchPolicy:async()=>({}),getPaymentPolicy:async()=>({})}
 };
 const merged={...value,...overrides};
 for(const key of Object.keys(overrides)) if(value[key] && overrides[key]) merged[key]={...value[key],...overrides[key]};
 return merged;
}
test("missing native capabilities block runtime",()=>{const r=inspectRuntimeAdapters({});assert.equal(r.ready,false);assert.ok(r.missing.includes("fortress.authenticate"));assert.throws(()=>assertRuntimeAdapters({}),e=>e.code==="IZA_RIDE_RUNTIME_INCOMPLETE");});
test("complete adapters remain configured but unverified",()=>{const r=assertRuntimeAdapters(adapters());assert.equal(r.state,"configured_unverified");assert.equal(r.productionVerified,false);});
test("tenant identity comes from FORTRESS, not request data",async()=>{let event;const a=adapters({fortress:{authenticate:async()=>({id:"s",tenantId:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",role:"passenger",authenticated:true,verified:true}),authorize:async({principal})=>({decision:principal.tenantId==="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"?"allow":"deny"}),audit:async e=>{event=e;}}});const c=await authorizeRuntimeRequest({request:{headers:{"x-tenant-id":"attacker"},body:{tenantId:"attacker"}},adapters:a,action:"create",resource:"service:iza-ride"});assert.equal(c.tenantId,"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");await c.audit({outcome:"accepted"});assert.equal(event.tenantId,"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");});
test("caller audit event cannot override FORTRESS identity, tenant or action",async()=>{let event;const a=adapters({fortress:{audit:async e=>{event=e;}}});const c=await authorizeRuntimeRequest({request:{},adapters:a,action:"trip.create",resource:"trip:123"});await c.audit({tenantId:"attacker-tenant",actorSubject:"attacker",action:"admin.delete",resource:"other",correlationId:"forged",outcome:"accepted"});assert.equal(event.tenantId,"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");assert.equal(event.actorSubject,"subject-1");assert.equal(event.action,"trip.create");assert.equal(event.resource,"trip:123");assert.notEqual(event.correlationId,"forged");});
test("FORTRESS missing or unverified principals fail closed",async()=>{await assert.rejects(()=>authorizeRuntimeRequest({request:{},adapters:adapters({fortress:undefined}),action:"read",resource:"service:iza-ride"}),e=>e.code==="FORTRESS_UNAVAILABLE");const a=adapters({fortress:{authenticate:async()=>({id:"s",tenantId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",authenticated:true,verified:false})}});await assert.rejects(()=>authorizeRuntimeRequest({request:{},adapters:a,action:"read",resource:"service:iza-ride"}),e=>e.code==="FORTRESS_AUTHENTICATION_REQUIRED");});
test("NAV clearance must be signed, permitted, current and fresh",async()=>{const now=new Date("2027-01-02T12:00:00.000Z");await requireCurrentNavProvider({adapters:adapters(),tenantId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId:"p",now});const stale=adapters({nav:{getProviderClearance:async()=>({tenantId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId:"p",providerType:"driver",status:"verified",identityStatus:"verified",complianceStatus:"active",suspended:false,agreementStatus:"signed",agreementRef:"nav-agreement:test",evidenceRef:"nav-evidence:test",permissions:["iza_ride"],validUntil:"2027-12-31T23:59:59.000Z",lastCheckedAt:"2027-01-02T11:00:00.000Z"})}});await assert.rejects(()=>requireCurrentNavProvider({adapters:stale,tenantId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId:"p",now}),e=>e.code==="NAV_PROVIDER_NOT_CLEARED");const invalid=adapters({nav:{getProviderClearance:async()=>({tenantId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId:"p",providerType:"driver",status:"verified",identityStatus:"verified",complianceStatus:"active",suspended:false,agreementStatus:"signed",agreementRef:"nav-agreement:test",evidenceRef:"nav-evidence:test",permissions:["iza_ride"],validUntil:"invalid",lastCheckedAt:"2027-01-02T11:59:00.000Z"})}});await assert.rejects(()=>requireCurrentNavProvider({adapters:invalid,tenantId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId:"p",now}),e=>e.code==="NAV_PROVIDER_NOT_CLEARED");});
test("database ping cannot mark runtime production-ready",async()=>{const h=await inspectRuntimeHealth(adapters());assert.equal(h.status,"configured_unverified");assert.equal(h.ready,false);assert.equal(h.productionVerified,false);const bad=await inspectRuntimeHealth(adapters({database:{ping:async()=>{throw Error("offline");}}}));assert.equal(bad.status,"degraded");});
test("NAV outage fails closed",async()=>{await assert.rejects(()=>requireCurrentNavProvider({adapters:adapters({nav:undefined}),tenantId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId:"p"}),e=>e.code==="NAV_UNAVAILABLE");});

test("FORTRESS tenant identity must be a UUID and include a trusted role",async()=>{
 const invalidTenant=adapters({fortress:{authenticate:async()=>({id:"s",tenantId:"not-a-uuid",role:"passenger",authenticated:true,verified:true})}});
 await assert.rejects(()=>authorizeRuntimeRequest({request:{},adapters:invalidTenant,action:"read",resource:"service:iza-ride"}),e=>e.code==="FORTRESS_AUTHENTICATION_REQUIRED");
 const missingRole=adapters({fortress:{authenticate:async()=>({id:"s",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",authenticated:true,verified:true})}});
 await assert.rejects(()=>authorizeRuntimeRequest({request:{},adapters:missingRole,action:"read",resource:"service:iza-ride"}),e=>e.code==="FORTRESS_AUTHENTICATION_REQUIRED");
});

test("NAV rejects provider identity mismatch, suspension, unverified evidence and missing service permission",async()=>{
 const now=new Date("2027-01-02T12:00:00.000Z");
 const valid={tenantId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId:"p",providerType:"driver",status:"verified",identityStatus:"verified",complianceStatus:"active",suspended:false,agreementStatus:"signed",agreementRef:"nav-agreement:test",evidenceRef:"nav-evidence:test",permissions:["iza_ride"],validUntil:"2027-12-31T23:59:59.000Z",lastCheckedAt:"2027-01-02T11:59:00.000Z"};
 for(const patch of [
  {providerId:"other"},{tenantId:undefined},{tenantId:"dddddddd-dddd-4ddd-8ddd-dddddddddddd"},{suspended:true},{identityStatus:"pending"},{complianceStatus:"suspended"},
  {agreementStatus:"unsigned"},{agreementRef:""},{evidenceRef:""},{permissions:[]},{providerType:"unknown"},
  {validUntil:"2026-12-31T23:59:59.000Z"},{lastCheckedAt:"2027-01-02T11:00:00.000Z"}
 ]){
  const a=adapters({nav:{getProviderClearance:async()=>({...valid,...patch})}});
  await assert.rejects(()=>requireCurrentNavProvider({adapters:a,tenantId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId:"p",now}),e=>e.code==="NAV_PROVIDER_NOT_CLEARED");
 }
});

test("NAV transport failures are normalized to unavailable and deny provider access",async()=>{
 const unavailable=adapters({nav:{getProviderClearance:async()=>{throw Error("NAV network unavailable");}}});
 await assert.rejects(()=>requireCurrentNavProvider({adapters:unavailable,tenantId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId:"p"}),e=>e.code==="NAV_UNAVAILABLE");
 const invalidScope=adapters();
 await assert.rejects(()=>requireCurrentNavProvider({adapters:invalidScope,tenantId:"not-a-tenant",providerId:"p"}),e=>e.code==="NAV_PROVIDER_NOT_CLEARED");
});

test("NAV rejects impossible calendar dates in clearance timestamps",async()=>{
 const tenantId="cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId="p",now=new Date("2027-01-02T12:00:00.000Z");
 for(const patch of [{validUntil:"2027-02-31T23:59:59.000Z"},{lastCheckedAt:"2027-02-31T11:59:00.000Z"}]){
  const a=adapters({nav:{getProviderClearance:async()=>({tenantId,providerId,providerType:"driver",status:"verified",identityStatus:"verified",complianceStatus:"active",suspended:false,agreementStatus:"signed",agreementRef:"nav-agreement:test",evidenceRef:"nav-evidence:test",permissions:["iza_ride"],validUntil:"2027-12-31T23:59:59.000Z",lastCheckedAt:"2027-01-02T11:59:00.000Z",...patch})}});
  await assert.rejects(()=>requireCurrentNavProvider({adapters:a,tenantId,providerId,now}),e=>e.code==="NAV_PROVIDER_NOT_CLEARED");
 }
});

test("NAV accepts valid date-only expiry but rejects impossible date-only expiry",async()=>{
 const tenantId="cccccccc-cccc-4ccc-8ccc-cccccccccccc",providerId="p",now=new Date("2027-01-02T12:00:00.000Z");
 const base={tenantId,providerId,providerType:"driver",status:"verified",identityStatus:"verified",complianceStatus:"active",suspended:false,agreementStatus:"signed",agreementRef:"nav-agreement:test",evidenceRef:"nav-evidence:test",permissions:["iza_ride"],validUntil:"2027-12-31",lastCheckedAt:"2027-01-02T11:59:00.000Z"};
 const valid=adapters({nav:{getProviderClearance:async()=>base}});
 await requireCurrentNavProvider({adapters:valid,tenantId,providerId,now});
 const invalid=adapters({nav:{getProviderClearance:async()=>({...base,validUntil:"2027-02-31"})}});
 await assert.rejects(()=>requireCurrentNavProvider({adapters:invalid,tenantId,providerId,now}),e=>e.code==="NAV_PROVIDER_NOT_CLEARED");
});
