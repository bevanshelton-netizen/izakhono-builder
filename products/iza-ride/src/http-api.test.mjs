import test from "node:test";
import assert from "node:assert/strict";
import { createRideApi } from "./http-api.mjs";
const future="2027-12-31T23:59:59.000Z";
function makeAdapters(overrides={}) {
 const calls=[];
 const a={
  fortress:{authenticate:async()=>({id:"sub-1",tenantId:"tenant-1",role:"passenger",authenticated:true,verified:true,correlationId:"req-1"}),authorize:async()=>({decision:"allow"}),audit:async e=>calls.push(["audit",e])},
  nav:{getProviderClearance:async()=>({status:"verified",agreementStatus:"signed",permissions:["iza_ride"],validUntil:future,lastCheckedAt:"2027-01-02T11:59:00.000Z"})},
  identity:{getPassengerIdentity:async()=>({status:"verified"})},
  database:{ping:async()=>({healthy:true,evidenceRef:"test"}),query:async()=>({rows:[{id:"acct-1",status:"active",identity_status:"verified"}]}),transaction:async fn=>fn({query:async(sql,params)=>{calls.push(["sql",sql,params]);if(sql.includes("select request_hash"))return {rows:[]};if(sql.includes("insert into ride_trips"))return {rows:[{id:"ride-1",status:"requested",quoted_fare_minor:"5000",currency:"ZAR",requested_at:"2027-01-02T12:00:00Z"}]};return {rows:[]};}})},
  routing:{getRoute:async()=>({distanceKm:5,durationMinutes:10})},
  payments:{createIntent:async()=>({}),verifyWebhook:async()=>({valid:false})},
  safety:{createIncident:async()=>({}),notifyOnCall:async()=>({})},notifications:{send:async()=>({})},
  configuration:{getFarePolicy:async()=>({enabled:true,version:"v1",baseFareMinor:1000,perKmMinor:500,perMinuteMinor:100,minimumFareMinor:2000,surgeMultiplier:1})}
 };
 for(const [k,v] of Object.entries(overrides)) a[k]={...a[k],...v};
 a.calls=calls;return a;
}
const request=(path,body,headers={})=>new Request("https://iza.invalid"+path,{method:"POST",headers:{"content-type":"application/json",...headers},body:JSON.stringify(body)});
test("health reports no production readiness even when adapters exist",async()=>{const h=await createRideApi({adapters:makeAdapters()})(new Request("https://iza.invalid/api/health"));const data=await h.json();assert.equal(data.ready,false);assert.equal(data.production_verified,false);});
test("quote requires authenticated identity and server route/fare policy",async()=>{const h=await createRideApi({adapters:makeAdapters()})(request("/api/v1/rides/quotes",{pickup:{lat:-25.7,lng:27.2},dropoff:{lat:-25.8,lng:27.3}}));assert.equal(h.status,200);assert.equal((await h.json()).amountMinor,4500);});
test("booking requires idempotency and writes tenant-scoped ride atomically",async()=>{const a=makeAdapters();const h=await createRideApi({adapters:a})(request("/api/v1/rides",{pickup:{lat:-25.7,lng:27.2},dropoff:{lat:-25.8,lng:27.3},pickupLabel:"A",dropoffLabel:"B"},{"idempotency-key":"ride-request-0001"}));assert.equal(h.status,201);assert.equal((await h.json()).id,"ride-1");assert.ok(a.calls.some(c=>c[1].includes("set_config('app.tenant_id'")));assert.ok(a.calls.some(c=>c[1].includes("insert into ride_trip_events")));});
test("booking rejects absent idempotency key",async()=>{const h=await createRideApi({adapters:makeAdapters()})(request("/api/v1/rides",{pickup:{lat:1,lng:1},dropoff:{lat:2,lng:2},pickupLabel:"A",dropoffLabel:"B"}));assert.equal(h.status,400);});
test("booking rejects unverified passenger identity",async()=>{const a=makeAdapters({identity:{getPassengerIdentity:async()=>({status:"pending"})}});const h=await createRideApi({adapters:a})(request("/api/v1/rides",{pickup:{lat:1,lng:1},dropoff:{lat:2,lng:2},pickupLabel:"A",dropoffLabel:"B"},{"idempotency-key":"ride-request-0002"}));assert.equal(h.status,403);});
test("unconfigured webhook cannot acknowledge payment",async()=>{const h=await createRideApi({adapters:makeAdapters()})(request("/api/v1/payments/ikhokha/webhook",{}));assert.equal(h.status,401);});
test("unknown routes fail closed",async()=>{const h=await createRideApi({adapters:makeAdapters()})(new Request("https://iza.invalid/nope"));assert.equal(h.status,404);});
