import test from "node:test";
import assert from "node:assert/strict";
import { createRideApi } from "./http-api.mjs";
const future="2027-12-31T23:59:59.000Z";
function makeAdapters(overrides={}) {
 const calls=[];
 const a={
  fortress:{authenticate:async()=>({id:"sub-1",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"passenger",authenticated:true,verified:true,correlationId:"req-1"}),authorize:async()=>({decision:"allow"}),audit:async e=>calls.push(["audit",e])},
  nav:{getProviderClearance:async({tenantId,providerId})=>({tenantId,providerId,providerType:providerId.includes("FLEET")?"fleet":"driver",status:"verified",identityStatus:"verified",complianceStatus:"active",suspended:false,agreementStatus:"signed",agreementRef:"nav-agreement:test",evidenceRef:"nav-evidence:test",permissions:["iza_ride"],validUntil:future,lastCheckedAt:"2027-01-02T11:59:00.000Z"})},
  identity:{getPassengerIdentity:async()=>({status:"verified"})},
  database:{ping:async()=>({healthy:true,evidenceRef:"test"}),query:async()=>({rows:[{id:"acct-1",status:"active",identity_status:"verified"}]}),transaction:async fn=>fn({query:async(sql,params)=>{calls.push(["sql",sql,params]);if(sql.includes("select request_hash"))return {rows:[]};if(sql.includes("select id,status,identity_status from ride_accounts"))return {rows:[{id:"acct-1",status:"active",identity_status:"verified"}]};if(sql.includes("insert into ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};if(sql.includes("select idempotency_key from ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};if(sql.includes("insert into ride_quote_tokens"))return {rows:[{id:"00000000-0000-4000-8000-000000000001",expires_at:future}]};if(sql.includes("from ride_quote_tokens"))return {rows:[{id:"00000000-0000-4000-8000-000000000001",pickup_label:"A",pickup_lat:"-25.7",pickup_lng:"27.2",dropoff_label:"B",dropoff_lat:"-25.8",dropoff_lng:"27.3",amount_minor:"4500",pricing_version:"v1",ride_type:"standard",seats_required:1,expires_at:future}]};if(sql.includes("update ride_quote_tokens"))return {rows:[{id:"00000000-0000-4000-8000-000000000001"}]};if(sql.includes("insert into ride_trips"))return {rows:[{id:"ride-1",status:"requested",quoted_fare_minor:"5000",currency:"ZAR",requested_at:"2027-01-02T12:00:00Z"}]};return {rows:[]};}})},
  routing:{getRoute:async()=>({distanceKm:5,durationMinutes:10}),resolvePlace:async({query})=>query==="A"?{lat:-25.7,lng:27.2}:{lat:-25.8,lng:27.3}},
  payments:{createIntent:async()=>({status:"pending",providerPaymentId:"pay-1",checkoutUrl:"https://pay.ikhokha.com/checkout/1"}),verifyWebhook:async()=>({valid:false})},
  safety:{createIncident:async()=>({}),notifyOnCall:async()=>({})},notifications:{send:async()=>({})},
  configuration:{getFarePolicy:async()=>({enabled:true,version:"v1",baseFareMinor:1000,perKmMinor:500,perMinuteMinor:100,minimumFareMinor:2000,surgeMultiplier:1}),getDispatchPolicy:async()=>({maxDistanceKm:15,offerTtlSeconds:30,maxCandidates:5}),getPaymentPolicy:async()=>({enabled:true,checkoutHosts:["pay.ikhokha.com"]})}
 };
 for(const [k,v] of Object.entries(overrides)) a[k]={...a[k],...v};
 a.calls=calls;return a;
}
const request=(path,body,headers={})=>new Request("https://iza.invalid"+path,{method:"POST",headers:{"content-type":"application/json",...headers},body:JSON.stringify(body)});
test("health reports no production readiness even when adapters exist",async()=>{const h=await createRideApi({adapters:makeAdapters()})(new Request("https://iza.invalid/api/health"));const data=await h.json();assert.equal(data.ready,false);assert.equal(data.production_verified,false);});
test("quote requires authenticated identity and server route/fare policy",async()=>{const h=await createRideApi({adapters:makeAdapters()})(request("/api/v1/rides/quotes",{pickup:{lat:-25.7,lng:27.2},dropoff:{lat:-25.8,lng:27.3}}));assert.equal(h.status,200);const data=await h.json();assert.equal(data.amountMinor,4500);assert.equal(data.quoteId,"00000000-0000-4000-8000-000000000001");});
test("booking requires idempotency and writes tenant-scoped ride atomically",async()=>{const a=makeAdapters();const h=await createRideApi({adapters:a})(request("/api/v1/rides",{pickup:{lat:-25.7,lng:27.2},dropoff:{lat:-25.8,lng:27.3},pickupLabel:"A",dropoffLabel:"B",acceptedQuoteId:"00000000-0000-4000-8000-000000000001",acceptedAmountMinor:4500,acceptedPricingVersion:"v1",acceptedQuoteExpiresAt:future},{"idempotency-key":"ride-request-0001"}));assert.equal(h.status,201);assert.equal((await h.json()).id,"ride-1");assert.ok(a.calls.some(c=>c[1].includes("set_config('app.tenant_id'")));assert.ok(a.calls.some(c=>c[1].includes("set_config('app.actor_subject'")));assert.ok(a.calls.some(c=>c[1].includes("insert into ride_trip_events")));});
test("booking rejects absent idempotency key",async()=>{const h=await createRideApi({adapters:makeAdapters()})(request("/api/v1/rides",{pickup:{lat:1,lng:1},dropoff:{lat:2,lng:2},pickupLabel:"A",dropoffLabel:"B"}));assert.equal(h.status,400);});
test("booking rejects unverified passenger identity",async()=>{const a=makeAdapters({identity:{getPassengerIdentity:async()=>({status:"pending"})}});const h=await createRideApi({adapters:a})(request("/api/v1/rides",{pickup:{lat:1,lng:1},dropoff:{lat:2,lng:2},pickupLabel:"A",dropoffLabel:"B"},{"idempotency-key":"ride-request-0002"}));assert.equal(h.status,403);});
test("unconfigured webhook cannot acknowledge payment",async()=>{const h=await createRideApi({adapters:makeAdapters()})(request("/api/v1/payments/ikhokha/webhook",{}));assert.equal(h.status,401);});
test("unknown routes fail closed",async()=>{const h=await createRideApi({adapters:makeAdapters()})(new Request("https://iza.invalid/nope"));assert.equal(h.status,404);});

test("driver access derives NAV identity from the stored profile, not request input",async()=>{
 const future="2027-12-31";
 const a=makeAdapters({database:{transaction:async fn=>fn({query:async(sql)=>{if(sql.includes("from ride_driver_profiles d"))return {rows:[{id:"driver-1",account_id:"acct-1",nav_provider_id:"nav-uuid",nav_external_id:"NAV-DRIVER-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:future,last_checked_at:"2027-01-02T11:59:00.000Z",account_status:"active",identity_status:"verified",vehicle_id:"veh-1",vehicle_status:"active",vehicle_verification:"verified",licence_valid_until:future,professional_permit_until:future,roadworthy_until:future,insurance_until:future,operating_permit_until:future,availability:"available"}]};return {rows:[]};}})}});
 const h=await createRideApi({adapters:a,clock:()=>new Date("2027-01-02T12:00:00.000Z")})(request("/api/v1/driver/access",{navProviderId:"ATTACKER"}));
 assert.equal(h.status,200);assert.equal((await h.json()).eligible,true);
});
test("expired NAV provider blocks driver access",async()=>{
 const a=makeAdapters({nav:{getProviderClearance:async({tenantId,providerId})=>({tenantId,providerId,providerType:"driver",status:"expired",identityStatus:"verified",complianceStatus:"active",suspended:false,agreementStatus:"signed",agreementRef:"nav-agreement:test",evidenceRef:"nav-evidence:test",permissions:["iza_ride"],validUntil:"2027-12-31",lastCheckedAt:"2027-01-02T11:59:00.000Z"})},database:{transaction:async fn=>fn({query:async sql=>sql.includes("from ride_driver_profiles d")?{rows:[{id:"d",nav_external_id:"NAV-X",verification_status:"expired",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:"2027-12-31",last_checked_at:"2027-01-02T11:59:00.000Z"}]}:{rows:[]}})}});
 const h=await createRideApi({adapters:a,clock:()=>new Date("2027-01-02T12:00:00.000Z")})(request("/api/v1/driver/access",{}));
 assert.equal(h.status,403);
});
test("emergency SOS creates an action and explicitly does not claim staffed response",async()=>{
 const a=makeAdapters({database:{transaction:async fn=>fn({query:async(sql,params)=>{
  if(sql.includes("select request_hash"))return {rows:[]};if(sql.includes("insert into ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};if(sql.includes("select idempotency_key from ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
  if(sql.includes("select t.id,t.passenger_account_id"))return {rows:[{id:"ride-1",passenger_account_id:"acct-1",driver_account_id:null}]};
  if(sql.includes("select id,status,identity_status from ride_accounts"))return {rows:[{id:"acct-1",status:"active",identity_status:"verified"}]};
  if(sql.includes("insert into ride_emergency_actions"))return {rows:[{id:"sos-1",status:"open"}]};
  if(sql.includes("insert into ride_safety_incidents"))return {rows:[{id:"incident-1"}]};
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a})(request("/api/v1/rides/00000000-0000-4000-8000-000000000001/emergency",{actionType:"sos",location:{lat:-25.7,lng:27.2}},{"idempotency-key":"sos-request-000001"}));
 assert.equal(h.status,202);const data=await h.json();assert.equal(data.responseStaffed,false);assert.equal(data.actionId,"sos-1");assert.equal(data.incidentId,"incident-1");assert.equal(data.escalationStatus,"submitted_unverified");
});
test("dispatch offer response requires a valid NAV-cleared driver and assigned offer",async()=>{
 const a=makeAdapters({fortress:{authenticate:async()=>({id:"driver-sub",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"driver",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},database:{transaction:async fn=>fn({query:async(sql,params)=>{
  if(sql.includes("insert into ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};if(sql.includes("select idempotency_key from ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};if(sql.includes("from ride_driver_profiles d"))return {rows:[{id:"driver-1",account_id:"driver-acct",nav_provider_id:"nav-uuid",nav_external_id:"NAV-DRIVER-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:"2027-12-31",last_checked_at:"2027-01-02T11:59:00.000Z",account_status:"active",identity_status:"verified",vehicle_id:"veh-1",vehicle_status:"active",vehicle_verification:"verified",availability:"available",licence_valid_until:"2027-12-31",professional_permit_until:"2027-12-31",roadworthy_until:"2027-12-31",insurance_until:"2027-12-31",operating_permit_until:"2027-12-31"}]};
  if(sql.includes("from ride_dispatch_offers o"))return {rows:[{id:"offer-1",trip_id:"trip-1",driver_profile_id:"driver-1",status:"offered",expires_at:"2027-01-02T12:05:00.000Z",trip_status:"dispatching"}]};
  if(sql.includes("update ride_dispatch_offers set status=$3"))return {rows:[{id:"offer-1",status:"declined"}]};
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a,clock:()=>new Date("2027-01-02T12:00:00.000Z")})(request("/api/v1/dispatch/offers/00000000-0000-4000-8000-000000000001/respond",{response:"decline"},{"idempotency-key":"dispatch-offer-0001"}));
 const data=await h.json();assert.equal(h.status,200,JSON.stringify(data));assert.equal(data.offer.status,"declined");
});

test("operations dispatch creates expiring offers only for current NAV-cleared compliant drivers",async()=>{
 const sent=[];
 const a=makeAdapters({
  fortress:{authenticate:async()=>({id:"dispatcher",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"dispatcher",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},
  notifications:{send:async payload=>sent.push(payload)},
  configuration:{getDispatchPolicy:async()=>({maxDistanceKm:15,offerTtlSeconds:30,maxCandidates:5})},
  database:{transaction:async fn=>fn({query:async(sql)=>{
   if(sql.includes("select id,status,pickup_lat,pickup_lng,seats_required from ride_trips"))return {rows:[{id:"00000000-0000-4000-8000-000000000001",status:"requested",pickup_lat:-25.7,pickup_lng:27.2}]};
   if(sql.includes("from ride_driver_profiles d"))return {rows:[{id:"driver-1",vehicle_id:"veh-1",availability:"available",account_status:"active",identity_status:"verified",licence_valid_until:"2027-12-31",professional_permit_until:"2027-12-31",nav_external_id:"NAV-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:"2027-12-31",last_checked_at:"2027-01-02T11:59:00.000Z",vehicle_status:"active",vehicle_verification:"verified",seats:4,roadworthy_until:"2027-12-31",insurance_until:"2027-12-31",operating_permit_until:"2027-12-31",latitude:-25.701,longitude:27.201}]};
   if(sql.includes("insert into ride_dispatch_offers"))return {rows:[{id:"offer-1",driver_profile_id:"driver-1",expires_at:"2027-01-02T12:00:30.000Z"}]};
   return {rows:[]};
  }})}
 });
 const h=await createRideApi({adapters:a,clock:()=>new Date("2027-01-02T12:00:00.000Z")})(request("/api/v1/ops/dispatch/00000000-0000-4000-8000-000000000001/offers",{}));
 const data=await h.json();assert.equal(h.status,200,JSON.stringify(data));assert.equal(data.offersCreated,1);assert.equal(sent.length,1);
});

test("address quote resolves places through IZAKHONO-owned routing",async()=>{
 const a=makeAdapters();const h=await createRideApi({adapters:a})(request("/api/v1/rides/quotes",{pickupAddress:"Rustenburg CBD",dropoffAddress:"Waterfall Mall"}));
 assert.equal(h.status,200);assert.equal((await h.json()).currency,"ZAR");
});
test("booking rejects unsupported ride class or capacity",async()=>{
 const h=await createRideApi({adapters:makeAdapters()})(request("/api/v1/rides",{pickup:{lat:-25.7,lng:27.2},dropoff:{lat:-25.8,lng:27.3},pickupLabel:"A",dropoffLabel:"B",rideType:"aircraft",seatsRequired:2},{"idempotency-key":"ride-request-invalid"}));
 assert.equal(h.status,400);
});

test("payment intent is created only for the passenger and an approved iKhokha checkout host",async()=>{
 const a=makeAdapters({database:{transaction:async fn=>fn({query:async(sql,params)=>{
  if(sql.includes("select request_hash"))return {rows:[]};
  if(sql.includes("insert into ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
  if(sql.includes("select idempotency_key from ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
  if(sql.includes("select id,status,identity_status from ride_accounts"))return {rows:[{id:"acct-1",status:"active",identity_status:"verified"}]};
  if(sql.includes("select id,status,coalesce(final_fare_minor"))return {rows:[{id:"ride-1",status:"completed",amount_minor:"4500"}]};
  if(sql.includes("insert into ride_payments"))return {rows:[{id:"payment-1"}]};
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a})(request("/api/v1/rides/00000000-0000-4000-8000-000000000001/payment-intent",{},{"idempotency-key":"payment-intent-0001"}));
 const data=await h.json();assert.equal(h.status,201,JSON.stringify(data));assert.equal(data.checkoutUrl,"https://pay.ikhokha.com/checkout/1");
});

test("verified iKhokha webhook updates payment and appends ledger and audit in one tenant transaction",async()=>{
 const statements=[];
 const a=makeAdapters({
  payments:{verifyWebhook:async()=>({verified:true,tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",eventId:"evt-iza-001",externalTransactionId:"iza-txn-001",providerPaymentId:"ik-pay-001",status:"paid",amountMinor:4500,currency:"ZAR"})},
  database:{transaction:async fn=>fn({query:async(sql,params)=>{
   statements.push(sql);
   if(sql.includes("select request_hash"))return {rows:[]};
   if(sql.includes("insert into ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
   if(sql.includes("select idempotency_key from ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
   if(sql.includes("select id,trip_id,amount_minor,status,provider_payment_id from ride_payments"))return {rows:[{id:"payment-1",trip_id:"trip-1",amount_minor:"4500",status:"pending"}]};
   if(sql.includes("update ride_payments set status"))return {rows:[{id:"payment-1",status:"paid"}]};
   return {rows:[]};
  }})}
 });
 const h=await createRideApi({adapters:a})(request("/api/v1/payments/ikhokha/webhook",{}));
 const data=await h.json();assert.equal(h.status,200,JSON.stringify(data));assert.equal(data.processed,true);
 assert.ok(statements.some(x=>x.includes("insert into ride_ledger_entries")));
 assert.ok(statements.some(x=>x.includes("insert into ride_audit_events")));
});

test("booking rejects a fare or pricing version the passenger has not accepted",async()=>{
 const h=await createRideApi({adapters:makeAdapters()})(request("/api/v1/rides",{pickup:{lat:-25.7,lng:27.2},dropoff:{lat:-25.8,lng:27.3},pickupLabel:"A",dropoffLabel:"B",acceptedQuoteId:"00000000-0000-4000-8000-000000000001",acceptedAmountMinor:1,acceptedPricingVersion:"stale",acceptedQuoteExpiresAt:future},{"idempotency-key":"ride-request-stale-01"}));
 assert.equal(h.status,409);assert.equal((await h.json()).error,"QUOTE_ACCEPTANCE_REQUIRED");
});

test("booking rejects an expired accepted quote",async()=>{
 const h=await createRideApi({adapters:makeAdapters()})(request("/api/v1/rides",{pickup:{lat:-25.7,lng:27.2},dropoff:{lat:-25.8,lng:27.3},pickupLabel:"A",dropoffLabel:"B",acceptedQuoteId:"00000000-0000-4000-8000-000000000001",acceptedAmountMinor:4500,acceptedPricingVersion:"v1",acceptedQuoteExpiresAt:"2020-01-01T00:00:00.000Z"},{"idempotency-key":"ride-request-expired-1"}));
 assert.equal(h.status,409);assert.equal((await h.json()).error,"QUOTE_EXPIRED");
});


test("driver location requires an active trip or explicit available session",async()=>{
 const clock=()=>new Date("2027-01-02T12:00:00.000Z");
 const profile={id:"driver-1",account_id:"acct-1",nav_external_id:"NAV-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:future,last_checked_at:"2027-01-02T11:59:00.000Z",account_status:"active",identity_status:"verified",vehicle_id:"veh-1",vehicle_status:"active",vehicle_verification:"verified",licence_valid_until:future,professional_permit_until:future,roadworthy_until:future,insurance_until:future,operating_permit_until:future,availability:"offline"};
 let inserted=false;
 const a=makeAdapters({fortress:{authenticate:async()=>({id:"driver-sub",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"driver",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},database:{transaction:async fn=>fn({query:async sql=>{
  if(sql.includes("from ride_driver_profiles d"))return {rows:[profile]};
  if(sql.includes("select id from ride_trips"))return {rows:[]};
  if(sql.includes("insert into ride_location_updates")){inserted=true;return {rows:[{id:1}]};}
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a,clock})(request("/api/v1/driver/location",{location:{lat:-25.7,lng:27.2},accuracyM:10,recordedAt:"2027-01-02T12:00:00.000Z"}));
 assert.equal(h.status,409);assert.equal((await h.json()).error,"DRIVER_NOT_AVAILABLE");assert.equal(inserted,false);
});

test("driver location is recorded for an explicitly available compliant driver",async()=>{
 const clock=()=>new Date("2027-01-02T12:00:00.000Z");
 const profile={id:"driver-1",account_id:"acct-1",nav_external_id:"NAV-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:future,last_checked_at:"2027-01-02T11:59:00.000Z",account_status:"active",identity_status:"verified",vehicle_id:"veh-1",vehicle_status:"active",vehicle_verification:"verified",licence_valid_until:future,professional_permit_until:future,roadworthy_until:future,insurance_until:future,operating_permit_until:future,availability:"available"};
 let inserted=false;
 const a=makeAdapters({fortress:{authenticate:async()=>({id:"driver-sub",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"driver",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},database:{transaction:async fn=>fn({query:async sql=>{
  if(sql.includes("from ride_driver_profiles d"))return {rows:[profile]};
  if(sql.includes("select id from ride_trips"))return {rows:[]};
  if(sql.includes("insert into ride_location_updates")){inserted=true;return {rows:[{id:1}]};}
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a,clock})(request("/api/v1/driver/location",{location:{lat:-25.7,lng:27.2},accuracyM:10,recordedAt:"2027-01-02T12:00:00.000Z"}));
 assert.equal(h.status,202);assert.equal(inserted,true);
});

test("fleet compliance reads include and enforce fleet and account status",async()=>{
 const a=makeAdapters({fortress:{authenticate:async()=>({id:"fleet-sub",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"fleet_admin",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},database:{transaction:async fn=>fn({query:async sql=>{
  if(sql.includes("select f.id,f.status"))return {rows:[{id:"fleet-1",status:"active",nav_provider_id:"NAV-FLEET-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:future,last_checked_at:"2027-01-02T11:59:00.000Z",account_status:"active",identity_status:"verified"}]};
  if(sql.includes("from ride_vehicles v"))return {rows:[{id:"vehicle-1",registration_number:"ABC123NW",status:"active",verification_status:"verified"}]};
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a,clock:()=>new Date("2027-01-02T12:00:00.000Z")})(new Request("https://iza.invalid/api/v1/fleet/compliance",{method:"GET"}));
 assert.equal(h.status,200);assert.equal((await h.json()).records.length,1);
});


test("driver already on a trip cannot accept another dispatch offer",async()=>{
 const profile={id:"driver-1",account_id:"driver-acct",nav_external_id:"NAV-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:future,last_checked_at:"2027-01-02T11:59:00.000Z",account_status:"active",identity_status:"verified",vehicle_id:"veh-1",vehicle_status:"active",vehicle_verification:"verified",licence_valid_until:future,professional_permit_until:future,roadworthy_until:future,insurance_until:future,operating_permit_until:future,availability:"on_trip"};
 const a=makeAdapters({fortress:{authenticate:async()=>({id:"driver-sub",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"driver",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},database:{transaction:async fn=>fn({query:async(sql,params)=>{
  if(sql.includes("select request_hash"))return {rows:[]};
  if(sql.includes("insert into ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
  if(sql.includes("select idempotency_key from ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
  if(sql.includes("from ride_driver_profiles d"))return {rows:[profile]};
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a,clock:()=>new Date("2027-01-02T12:00:00.000Z")})(request("/api/v1/dispatch/offers/00000000-0000-4000-8000-000000000001/respond",{response:"accept"},{"idempotency-key":"dispatch-double-book-001"}));
 assert.equal(h.status,409);assert.equal((await h.json()).error,"DRIVER_NOT_AVAILABLE");
});


test("driver cannot change availability while an active trip is assigned",async()=>{
 const profile={id:"driver-1",account_id:"driver-acct",nav_external_id:"NAV-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:future,last_checked_at:"2027-01-02T11:59:00.000Z",account_status:"active",identity_status:"verified",vehicle_id:"veh-1",vehicle_status:"active",vehicle_verification:"verified",licence_valid_until:future,professional_permit_until:future,roadworthy_until:future,insurance_until:future,operating_permit_until:future,availability:"on_trip"};
 let updated=false;
 const a=makeAdapters({fortress:{authenticate:async()=>({id:"driver-sub",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"driver",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},database:{transaction:async fn=>fn({query:async sql=>{
  if(sql.includes("from ride_driver_profiles d"))return {rows:[profile]};
  if(sql.includes("select id from ride_trips"))return {rows:[{id:"active-trip"}]};
  if(sql.includes("update ride_driver_profiles set availability")){updated=true;return {rows:[{id:"driver-1",availability:"available"}]};}
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a,clock:()=>new Date("2027-01-02T12:00:00.000Z")})(request("/api/v1/driver/availability",{availability:"available"}));
 assert.equal(h.status,409);assert.equal((await h.json()).error,"DRIVER_NOT_AVAILABLE");assert.equal(updated,false);
});


test("fare quote token is single-use across distinct booking requests",async()=>{
 let consumed=false;
 const quote={id:"00000000-0000-4000-8000-000000000001",pickup_label:"A",pickup_lat:"-25.7",pickup_lng:"27.2",dropoff_label:"B",dropoff_lat:"-25.8",dropoff_lng:"27.3",amount_minor:"4500",pricing_version:"v1",ride_type:"standard",seats_required:1,expires_at:future};
 const a=makeAdapters({database:{transaction:async fn=>fn({query:async(sql,params)=>{
  if(sql.includes("select request_hash"))return {rows:[]};
  if(sql.includes("insert into ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
  if(sql.includes("select idempotency_key from ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
  if(sql.includes("select id,status,identity_status from ride_accounts"))return {rows:[{id:"acct-1",status:"active",identity_status:"verified"}]};
  if(sql.includes("from ride_quote_tokens"))return {rows:consumed?[]:[quote]};
  if(sql.includes("update ride_quote_tokens")){consumed=true;return {rows:[{id:quote.id}]};}
  if(sql.includes("insert into ride_trips"))return {rows:[{id:"ride-1",status:"requested",quoted_fare_minor:"4500",currency:"ZAR",requested_at:"2027-01-02T12:00:00Z"}]};
  return {rows:[]};
 }})}});
 const body={pickup:{lat:-25.7,lng:27.2},dropoff:{lat:-25.8,lng:27.3},pickupLabel:"A",dropoffLabel:"B",acceptedQuoteId:quote.id,acceptedAmountMinor:4500,acceptedPricingVersion:"v1",acceptedQuoteExpiresAt:future};
 const first=await createRideApi({adapters:a})(request("/api/v1/rides",body,{"idempotency-key":"quote-consume-first-001"}));
 assert.equal(first.status,201);
 const second=await createRideApi({adapters:a})(request("/api/v1/rides",body,{"idempotency-key":"quote-consume-second-01"}));
 assert.equal(second.status,409);assert.equal((await second.json()).error,"QUOTE_EXPIRED");
});


test("signed iKhokha webhook cannot replace a different stored provider payment identity",async()=>{
 let paymentUpdated=false;
 const a=makeAdapters({
  payments:{verifyWebhook:async()=>({verified:true,tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",eventId:"evt-iza-mismatch",externalTransactionId:"iza-txn-mismatch",providerPaymentId:"provider-payment-attacker",status:"paid",amountMinor:4500,currency:"ZAR"})},
  database:{transaction:async fn=>fn({query:async sql=>{
   if(sql.includes("select request_hash"))return {rows:[]};
   if(sql.includes("insert into ride_idempotency"))return {rows:[{idempotency_key:"ikhokha:evt-iza-mismatch"}]};
   if(sql.includes("select idempotency_key from ride_idempotency"))return {rows:[{idempotency_key:"ikhokha:evt-iza-mismatch"}]};
   if(sql.includes("from ride_payments where tenant_id"))return {rows:[{id:"payment-1",trip_id:"trip-1",amount_minor:"4500",status:"pending",provider_payment_id:"provider-payment-expected"}]};
   if(sql.includes("update ride_payments set status")){paymentUpdated=true;return {rows:[{id:"payment-1",status:"paid"}]};}
   return {rows:[]};
  }})}
 });
 const h=await createRideApi({adapters:a})(request("/api/v1/payments/ikhokha/webhook",{}));
 assert.equal(h.status,401);assert.equal((await h.json()).error,"PAYMENT_WEBHOOK_INVALID");assert.equal(paymentUpdated,false);
});


test("stale available flag cannot double-book a driver with an active trip",async()=>{
 const profile={id:"driver-1",account_id:"driver-acct",nav_external_id:"NAV-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:future,last_checked_at:"2027-01-02T11:59:00.000Z",account_status:"active",identity_status:"verified",vehicle_id:"veh-1",vehicle_status:"active",vehicle_verification:"verified",licence_valid_until:future,professional_permit_until:future,roadworthy_until:future,insurance_until:future,operating_permit_until:future,availability:"available"};
 let assigned=false,lockedDriver=false;
 const a=makeAdapters({fortress:{authenticate:async()=>({id:"driver-sub",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"driver",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},database:{transaction:async fn=>fn({query:async(sql,params)=>{
  if(sql.includes("select request_hash"))return {rows:[]};
  if(sql.includes("insert into ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
  if(sql.includes("select idempotency_key from ride_idempotency"))return {rows:[{idempotency_key:params[1]}]};
  if(sql.includes("from ride_driver_profiles d")){lockedDriver=sql.includes("for update of d");return {rows:[profile]};}
  if(sql.includes("select id from ride_trips where tenant_id=$1 and driver_profile_id=$2"))return {rows:[{id:"active-trip"}]};
  if(sql.includes("from ride_dispatch_offers o"))return {rows:[{id:"offer-1",trip_id:"trip-1",driver_profile_id:"driver-1",status:"offered",expires_at:future,trip_status:"dispatching"}]};
  if(sql.includes("update ride_dispatch_offers set status")){assigned=true;return {rows:[{id:"offer-1",status:"accepted"}]};}
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a,clock:()=>new Date("2027-01-02T12:00:00.000Z")})(request("/api/v1/dispatch/offers/00000000-0000-4000-8000-000000000001/respond",{response:"accept"},{"idempotency-key":"dispatch-stale-availability-01"}));
 assert.equal(h.status,409);assert.equal((await h.json()).error,"DRIVER_NOT_AVAILABLE");assert.equal(lockedDriver,true);assert.equal(assigned,false);
});


test("driver offer inbox is tenant-scoped and NAV-gated",async()=>{
 const profile={id:"driver-1",account_id:"driver-acct",nav_external_id:"NAV-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:future,last_checked_at:"2027-01-02T11:59:00.000Z",account_status:"active",identity_status:"verified",vehicle_id:"veh-1",vehicle_status:"active",vehicle_verification:"verified",licence_valid_until:future,professional_permit_until:future,roadworthy_until:future,insurance_until:future,operating_permit_until:future,availability:"available"};
 const a=makeAdapters({fortress:{authenticate:async()=>({id:"driver-sub",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"driver",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},database:{transaction:async fn=>fn({query:async sql=>{
  if(sql.includes("from ride_driver_profiles d"))return {rows:[profile]};
  if(sql.includes("from ride_dispatch_offers o"))return {rows:[{id:"offer-1",trip_id:"trip-1",pickup_label:"A",dropoff_label:"B",quoted_fare_minor:"4500",currency:"ZAR",distance_m:1200,expires_at:future}]};
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a,clock:()=>new Date("2027-01-02T12:00:00.000Z")})(new Request("https://iza-ride.internal/api/v1/driver/offers"));
 assert.equal(h.status,200);const data=await h.json();assert.equal(data.offers.length,1);assert.equal(data.offers[0].id,"offer-1");
});


test("driver current-trip endpoint returns only the authenticated driver's active trip",async()=>{
 const profile={id:"driver-1",account_id:"driver-acct",nav_external_id:"NAV-1",verification_status:"verified",agreement_status:"signed",service_permissions:["iza_ride"],valid_until:future,last_checked_at:"2027-01-02T11:59:00.000Z",account_status:"active",identity_status:"verified",vehicle_id:"veh-1",vehicle_status:"active",vehicle_verification:"verified",licence_valid_until:future,professional_permit_until:future,roadworthy_until:future,insurance_until:future,operating_permit_until:future,availability:"on_trip"};
 const a=makeAdapters({fortress:{authenticate:async()=>({id:"driver-sub",tenantId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",role:"driver",authenticated:true,verified:true}),authorize:async()=>({decision:"allow"}),audit:async()=>{}},database:{transaction:async fn=>fn({query:async sql=>{
  if(sql.includes("from ride_driver_profiles d"))return {rows:[profile]};
  if(sql.includes("from ride_trips where tenant_id=$1 and driver_profile_id=$2"))return {rows:[{id:"trip-1",status:"in_progress",pickup_label:"A",dropoff_label:"B"}]};
  return {rows:[]};
 }})}});
 const h=await createRideApi({adapters:a,clock:()=>new Date("2027-01-02T12:00:00.000Z")})(new Request("https://iza-ride.internal/api/v1/driver/current-trip"));
 assert.equal(h.status,200);const data=await h.json();assert.equal(data.trip.id,"trip-1");assert.equal(data.trip.status,"in_progress");
});
