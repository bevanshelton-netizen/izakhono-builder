import { authorizeRuntimeRequest, requireCurrentNavProvider, RuntimeGateError, inspectRuntimeAdapters } from "./runtime-contract.mjs";
import { assertPassengerEligible, quoteFare } from "./domain.mjs";

const json = (body, status=200) => new Response(JSON.stringify(body), { status, headers: { "content-type":"application/json; charset=utf-8", "cache-control":"no-store" } });
const fail = (code,status=400) => json({ error: code },status);
const isObject = x => x !== null && typeof x === "object" && !Array.isArray(x);
const validPoint = p => isObject(p) && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat)<=90 && Math.abs(p.lng)<=180;
const hashInput = async value => {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest("SHA-256",bytes);
  return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");
};
const rowsOf = result => Array.isArray(result) ? result : result?.rows ?? [];
async function withTenantTransaction(database, tenantId, fn) {
  return database.transaction(async tx => {
    if (typeof tx?.query !== "function") throw new RuntimeGateError("DATABASE_TRANSACTION_QUERY_UNAVAILABLE");
    await tx.query("select set_config('app.tenant_id', $1, true)",[tenantId]);
    return fn(tx);
  });
}
async function idempotent(tx, tenantId, key, requestHash, operation) {
  const existing = rowsOf(await tx.query(
    "select request_hash,response_status,response_body from ride_idempotency where tenant_id=$1 and idempotency_key=$2 for update",[tenantId,key]
  ))[0];
  if (existing) {
    if (existing.request_hash !== requestHash) throw new RuntimeGateError("IDEMPOTENCY_KEY_REUSED");
    if (existing.response_body !== null && existing.response_body !== undefined) return { status: existing.response_status ?? 200, body: existing.response_body, replay: true };
    throw new RuntimeGateError("IDEMPOTENCY_REQUEST_IN_PROGRESS");
  }
  await tx.query("insert into ride_idempotency(tenant_id,idempotency_key,request_hash) values($1,$2,$3)",[tenantId,key,requestHash]);
  const result = await operation();
  await tx.query("update ride_idempotency set response_status=$3,response_body=$4::jsonb where tenant_id=$1 and idempotency_key=$2",[tenantId,key,result.status,JSON.stringify(result.body)]);
  return {...result,replay:false};
}
function requireIdempotency(request) {
  const key=request.headers.get("idempotency-key") ?? "";
  if (key.length<12 || key.length>128 || !/^[A-Za-z0-9._:-]+$/.test(key)) throw new RuntimeGateError("IDEMPOTENCY_KEY_REQUIRED");
  return key;
}
export function createRideApi({ adapters, clock=()=>new Date() }) {
  const readiness=inspectRuntimeAdapters(adapters);
  return async function handle(request) {
    const url=new URL(request.url);
    const path=url.pathname.replace(/\\/+$/,"") || "/";
    if (request.method==="GET" && path==="/api/health") {
      return json({ product:"IZA_RIDE", runtime_state:readiness.state, ready:false, production_verified:false, missing:readiness.missing });
    }
    let body={};
    if (["POST","PUT","PATCH"].includes(request.method)) {
      try { body=await request.json(); } catch { return fail("INVALID_JSON",400); }
      if (!isObject(body)) return fail("INVALID_REQUEST_BODY",400);
    }
    try {
      if (request.method==="POST" && path==="/api/v1/rides/quotes") {
        const context=await authorizeRuntimeRequest({request,adapters,action:"ride.quote",resource:"service:iza-ride"});
        const identity=await adapters.identity.getPassengerIdentity({tenantId:context.tenantId,subjectId:context.subjectId});
        assertPassengerEligible({status:"active",identityStatus:identity?.status});
        if (!validPoint(body.pickup) || !validPoint(body.dropoff)) return fail("INVALID_COORDINATES");
        const route=await adapters.routing.getRoute({tenantId:context.tenantId,pickup:body.pickup,dropoff:body.dropoff});
        if (!Number.isFinite(route?.distanceKm)||!Number.isFinite(route?.durationMinutes)||route.distanceKm<=0||route.durationMinutes<=0) throw new RuntimeGateError("ROUTE_UNAVAILABLE");
        const policy=await adapters.configuration.getFarePolicy({tenantId:context.tenantId,service:"iza_ride"});
        if (!policy || policy.enabled!==true) throw new RuntimeGateError("FARE_POLICY_UNAVAILABLE",503);
        const fare=quoteFare({...policy,distanceKm:route.distanceKm,durationMinutes:route.durationMinutes});
        const result={...fare,route:{distanceKm:route.distanceKm,durationMinutes:route.durationMinutes},pricingVersion:policy.version ?? null,expiresAt:new Date(clock().getTime()+300000).toISOString()};
        await context.audit({outcome:"quoted",amountMinor:fare.amountMinor});
        return json(result,200);
      }
      if (request.method==="POST" && path==="/api/v1/rides") {
        const context=await authorizeRuntimeRequest({request,adapters,action:"ride.create",resource:"service:iza-ride"});
        const identity=await adapters.identity.getPassengerIdentity({tenantId:context.tenantId,subjectId:context.subjectId});
        assertPassengerEligible({status:"active",identityStatus:identity?.status});
        if (!validPoint(body.pickup)||!validPoint(body.dropoff)||typeof body.pickupLabel!=="string"||typeof body.dropoffLabel!=="string"||!body.pickupLabel.trim()||!body.dropoffLabel.trim()) return fail("INVALID_RIDE_DETAILS");
        const key=requireIdempotency(request);
        const canonical={pickup:body.pickup,dropoff:body.dropoff,pickupLabel:body.pickupLabel,dropoffLabel:body.dropoffLabel};
        const requestHash=await hashInput(canonical);
        const outcome=await withTenantTransaction(adapters.database,context.tenantId,async tx=>idempotent(tx,context.tenantId,key,requestHash,async()=>{
          const passenger=rowsOf(await tx.query("select id,status,identity_status from ride_accounts where tenant_id=$1 and fortress_subject_id=$2 for share",[context.tenantId,context.subjectId]))[0];
          if (!passenger || passenger.status!=="active" || passenger.identity_status!=="verified") throw new RuntimeGateError("PASSENGER_IDENTITY_NOT_VERIFIED");
          const route=await adapters.routing.getRoute({tenantId:context.tenantId,pickup:body.pickup,dropoff:body.dropoff});
          if (!Number.isFinite(route?.distanceKm)||!Number.isFinite(route?.durationMinutes)||route.distanceKm<=0||route.durationMinutes<=0) throw new RuntimeGateError("ROUTE_UNAVAILABLE");
          const policy=await adapters.configuration.getFarePolicy({tenantId:context.tenantId,service:"iza_ride"});
          if (!policy || policy.enabled!==true) throw new RuntimeGateError("FARE_POLICY_UNAVAILABLE");
          const fare=quoteFare({...policy,distanceKm:route.distanceKm,durationMinutes:route.durationMinutes});
          const inserted=rowsOf(await tx.query(
            "insert into ride_trips(tenant_id,passenger_account_id,pickup_label,pickup_lat,pickup_lng,dropoff_label,dropoff_lat,dropoff_lng,quoted_fare_minor,status) values($1,$2,$3,$4,$5,$6,$7,$8,$9,'requested') returning id,status,quoted_fare_minor,currency,requested_at",
            [context.tenantId,passenger.id,body.pickupLabel.trim(),body.pickup.lat,body.pickup.lng,body.dropoffLabel.trim(),body.dropoff.lat,body.dropoff.lng,fare.amountMinor]
          ))[0];
          if (!inserted) throw new RuntimeGateError("RIDE_CREATE_FAILED");
          await tx.query("insert into ride_trip_events(tenant_id,trip_id,actor_account_id,event_type,payload) values($1,$2,$3,'ride.requested',$4::jsonb)",[context.tenantId,inserted.id,passenger.id,JSON.stringify({pricingVersion:policy.version ?? null})]);
          await tx.query("insert into ride_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,request_id,details) values($1,$2,'ride.create','ride',$3,$4,$5::jsonb)",[context.tenantId,context.subjectId,inserted.id,context.correlationId ?? key,JSON.stringify({outcome:"created",amountMinor:fare.amountMinor})]);
          return {status:201,body:{id:inserted.id,status:inserted.status,currency:inserted.currency,amountMinor:Number(inserted.quoted_fare_minor),requestedAt:inserted.requested_at}};
        }));
        await context.audit({outcome:outcome.replay?"idempotent_replay":"created",resourceId:outcome.body.id});
        return json(outcome.body,outcome.status);
      }
      const driverAccess=path==="/api/v1/driver/access" && request.method==="POST";
      if (driverAccess) {
        const context=await authorizeRuntimeRequest({request,adapters,action:"driver.access",resource:"service:iza-ride"});
        const clearance=await requireCurrentNavProvider({adapters,tenantId:context.tenantId,providerId:body.navProviderId,now:clock()});
        const account=await withTenantTransaction(adapters.database,context.tenantId,async tx=>rowsOf(await tx.query("select id,status,identity_status from ride_accounts where tenant_id=$1 and fortress_subject_id=$2 for share",[context.tenantId,context.subjectId]))[0]);
        if (!account||account.status!=="active"||account.identity_status!=="verified") throw new RuntimeGateError("DRIVER_IDENTITY_NOT_VERIFIED");
        await context.audit({outcome:"eligible",navProviderId:body.navProviderId});
        return json({eligible:true,navStatus:clearance.status,validUntil:clearance.validUntil});
      }
      if (request.method==="POST" && path==="/api/v1/payments/ikhokha/webhook") {
        const verified=await adapters.payments.verifyWebhook({request});
        if (verified?.valid!==true) return fail("PAYMENT_WEBHOOK_INVALID",401);
        return fail("PAYMENT_WEBHOOK_HANDLER_NOT_CONFIGURED",503);
      }
      return fail("NOT_FOUND",404);
    } catch(error) {
      const code=error?.code ?? error?.message ?? "INTERNAL_ERROR";
      const status=code==="FORTRESS_AUTHENTICATION_REQUIRED"?401:code==="FORTRESS_ACCESS_DENIED"?403:code==="IDEMPOTENCY_KEY_REUSED"?409:code==="IDEMPOTENCY_KEY_REQUIRED"?400:code==="PASSENGER_IDENTITY_NOT_VERIFIED"?403:code==="ROUTE_UNAVAILABLE"||code==="FARE_POLICY_UNAVAILABLE"||code==="DATABASE_TRANSACTION_QUERY_UNAVAILABLE"?503:500;
      return fail(String(code).slice(0,120),status);
    }
  };
}
