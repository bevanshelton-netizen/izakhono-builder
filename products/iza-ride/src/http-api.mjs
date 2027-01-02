import { createHash } from "node:crypto";
import { authorizeRuntimeRequest, requireCurrentNavProvider, RuntimeGateError, inspectRuntimeAdapters } from "./runtime-contract.mjs";
import { assertPassengerEligible, quoteFare, transitionTrip } from "./domain.mjs";
import { eligibleDispatchCandidates } from "./dispatch.mjs";

const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","x-frame-options":"DENY"}});
const fail=(code,status=400)=>json({ok:false,error:code},status);
const isObject=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const rowsOf=x=>Array.isArray(x)?x:x?.rows??[];
const validPoint=p=>isObject(p)&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180;
const validLabel=x=>typeof x==="string"&&x.trim().length>0&&x.trim().length<=160;
const hashInput=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const statusCode=code=>({
 INVALID_JSON:400,INVALID_FARE_INPUT:400,DISPATCH_POLICY_UNAVAILABLE:503,RIDE_CREATE_FAILED:503,DRIVER_NOT_AVAILABLE:409,
 FORTRESS_AUTHENTICATION_REQUIRED:401,FORTRESS_ACCESS_DENIED:403,FORTRESS_UNAVAILABLE:503,
 IZA_RIDE_RUNTIME_INCOMPLETE:503,NAV_UNAVAILABLE:503,NAV_PROVIDER_NOT_CLEARED:403,
 PASSENGER_IDENTITY_NOT_VERIFIED:403,DRIVER_IDENTITY_NOT_VERIFIED:403,
 RIDE_NOT_FOUND:404,DRIVER_PROFILE_NOT_FOUND:404,FLEET_NOT_FOUND:404,FLEET_NOT_CLEARED:403,OFFER_NOT_AVAILABLE:409,
 IDEMPOTENCY_KEY_REQUIRED:400,IDEMPOTENCY_KEY_REUSED:409,IDEMPOTENCY_REQUEST_IN_PROGRESS:409,
 INVALID_TRIP_TRANSITION:409,QUOTE_ACCEPTANCE_REQUIRED:409,QUOTE_EXPIRED:409,INVALID_RIDE_INPUT:400,ROUTE_UNAVAILABLE:503,FARE_POLICY_UNAVAILABLE:503,
 DATABASE_TRANSACTION_QUERY_UNAVAILABLE:503,PAYMENT_WEBHOOK_INVALID:401,PAYMENT_NOT_FOUND:404,PAYMENT_STATE_CONFLICT:409,PAYMENT_CONFIGURATION_UNAVAILABLE:503,PAYMENT_INTENT_INVALID:502,PAYMENT_INTENT_ALREADY_EXISTS:409,SAFETY_INCIDENT_RECORD_FAILED:503
}[code]??500);
function requireIdempotency(request){const key=request.headers.get("idempotency-key")??"";if(key.length<12||key.length>128||!/^[A-Za-z0-9._:-]+$/.test(key))throw new RuntimeGateError("IDEMPOTENCY_KEY_REQUIRED");return key;}
async function withTenantTransaction(database,tenantId,actorSubject,fn){
 return database.transaction(async tx=>{
  if(typeof tx?.query!=="function")throw new RuntimeGateError("DATABASE_TRANSACTION_QUERY_UNAVAILABLE");
  await tx.query("select set_config('app.tenant_id',$1,true)",[tenantId]);
  await tx.query("select set_config('app.actor_subject',$1,true)",[actorSubject]);
  return fn(tx);
 });
}
async function idempotent(tx,tenantId,key,canonical,operation){
 const requestHash=hashInput(canonical);
 let prior=rowsOf(await tx.query("select request_hash,response_status,response_body from ride_idempotency where tenant_id=$1 and idempotency_key=$2 for update",[tenantId,key]))[0];
 if(!prior){
  const inserted=rowsOf(await tx.query("insert into ride_idempotency(tenant_id,idempotency_key,request_hash) values($1,$2,$3) on conflict do nothing returning idempotency_key",[tenantId,key,requestHash]))[0];
  if(!inserted)prior=rowsOf(await tx.query("select request_hash,response_status,response_body from ride_idempotency where tenant_id=$1 and idempotency_key=$2 for update",[tenantId,key]))[0];
 }
 if(prior){if(prior.request_hash!==requestHash)throw new RuntimeGateError("IDEMPOTENCY_KEY_REUSED");if(prior.response_body!=null)return {status:prior.response_status??200,body:prior.response_body,replay:true};throw new RuntimeGateError("IDEMPOTENCY_REQUEST_IN_PROGRESS");}
 if(!rowsOf(await tx.query("select idempotency_key from ride_idempotency where tenant_id=$1 and idempotency_key=$2",[tenantId,key]))[0])throw new RuntimeGateError("IDEMPOTENCY_REQUEST_IN_PROGRESS");
 const result=await operation();
 await tx.query("update ride_idempotency set response_status=$3,response_body=$4::jsonb where tenant_id=$1 and idempotency_key=$2",[tenantId,key,result.status,JSON.stringify(result.body)]);
 return {...result,replay:false};
}
async function readBody(request){try{const body=await request.json();if(!isObject(body))throw new Error();return body;}catch{throw new RuntimeGateError("INVALID_JSON");}}
async function accountForSubject(tx,tenantId,subjectId){return rowsOf(await tx.query("select id,status,identity_status from ride_accounts where tenant_id=$1 and fortress_subject_id=$2 for share",[tenantId,subjectId]))[0]??null;}
async function passengerFor(context,adapters,tx){
 const identity=await adapters.identity.getPassengerIdentity({tenantId:context.tenantId,subjectId:context.subjectId});
 const account=await accountForSubject(tx,context.tenantId,context.subjectId);
 assertPassengerEligible({status:account?.status,identityStatus:identity?.status});
 if(account.identity_status!=="verified")throw new RuntimeGateError("PASSENGER_IDENTITY_NOT_VERIFIED");
 return account;
}
async function quoteFor(context,adapters,body,now=new Date()){
 const pickupLabel=body.pickupLabel??body.pickupAddress??(typeof body.pickup==="string"?body.pickup:(validPoint(body.pickup)?"Pickup pin":null));
 const dropoffLabel=body.dropoffLabel??body.dropoffAddress??body.destination??(typeof body.dropoff==="string"?body.dropoff:(validPoint(body.dropoff)?"Destination pin":null));
 const rideType=body.rideType??"standard";const seatsRequired=body.seatsRequired??1;
 if(!validLabel(pickupLabel)||!validLabel(dropoffLabel)||!["standard","comfort","xl"].includes(rideType)||!Number.isSafeInteger(seatsRequired)||seatsRequired<1||seatsRequired>20)throw new RuntimeGateError("INVALID_RIDE_INPUT");
 const pickup=validPoint(body.pickup)?body.pickup:await adapters.routing.resolvePlace({tenantId:context.tenantId,query:pickupLabel});
 const dropoff=validPoint(body.dropoff)?body.dropoff:await adapters.routing.resolvePlace({tenantId:context.tenantId,query:dropoffLabel});
 if(!validPoint(pickup)||!validPoint(dropoff))throw new RuntimeGateError("ROUTE_UNAVAILABLE");
 const route=await adapters.routing.getRoute({tenantId:context.tenantId,pickup,dropoff});
 if(!route||route.serviceable===false||!Number.isFinite(route.distanceKm)||!Number.isFinite(route.durationMinutes)||route.distanceKm<=0||route.durationMinutes<=0)throw new RuntimeGateError("ROUTE_UNAVAILABLE");
 const policy=await adapters.configuration.getFarePolicy({tenantId:context.tenantId,service:"iza_ride",rideType,seatsRequired});
 if(!policy||policy.enabled!==true||typeof policy.version!=="string")throw new RuntimeGateError("FARE_POLICY_UNAVAILABLE");
 const fare=quoteFare({...policy,distanceKm:route.distanceKm,durationMinutes:route.durationMinutes});
 const bookingFeeMinor=Number.isSafeInteger(policy.bookingFeeMinor)&&policy.bookingFeeMinor>=0?policy.bookingFeeMinor:0;
 return {currency:"ZAR",amountMinor:fare.amountMinor+bookingFeeMinor,baseFareMinor:fare.amountMinor,bookingFeeMinor,route:{distanceKm:route.distanceKm,durationMinutes:route.durationMinutes},pricingVersion:policy.version,rideType,seatsRequired,expiresAt:new Date(now.getTime()+120000).toISOString(),pickup,dropoff,pickupLabel:pickupLabel.trim(),dropoffLabel:dropoffLabel.trim()};
}
async function driverProfile(tx,tenantId,subjectId,lock=false){
 return rowsOf(await tx.query(`select d.id,d.account_id,d.nav_provider_id,d.vehicle_id,d.availability,
 n.nav_provider_id as nav_external_id,n.verification_status,n.agreement_status,n.service_permissions,n.valid_until,n.last_checked_at,
 a.status as account_status,a.identity_status,v.status as vehicle_status,v.verification_status as vehicle_verification,
 v.roadworthy_until,v.insurance_until,v.operating_permit_until,v.seats,d.licence_valid_until,d.professional_permit_until
 from ride_driver_profiles d join ride_accounts a on a.tenant_id=d.tenant_id and a.id=d.account_id
 join ride_nav_providers n on n.tenant_id=d.tenant_id and n.id=d.nav_provider_id
 left join ride_vehicles v on v.tenant_id=d.tenant_id and v.id=d.vehicle_id
 where d.tenant_id=$1 and a.fortress_subject_id=$2 ${lock?"for update of d":"for share of d,a,n"}`,[tenantId,subjectId]))[0]??null;
}
function navClearance(profile){return {status:profile.verification_status,agreementStatus:profile.agreement_status,permissions:profile.service_permissions,validUntil:profile.valid_until,lastCheckedAt:profile.last_checked_at};}
function dateExpiry(value){
 if(!value)return NaN;
 const text=String(value);
 return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(text)?text+"T23:59:59.999Z":text);
}
function driverCompliance(profile,now=new Date()){
 if(profile.account_status!=="active"||profile.identity_status!=="verified"||!profile.vehicle_id||profile.vehicle_status!=="active"||profile.vehicle_verification!=="verified")return false;
 for(const value of [profile.licence_valid_until,profile.professional_permit_until,profile.roadworthy_until,profile.insurance_until,profile.operating_permit_until])if(!value||dateExpiry(value)<=now.getTime())return false;
 return true;
}
async function appendEvent(tx,tenantId,tripId,actorAccountId,eventType,payload={}){await tx.query("insert into ride_trip_events(tenant_id,trip_id,actor_account_id,event_type,payload) values($1,$2,$3,$4,$5::jsonb)",[tenantId,tripId,actorAccountId,eventType,JSON.stringify(payload)]);}
export function createRideApi({adapters,clock=()=>new Date()}){
 const readiness=inspectRuntimeAdapters(adapters);
 return async function handle(request){
  const url=new URL(request.url);
  const path=url.pathname.replace(/\/+$/,"")||"/";
  if(request.method==="GET"&&path==="/api/health")return json({product:"IZA_RIDE",runtime_state:readiness.state,ready:false,production_verified:false,missing:readiness.missing});
  try{
   const paymentMatch=path.match(/^\/api\/v1\/rides\/([0-9a-f-]{36})\/payment-intent$/i);
   if(request.method==="POST"&&paymentMatch){
    const context=await authorizeRuntimeRequest({request,adapters,action:"ride.payment.create",resource:"ride:"+paymentMatch[1]});
    const key=requireIdempotency(request);
    const outcome=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>idempotent(tx,context.tenantId,key,{tripId:paymentMatch[1]},async()=>{
     const passenger=await passengerFor(context,adapters,tx);
     const trip=rowsOf(await tx.query("select id,status,coalesce(final_fare_minor,quoted_fare_minor) amount_minor from ride_trips where tenant_id=$1 and id=$2 and passenger_account_id=$3 for update",[context.tenantId,paymentMatch[1],passenger.id]))[0];
     if(!trip||["cancelled","expired","disputed"].includes(trip.status))throw new RuntimeGateError("RIDE_NOT_FOUND");
     const paymentPolicy=await adapters.configuration.getPaymentPolicy({tenantId:context.tenantId,provider:"ikhokha"});
     if(!paymentPolicy||paymentPolicy.enabled!==true||!Array.isArray(paymentPolicy.checkoutHosts)||!paymentPolicy.checkoutHosts.length)throw new RuntimeGateError("PAYMENT_CONFIGURATION_UNAVAILABLE");
     const externalTransactionId="iza_"+hashInput({tenantId:context.tenantId,tripId:trip.id,key}).slice(0,48);
     const inserted=rowsOf(await tx.query("insert into ride_payments(tenant_id,trip_id,provider,external_transaction_id,amount_minor,status) values($1,$2,'ikhokha',$3,$4,'created') on conflict(tenant_id,external_transaction_id) do nothing returning id",[context.tenantId,trip.id,externalTransactionId,Number(trip.amount_minor)]))[0];
     if(!inserted)throw new RuntimeGateError("PAYMENT_INTENT_ALREADY_EXISTS");
     const intent=await adapters.payments.createIntent({tenantId:context.tenantId,tripId:trip.id,externalTransactionId,amountMinor:Number(trip.amount_minor),currency:"ZAR",idempotencyKey:externalTransactionId});
     let checkout;try{checkout=new URL(intent?.checkoutUrl);}catch{throw new RuntimeGateError("PAYMENT_INTENT_INVALID");}
     if(intent?.status!=="pending"||typeof intent.providerPaymentId!=="string"||!intent.providerPaymentId||checkout.protocol!=="https:"||(checkout.port!==""&&checkout.port!=="443")||checkout.username!==""||checkout.password!==""||!paymentPolicy.checkoutHosts.includes(checkout.hostname))throw new RuntimeGateError("PAYMENT_INTENT_INVALID");
     await tx.query("update ride_payments set provider_payment_id=$3,status='pending',updated_at=now() where tenant_id=$1 and id=$2",[context.tenantId,inserted.id,intent.providerPaymentId]);
     return {status:201,body:{paymentId:inserted.id,externalTransactionId,amountMinor:Number(trip.amount_minor),currency:"ZAR",status:"pending",checkoutUrl:checkout.toString()}};
    }));
    await context.audit({outcome:outcome.replay?"payment_intent_replay":"payment_intent_created",resourceId:outcome.body.paymentId});
    return json({ok:true,...outcome.body,replayed:outcome.replay},outcome.status);
   }
   if(request.method==="POST"&&path==="/api/v1/payments/ikhokha/webhook"){
    const verified=await adapters.payments.verifyWebhook({request});
    if(verified?.verified!==true||!uuid(verified.tenantId)||typeof verified.eventId!=="string"||verified.eventId.length<1||verified.eventId.length>128||typeof verified.externalTransactionId!=="string"||verified.externalTransactionId.length<1||verified.externalTransactionId.length>128||typeof verified.providerPaymentId!=="string"||verified.providerPaymentId.length<1||verified.providerPaymentId.length>128||!["paid","failed","refunded"].includes(verified.status))throw new RuntimeGateError("PAYMENT_WEBHOOK_INVALID");
    if(!Number.isSafeInteger(verified.amountMinor)||verified.amountMinor<=0||verified.currency!=="ZAR")throw new RuntimeGateError("PAYMENT_WEBHOOK_INVALID");
    const webhookCanonical={eventId:verified.eventId,externalTransactionId:verified.externalTransactionId,status:verified.status,amountMinor:verified.amountMinor,currency:verified.currency,providerPaymentId:verified.providerPaymentId??null};
    const outcome=await withTenantTransaction(adapters.database,verified.tenantId,"system:ikhokha-webhook",async tx=>idempotent(tx,verified.tenantId,"ikhokha:"+verified.eventId,webhookCanonical,async()=>{
     const payment=rowsOf(await tx.query("select id,trip_id,amount_minor,status,provider_payment_id from ride_payments where tenant_id=$1 and external_transaction_id=$2 and provider='ikhokha' for update",[verified.tenantId,verified.externalTransactionId]))[0];
     if(!payment)throw new RuntimeGateError("PAYMENT_NOT_FOUND");
     if(Number(payment.amount_minor)!==verified.amountMinor||(payment.provider_payment_id&&payment.provider_payment_id!==verified.providerPaymentId))throw new RuntimeGateError("PAYMENT_WEBHOOK_INVALID");
     const allowedFrom=verified.status==="paid"?["created","pending","paid"]:verified.status==="failed"?["created","pending","failed"]:["paid","refunded"];
     const updated=rowsOf(await tx.query("update ride_payments set status=$3,provider_payment_id=coalesce(provider_payment_id,$4),updated_at=now() where tenant_id=$1 and id=$2 and status=any($5::text[]) and (provider_payment_id is null or provider_payment_id=$4) returning id,status",[verified.tenantId,payment.id,verified.status,verified.providerPaymentId??null,allowedFrom]))[0];
     if(!updated)throw new RuntimeGateError("PAYMENT_STATE_CONFLICT");
     if(verified.status==="paid")await tx.query("insert into ride_ledger_entries(tenant_id,trip_id,payment_id,entry_type,amount_minor,idempotency_key) values($1,$2,$3,'fare_gross',$4,$5) on conflict(tenant_id,idempotency_key) do nothing",[verified.tenantId,payment.trip_id,payment.id,Number(payment.amount_minor),"payment:"+payment.id+":gross"]);
     if(verified.status==="refunded")await tx.query("insert into ride_ledger_entries(tenant_id,trip_id,payment_id,entry_type,amount_minor,idempotency_key) values($1,$2,$3,'refund',$4,$5) on conflict(tenant_id,idempotency_key) do nothing",[verified.tenantId,payment.trip_id,payment.id,-Number(payment.amount_minor),"payment:"+payment.id+":refund"]);
     await tx.query("insert into ride_trip_events(tenant_id,trip_id,event_type,payload) values($1,$2,$3,$4::jsonb)",[verified.tenantId,payment.trip_id,"payment."+verified.status,JSON.stringify({eventId:verified.eventId,paymentId:payment.id})]);
     await tx.query("insert into ride_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,request_id,details) values($1,$2,'payment.webhook','payment',$3,$4,$5::jsonb)",[verified.tenantId,"system:ikhokha-webhook",payment.id,verified.eventId,JSON.stringify({status:verified.status,amountMinor:verified.amountMinor})]);
     return {status:200,body:{processed:!!updated,paymentId:payment.id}};
    }));
    return json({ok:true,...outcome.body,replayed:outcome.replay},200);
   }
   let body={};if(["POST","PUT","PATCH"].includes(request.method))body=await readBody(request);
   if(request.method==="POST"&&path==="/api/v1/rides/quotes"){
    const context=await authorizeRuntimeRequest({request,adapters,action:"ride.quote",resource:"service:iza-ride"});
    const quote=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>{
     const passenger=await passengerFor(context,adapters,tx);const value=await quoteFor(context,adapters,body,clock());
     const stored=rowsOf(await tx.query("insert into ride_quote_tokens(tenant_id,passenger_account_id,pickup_label,pickup_lat,pickup_lng,dropoff_label,dropoff_lat,dropoff_lng,amount_minor,base_fare_minor,booking_fee_minor,pricing_version,ride_type,seats_required,distance_km,duration_minutes,expires_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) returning id,expires_at",[context.tenantId,passenger.id,value.pickupLabel,value.pickup.lat,value.pickup.lng,value.dropoffLabel,value.dropoff.lat,value.dropoff.lng,value.amountMinor,value.baseFareMinor,value.bookingFeeMinor,value.pricingVersion,value.rideType,value.seatsRequired,value.route.distanceKm,value.route.durationMinutes,value.expiresAt]))[0];
     if(!stored)throw new RuntimeGateError("QUOTE_ACCEPTANCE_REQUIRED");
     return {...value,quoteId:stored.id,expiresAt:stored.expires_at};
    });
    await context.audit({outcome:"quoted",amountMinor:quote.amountMinor,pricingVersion:quote.pricingVersion,quoteId:quote.quoteId});
    return json({ok:true,...quote});
   }
   if(request.method==="POST"&&path==="/api/v1/rides"){
    const context=await authorizeRuntimeRequest({request,adapters,action:"ride.create",resource:"service:iza-ride"});const key=requireIdempotency(request);
    const seatsRequired=body.seatsRequired??1;const rideType=body.rideType??"standard";
    if(!Number.isSafeInteger(seatsRequired)||seatsRequired<1||seatsRequired>20||!["standard","comfort","xl"].includes(rideType))throw new RuntimeGateError("INVALID_RIDE_INPUT");
    const canonical={pickup:body.pickup,pickupAddress:body.pickupAddress,dropoff:body.dropoff,dropoffAddress:body.dropoffAddress,destination:body.destination,pickupLabel:body.pickupLabel,dropoffLabel:body.dropoffLabel,seatsRequired,rideType,acceptedQuoteId:body.acceptedQuoteId,acceptedAmountMinor:body.acceptedAmountMinor,acceptedPricingVersion:body.acceptedPricingVersion,acceptedQuoteExpiresAt:body.acceptedQuoteExpiresAt};
    const outcome=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>idempotent(tx,context.tenantId,key,canonical,async()=>{
     const passenger=await passengerFor(context,adapters,tx);const quote=await quoteFor(context,adapters,body,clock());
     if(!uuid(body.acceptedQuoteId)||!Number.isSafeInteger(body.acceptedAmountMinor)||typeof body.acceptedPricingVersion!=="string")throw new RuntimeGateError("QUOTE_ACCEPTANCE_REQUIRED");
     const stored=rowsOf(await tx.query("select id,pickup_label,pickup_lat,pickup_lng,dropoff_label,dropoff_lat,dropoff_lng,amount_minor,pricing_version,ride_type,seats_required,expires_at from ride_quote_tokens where tenant_id=$1 and id=$2 and passenger_account_id=$3 and consumed_at is null for update",[context.tenantId,body.acceptedQuoteId,passenger.id]))[0];
     if(!stored||!stored.expires_at||!Number.isFinite(Date.parse(stored.expires_at))||Date.parse(stored.expires_at)<=clock().getTime()||typeof body.acceptedQuoteExpiresAt!=="string"||!Number.isFinite(Date.parse(body.acceptedQuoteExpiresAt))||Date.parse(body.acceptedQuoteExpiresAt)!==Date.parse(stored.expires_at))throw new RuntimeGateError("QUOTE_EXPIRED");
     if(Number(stored.amount_minor)!==body.acceptedAmountMinor||body.acceptedAmountMinor!==quote.amountMinor||stored.pricing_version!==body.acceptedPricingVersion||body.acceptedPricingVersion!==quote.pricingVersion||stored.ride_type!==rideType||Number(stored.seats_required)!==seatsRequired||stored.pickup_label!==quote.pickupLabel||stored.dropoff_label!==quote.dropoffLabel||Number(stored.pickup_lat)!==quote.pickup.lat||Number(stored.pickup_lng)!==quote.pickup.lng||Number(stored.dropoff_lat)!==quote.dropoff.lat||Number(stored.dropoff_lng)!==quote.dropoff.lng)throw new RuntimeGateError("QUOTE_ACCEPTANCE_REQUIRED");
     const consumed=rowsOf(await tx.query("update ride_quote_tokens set consumed_at=now() where tenant_id=$1 and id=$2 and passenger_account_id=$3 and consumed_at is null and expires_at>$4 returning id",[context.tenantId,stored.id,passenger.id,clock().toISOString()]))[0];
     if(!consumed)throw new RuntimeGateError("QUOTE_EXPIRED");
     const trip=rowsOf(await tx.query("insert into ride_trips(tenant_id,passenger_account_id,pickup_label,pickup_lat,pickup_lng,dropoff_label,dropoff_lat,dropoff_lng,quoted_fare_minor,ride_type,seats_required,status) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'requested') returning id,status,quoted_fare_minor,currency,requested_at",[context.tenantId,passenger.id,quote.pickupLabel,quote.pickup.lat,quote.pickup.lng,quote.dropoffLabel,quote.dropoff.lat,quote.dropoff.lng,quote.amountMinor,rideType,seatsRequired]))[0];
     if(!trip)throw new RuntimeGateError("RIDE_CREATE_FAILED");
     await appendEvent(tx,context.tenantId,trip.id,passenger.id,"ride.requested",{pricingVersion:quote.pricingVersion});
     await tx.query("insert into ride_audit_events(tenant_id,actor_subject,action,resource_type,resource_id,request_id,details) values($1,$2,'ride.create','ride',$3,$4,$5::jsonb)",[context.tenantId,context.subjectId,trip.id,context.correlationId??key,JSON.stringify({amountMinor:quote.amountMinor})]);
     return {status:201,body:{id:trip.id,status:trip.status,currency:trip.currency,amountMinor:Number(trip.quoted_fare_minor),requestedAt:trip.requested_at,quote}};
    }));
    await context.audit({outcome:outcome.replay?"idempotent_replay":"created",resourceId:outcome.body.id});
    return json({ok:true,...outcome.body,replayed:outcome.replay},outcome.status);
   }
   const rideMatch=path.match(/^\/api\/v1\/rides\/([0-9a-f-]{36})$/i);
   if(request.method==="GET"&&rideMatch){
    const context=await authorizeRuntimeRequest({request,adapters,action:"ride.read",resource:"ride:"+rideMatch[1]});
    const ride=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>rowsOf(await tx.query(`select t.id,t.status,t.pickup_label,t.dropoff_label,t.quoted_fare_minor,t.final_fare_minor,t.currency,t.requested_at,t.accepted_at,t.started_at,t.completed_at,
 pa.fortress_subject_id as passenger_subject,da.fortress_subject_id as driver_subject
 from ride_trips t join ride_accounts pa on pa.tenant_id=t.tenant_id and pa.id=t.passenger_account_id
 left join ride_driver_profiles d on d.tenant_id=t.tenant_id and d.id=t.driver_profile_id
 left join ride_accounts da on da.tenant_id=d.tenant_id and da.id=d.account_id where t.tenant_id=$1 and t.id=$2`,[context.tenantId,rideMatch[1]]))[0]);
    if(!ride)throw new RuntimeGateError("RIDE_NOT_FOUND");
    if(!["owner","dispatcher","support"].includes(context.role)&&ride.passenger_subject!==context.subjectId&&ride.driver_subject!==context.subjectId)throw new RuntimeGateError("FORTRESS_ACCESS_DENIED");
    await context.audit({outcome:"ride_read",resourceId:ride.id});
    const {passenger_subject,driver_subject,...publicRide}=ride;return json({ok:true,ride:publicRide});
   }
   const transitionMatch=path.match(/^\/api\/v1\/rides\/([0-9a-f-]{36})\/transitions$/i);
   if(request.method==="POST"&&transitionMatch){
    const context=await authorizeRuntimeRequest({request,adapters,action:"ride.transition",resource:"ride:"+transitionMatch[1]});const key=requireIdempotency(request);
    const outcome=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>idempotent(tx,context.tenantId,key,{rideId:transitionMatch[1],nextStatus:body.nextStatus},async()=>{
     const trip=rowsOf(await tx.query("select * from ride_trips where tenant_id=$1 and id=$2 for update",[context.tenantId,transitionMatch[1]]))[0];if(!trip)throw new RuntimeGateError("RIDE_NOT_FOUND");
     const allowed=rowsOf(await tx.query("select pa.fortress_subject_id passenger_subject,da.fortress_subject_id driver_subject from ride_trips t join ride_accounts pa on pa.tenant_id=t.tenant_id and pa.id=t.passenger_account_id left join ride_driver_profiles d on d.tenant_id=t.tenant_id and d.id=t.driver_profile_id left join ride_accounts da on da.tenant_id=d.tenant_id and da.id=d.account_id where t.tenant_id=$1 and t.id=$2",[context.tenantId,trip.id]))[0];
     const isPassenger=allowed?.passenger_subject===context.subjectId,isDriver=allowed?.driver_subject===context.subjectId,isOps=["owner","dispatcher"].includes(context.role);
     const permission=(body.nextStatus==="cancelled"&&(isPassenger||isDriver||isOps))||(body.nextStatus==="driver_arriving"&&isDriver)||(body.nextStatus==="in_progress"&&isDriver)||(body.nextStatus==="completed"&&isDriver)||(body.nextStatus==="disputed"&&(isPassenger||isDriver||isOps));
     if(!permission)throw new RuntimeGateError("FORTRESS_ACCESS_DENIED");
     transitionTrip(trip.status,body.nextStatus);
     const stamp=body.nextStatus==="accepted"?"accepted_at":body.nextStatus==="in_progress"?"started_at":body.nextStatus==="completed"?"completed_at":body.nextStatus==="cancelled"?"cancelled_at":null;
     const updated=rowsOf(await tx.query("update ride_trips set status=$3,"+(stamp?stamp+"=now(),":"")+"driver_profile_id=driver_profile_id where tenant_id=$1 and id=$2 and status=$5 returning id,status",[context.tenantId,trip.id,body.nextStatus,context.subjectId,trip.status]))[0];
     if(!updated)throw new RuntimeGateError("INVALID_TRIP_TRANSITION");
     await appendEvent(tx,context.tenantId,trip.id,null,"ride."+body.nextStatus,{actor:context.subjectId});
     if(["completed","cancelled"].includes(body.nextStatus)&&trip.driver_profile_id)await tx.query("update ride_driver_profiles set availability='offline' where tenant_id=$1 and id=$2 and availability='on_trip'",[context.tenantId,trip.driver_profile_id]);
     return {status:200,body:updated};
    }));
    await context.audit({outcome:"trip_transition",resourceId:transitionMatch[1],nextStatus:body.nextStatus,replayed:outcome.replay});
    return json({ok:true,ride:outcome.body,replayed:outcome.replay},outcome.status);
   }
   if(request.method==="GET"&&path==="/api/v1/driver/current-trip"){
    const context=await authorizeRuntimeRequest({request,adapters,action:"ride.current.read",resource:"driver:current-trip"});
    const result=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>{
     const p=await driverProfile(tx,context.tenantId,context.subjectId);if(!p)throw new RuntimeGateError("DRIVER_PROFILE_NOT_FOUND");
     await requireCurrentNavProvider({adapters,tenantId:context.tenantId,providerId:p.nav_external_id,now:clock()});
     if(!driverCompliance(p,clock()))throw new RuntimeGateError("NAV_PROVIDER_NOT_CLEARED");
     const trip=rowsOf(await tx.query(`select id,status,pickup_label,dropoff_label,quoted_fare_minor,final_fare_minor,currency,requested_at,accepted_at,started_at
      from ride_trips where tenant_id=$1 and driver_profile_id=$2 and status in ('accepted','driver_arriving','in_progress')
      order by accepted_at desc limit 1 for update`,[context.tenantId,p.id]))[0]??null;
     return {availability:p.availability,trip};
    });
    await context.audit({outcome:"driver_current_trip_read",resourceId:result.trip?.id??null});
    return json({ok:true,...result});
   }
   if(request.method==="GET"&&path==="/api/v1/driver/offers"){
    const context=await authorizeRuntimeRequest({request,adapters,action:"dispatch.offers.read",resource:"driver:offers"});
    const result=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>{
     const p=await driverProfile(tx,context.tenantId,context.subjectId);if(!p)throw new RuntimeGateError("DRIVER_PROFILE_NOT_FOUND");
     await requireCurrentNavProvider({adapters,tenantId:context.tenantId,providerId:p.nav_external_id,now:clock()});
     if(!driverCompliance(p,clock()))throw new RuntimeGateError("NAV_PROVIDER_NOT_CLEARED");
     const offers=rowsOf(await tx.query(`select o.id,o.trip_id,o.distance_m,o.expires_at,t.pickup_label,t.dropoff_label,t.quoted_fare_minor,t.currency,t.seats_required
      from ride_dispatch_offers o join ride_trips t on t.tenant_id=o.tenant_id and t.id=o.trip_id
      where o.tenant_id=$1 and o.driver_profile_id=$2 and o.status='offered' and o.expires_at>now() and t.status='dispatching'
      order by o.expires_at asc limit 20`,[context.tenantId,p.id]));
     return {availability:p.availability,offers};
    });
    await context.audit({outcome:"driver_offers_read",count:result.offers.length});
    return json({ok:true,...result});
   }
   if(request.method==="POST"&&path==="/api/v1/driver/access"){
    const context=await authorizeRuntimeRequest({request,adapters,action:"driver.access",resource:"service:iza-ride"});
    const result=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>{
     const profile=await driverProfile(tx,context.tenantId,context.subjectId);if(!profile)throw new RuntimeGateError("DRIVER_PROFILE_NOT_FOUND");
     await requireCurrentNavProvider({adapters,tenantId:context.tenantId,providerId:profile.nav_external_id,now:clock()});
     const eligible=driverCompliance(profile,clock());return {eligible,availability:eligible?profile.availability:"blocked"};
    });
    await context.audit({outcome:"driver_access_checked",eligible:result.eligible});
    return json({ok:true,...result});
   }
   if(request.method==="POST"&&path==="/api/v1/driver/availability"){
    const context=await authorizeRuntimeRequest({request,adapters,action:"driver.availability",resource:"driver:availability"});if(!["available","offline"].includes(body.availability))throw new RuntimeGateError("INVALID_RIDE_INPUT");
    const result=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>{
     const p=await driverProfile(tx,context.tenantId,context.subjectId);if(!p)throw new RuntimeGateError("DRIVER_PROFILE_NOT_FOUND");
     await requireCurrentNavProvider({adapters,tenantId:context.tenantId,providerId:p.nav_external_id,now:clock()});
     if(body.availability==="available"&&!driverCompliance(p,clock()))throw new RuntimeGateError("NAV_PROVIDER_NOT_CLEARED");
     const activeTrip=rowsOf(await tx.query("select id from ride_trips where tenant_id=$1 and driver_profile_id=$2 and status in ('accepted','driver_arriving','in_progress') for update",[context.tenantId,p.id]))[0];
     if(activeTrip)throw new RuntimeGateError("DRIVER_NOT_AVAILABLE");
     return rowsOf(await tx.query("update ride_driver_profiles set availability=$3 where tenant_id=$1 and id=$2 returning id,availability",[context.tenantId,p.id,body.availability]))[0];
    });
    await context.audit({outcome:"driver_availability_changed",availability:body.availability});return json({ok:true,driver:result});
   }
   if(request.method==="POST"&&path==="/api/v1/fleet/access"){
    const context=await authorizeRuntimeRequest({request,adapters,action:"fleet.access",resource:"fleet"});
    const result=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>{
     const fleet=rowsOf(await tx.query("select f.id,f.status,n.nav_provider_id,n.verification_status,n.agreement_status,n.service_permissions,n.valid_until,n.last_checked_at,a.status account_status,a.identity_status from ride_fleets f join ride_nav_providers n on n.tenant_id=f.tenant_id and n.id=f.nav_provider_id join ride_accounts a on a.tenant_id=n.tenant_id and a.id=n.account_id where f.tenant_id=$1 and a.fortress_subject_id=$2",[context.tenantId,context.subjectId]))[0];
     if(!fleet)throw new RuntimeGateError("FLEET_NOT_FOUND");if(fleet.status!=="active"||fleet.account_status!=="active"||fleet.identity_status!=="verified")throw new RuntimeGateError("FLEET_NOT_CLEARED");await requireCurrentNavProvider({adapters,tenantId:context.tenantId,providerId:fleet.nav_provider_id,now:clock()});return {id:fleet.id,status:fleet.status};
    });
    await context.audit({outcome:"fleet_access_checked",fleetId:result.id});return json({ok:true,fleet:result});
   }
   const offerMatch=path.match(/^\/api\/v1\/dispatch\/offers\/([0-9a-f-]{36})\/respond$/i);
   if(request.method==="POST"&&offerMatch){
    const context=await authorizeRuntimeRequest({request,adapters,action:"dispatch.offer.respond",resource:"dispatch-offer:"+offerMatch[1]});const key=requireIdempotency(request);
    if(!["accept","decline"].includes(body.response))throw new RuntimeGateError("INVALID_RIDE_INPUT");
    const outcome=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>idempotent(tx,context.tenantId,key,{offerId:offerMatch[1],response:body.response},async()=>{
     const p=await driverProfile(tx,context.tenantId,context.subjectId,true);if(!p)throw new RuntimeGateError("DRIVER_PROFILE_NOT_FOUND");
     await requireCurrentNavProvider({adapters,tenantId:context.tenantId,providerId:p.nav_external_id,now:clock()});if(!driverCompliance(p,clock()))throw new RuntimeGateError("NAV_PROVIDER_NOT_CLEARED");
     if(!["available","offered"].includes(p.availability))throw new RuntimeGateError("DRIVER_NOT_AVAILABLE");
     const activeTrip=rowsOf(await tx.query("select id from ride_trips where tenant_id=$1 and driver_profile_id=$2 and status in ('accepted','driver_arriving','in_progress') for update",[context.tenantId,p.id]))[0];
     if(activeTrip)throw new RuntimeGateError("DRIVER_NOT_AVAILABLE");
     const offer=rowsOf(await tx.query("select o.id,o.trip_id,o.driver_profile_id,o.status,o.expires_at,t.status trip_status from ride_dispatch_offers o join ride_trips t on t.tenant_id=o.tenant_id and t.id=o.trip_id where o.tenant_id=$1 and o.id=$2 for update of o,t",[context.tenantId,offerMatch[1]]))[0];
     if(!offer||offer.driver_profile_id!==p.id||offer.status!=="offered"||new Date(offer.expires_at)<=clock()||offer.trip_status!=="dispatching")throw new RuntimeGateError("OFFER_NOT_AVAILABLE");
     const updated=rowsOf(await tx.query("update ride_dispatch_offers set status=$3,responded_at=now() where tenant_id=$1 and id=$2 and status='offered' returning id,status",[context.tenantId,offer.id,body.response==="accept"?"accepted":"declined"]))[0];
     if(body.response==="accept"){
      const trip=rowsOf(await tx.query("update ride_trips set status='accepted',driver_profile_id=$3,vehicle_id=$4,accepted_at=now() where tenant_id=$1 and id=$2 and status='dispatching' returning id,status",[context.tenantId,offer.trip_id,p.id,p.vehicle_id]))[0];
      if(!trip)throw new RuntimeGateError("OFFER_NOT_AVAILABLE");
      await tx.query("update ride_driver_profiles set availability='on_trip' where tenant_id=$1 and id=$2",[context.tenantId,p.id]);
      await appendEvent(tx,context.tenantId,offer.trip_id,p.account_id,"ride.accepted",{offerId:offer.id});
      await tx.query("update ride_dispatch_offers set status='withdrawn' where tenant_id=$1 and trip_id=$2 and id<>$3 and status='offered'",[context.tenantId,offer.trip_id,offer.id]);
     }
     return {status:200,body:updated};
    }));
    await context.audit({outcome:"dispatch_offer_"+body.response,resourceId:offerMatch[1],replayed:outcome.replay});return json({ok:true,offer:outcome.body,replayed:outcome.replay});
   }
   if(request.method==="POST"&&path==="/api/v1/driver/location"){
    const context=await authorizeRuntimeRequest({request,adapters,action:"driver.location",resource:"driver:location",sensitive:true});
    if(!validPoint(body.location)||!Number.isFinite(body.accuracyM)||body.accuracyM<0||body.accuracyM>500||typeof body.recordedAt!=="string"||!Number.isFinite(Date.parse(body.recordedAt))||Math.abs(clock().getTime()-Date.parse(body.recordedAt))>120000)throw new RuntimeGateError("INVALID_RIDE_INPUT");
    const result=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>{
     const p=await driverProfile(tx,context.tenantId,context.subjectId);if(!p)throw new RuntimeGateError("DRIVER_PROFILE_NOT_FOUND");
     await requireCurrentNavProvider({adapters,tenantId:context.tenantId,providerId:p.nav_external_id,now:clock()});if(!driverCompliance(p,clock()))throw new RuntimeGateError("NAV_PROVIDER_NOT_CLEARED");
     const trip=rowsOf(await tx.query("select id from ride_trips where tenant_id=$1 and driver_profile_id=$2 and status in ('accepted','driver_arriving','in_progress')",[context.tenantId,p.id]))[0]??null;
     if(!trip&&p.availability!=="available")throw new RuntimeGateError("DRIVER_NOT_AVAILABLE");
     const inserted=rowsOf(await tx.query("insert into ride_location_updates(tenant_id,driver_profile_id,trip_id,latitude,longitude,accuracy_m,recorded_at) values($1,$2,$3,$4,$5,$6,$7) returning id",[context.tenantId,p.id,trip?.id??null,body.location.lat,body.location.lng,body.accuracyM,body.recordedAt]))[0];
     return {recorded:!!inserted,tripId:trip?.id??null};
    });
    await context.audit({outcome:"driver_location_recorded",tripId:result.tripId});return json({ok:true,...result},202);
   }
   const emergencyMatch=path.match(/^\/api\/v1\/rides\/([0-9a-f-]{36})\/emergency$/i);
   if(request.method==="POST"&&emergencyMatch){
    const context=await authorizeRuntimeRequest({request,adapters,action:"ride.emergency",resource:"ride:"+emergencyMatch[1],sensitive:true});
    if(!["sos","share_trip","call_support","safety_check"].includes(body.actionType)||(body.location&&!validPoint(body.location)))throw new RuntimeGateError("INVALID_RIDE_INPUT");
    const key=requireIdempotency(request);
    const outcome=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>idempotent(tx,context.tenantId,key,{rideId:emergencyMatch[1],actionType:body.actionType,location:body.location??null},async()=>{
     const ride=rowsOf(await tx.query("select t.id,t.passenger_account_id,d.account_id driver_account_id from ride_trips t left join ride_driver_profiles d on d.tenant_id=t.tenant_id and d.id=t.driver_profile_id where t.tenant_id=$1 and t.id=$2 for update",[context.tenantId,emergencyMatch[1]]))[0];
     if(!ride)throw new RuntimeGateError("RIDE_NOT_FOUND");
     const actor=await accountForSubject(tx,context.tenantId,context.subjectId);
     if(!actor||![ride.passenger_account_id,ride.driver_account_id].includes(actor.id))throw new RuntimeGateError("FORTRESS_ACCESS_DENIED");
     const created=rowsOf(await tx.query("insert into ride_emergency_actions(tenant_id,trip_id,reporter_account_id,action_type,location_lat,location_lng) values($1,$2,$3,$4,$5,$6) returning id,status",[context.tenantId,ride.id,actor.id,body.actionType,body.location?.lat??null,body.location?.lng??null]))[0];
     let incidentId=null;
     if(body.actionType==="sos"){
      const incident=rowsOf(await tx.query("insert into ride_safety_incidents(tenant_id,trip_id,reporter_account_id,severity,category,status,description) values($1,$2,$3,'critical','sos','open','SOS requested through IZA RIDE') returning id",[context.tenantId,ride.id,actor.id]))[0];
      incidentId=incident?.id??null;
      if(!incidentId)throw new RuntimeGateError("SAFETY_INCIDENT_RECORD_FAILED");
     }
     return {status:202,body:{actionId:created.id,incidentId,tripId:ride.id,reporterSubject:context.subjectId,status:"received",responseStaffed:false}};
    }));
    let escalationStatus="not_applicable";
    if(outcome.body.incidentId){
     try{
      await adapters.safety.createIncident({tenantId:context.tenantId,incidentId:outcome.body.incidentId,tripId:outcome.body.tripId,reporterSubject:outcome.body.reporterSubject,severity:"critical",category:"sos",actionId:outcome.body.actionId,idempotencyKey:outcome.body.incidentId});
      await adapters.safety.notifyOnCall({tenantId:context.tenantId,incidentId:outcome.body.incidentId,priority:"critical",idempotencyKey:outcome.body.incidentId});
      escalationStatus="submitted_unverified";
     }catch{escalationStatus="pending";}
    }
    await context.audit({outcome:outcome.replay?"emergency_action_replay":"emergency_action_created",resourceId:outcome.body.actionId,actionType:body.actionType,escalationStatus});
    const {reporterSubject,...safeBody}=outcome.body;
    return json({ok:true,...safeBody,escalationStatus,replayed:outcome.replay},outcome.status);
   }
   if(request.method==="GET"&&path==="/api/v1/fleet/compliance"){
    const context=await authorizeRuntimeRequest({request,adapters,action:"fleet.compliance.read",resource:"fleet:compliance",sensitive:true});
    const records=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>{
     const fleet=rowsOf(await tx.query("select f.id,f.status,n.nav_provider_id,n.verification_status,n.agreement_status,n.service_permissions,n.valid_until,n.last_checked_at,a.status account_status,a.identity_status from ride_fleets f join ride_nav_providers n on n.tenant_id=f.tenant_id and n.id=f.nav_provider_id join ride_accounts a on a.tenant_id=n.tenant_id and a.id=n.account_id where f.tenant_id=$1 and a.fortress_subject_id=$2",[context.tenantId,context.subjectId]))[0];
     if(!fleet)throw new RuntimeGateError("FLEET_NOT_FOUND");if(fleet.status!=="active"||fleet.account_status!=="active"||fleet.identity_status!=="verified")throw new RuntimeGateError("FLEET_NOT_CLEARED");await requireCurrentNavProvider({adapters,tenantId:context.tenantId,providerId:fleet.nav_provider_id,now:clock()});
     return rowsOf(await tx.query("select v.id,v.registration_number,v.make,v.model,v.seats,v.verification_status,v.status,v.roadworthy_until,v.insurance_until,v.operating_permit_until from ride_vehicles v join ride_fleets f on f.tenant_id=v.tenant_id and f.id=v.fleet_id where v.tenant_id=$1 and f.id=$2 order by v.registration_number",[context.tenantId,fleet.id]));
    });
    await context.audit({outcome:"fleet_compliance_read",recordCount:records.length});return json({ok:true,records});
   }
   const dispatchMatch=path.match(/^\/api\/v1\/ops\/dispatch\/([0-9a-f-]{36})\/offers$/i);
   if(request.method==="POST"&&dispatchMatch){
    const context=await authorizeRuntimeRequest({request,adapters,action:"dispatch.offers.create",resource:"ride:"+dispatchMatch[1],sensitive:true});
    if(!["owner","dispatcher"].includes(context.role))throw new RuntimeGateError("FORTRESS_ACCESS_DENIED");
    const policy=await adapters.configuration.getDispatchPolicy({tenantId:context.tenantId,service:"iza_ride"});
    if(!policy||!Number.isFinite(policy.maxDistanceKm)||policy.maxDistanceKm<=0||!Number.isSafeInteger(policy.offerTtlSeconds)||policy.offerTtlSeconds<10||policy.offerTtlSeconds>300||!Number.isSafeInteger(policy.maxCandidates)||policy.maxCandidates<1||policy.maxCandidates>20)throw new RuntimeGateError("DISPATCH_POLICY_UNAVAILABLE");
    const created=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>{
     const trip=rowsOf(await tx.query("select id,status,pickup_lat,pickup_lng,seats_required from ride_trips where tenant_id=$1 and id=$2 for update",[context.tenantId,dispatchMatch[1]]))[0];
     if(!trip||!["requested","dispatching"].includes(trip.status))throw new RuntimeGateError("RIDE_NOT_FOUND");
     const rows=rowsOf(await tx.query(`select d.id,d.vehicle_id,d.availability,a.status account_status,a.identity_status,
       d.licence_valid_until,d.professional_permit_until,n.nav_provider_id nav_external_id,
       n.verification_status,n.agreement_status,n.service_permissions,n.valid_until,n.last_checked_at,
       v.status vehicle_status,v.verification_status vehicle_verification,v.seats,
       v.roadworthy_until,v.insurance_until,v.operating_permit_until,
       loc.latitude,loc.longitude
       from ride_driver_profiles d
       join ride_accounts a on a.tenant_id=d.tenant_id and a.id=d.account_id
       join ride_nav_providers n on n.tenant_id=d.tenant_id and n.id=d.nav_provider_id
       join ride_vehicles v on v.tenant_id=d.tenant_id and v.id=d.vehicle_id
       join lateral (select latitude,longitude from ride_location_updates l where l.tenant_id=d.tenant_id and l.driver_profile_id=d.id order by recorded_at desc limit 1) loc on true
       where d.tenant_id=$1 and d.availability='available' and a.status='active' and a.identity_status='verified'
       and not exists (select 1 from ride_trips active where active.tenant_id=d.tenant_id and active.driver_profile_id=d.id and active.status in ('accepted','driver_arriving','in_progress'))`,[context.tenantId]));
     const navFresh=[];
     for(const row of rows){
      try{await requireCurrentNavProvider({adapters,tenantId:context.tenantId,providerId:row.nav_external_id,now:clock()});navFresh.push(row);}catch{}
     }
     const fullyCompliant=navFresh.filter(r=>driverCompliance({account_status:r.account_status,identity_status:r.identity_status,vehicle_id:r.vehicle_id,vehicle_status:r.vehicle_status,vehicle_verification:r.vehicle_verification,licence_valid_until:r.licence_valid_until,professional_permit_until:r.professional_permit_until,roadworthy_until:r.roadworthy_until,insurance_until:r.insurance_until,operating_permit_until:r.operating_permit_until},clock()));
     const candidates=eligibleDispatchCandidates({drivers:fullyCompliant.map(r=>({
      id:r.id,vehicle:{id:r.vehicle_id,seats:r.seats,status:r.vehicle_status,verificationStatus:r.vehicle_verification,roadworthyUntil:r.roadworthy_until,insuranceUntil:r.insurance_until,operatingPermitUntil:r.operating_permit_until},
      nav:{status:r.verification_status,agreementStatus:r.agreement_status,permissions:r.service_permissions,validUntil:r.valid_until,lastCheckedAt:r.last_checked_at},
      accountStatus:r.account_status,availability:r.availability,identityStatus:r.identity_status,
      licenceStatus:"valid",licenceValidUntil:r.licence_valid_until,professionalPermitUntil:r.professional_permit_until,
      location:{lat:Number(r.latitude),lng:Number(r.longitude)}
     })),pickup:{lat:Number(trip.pickup_lat),lng:Number(trip.pickup_lng)},now:clock(),maxDistanceKm:policy.maxDistanceKm,seatsRequired:trip.seats_required??1}).slice(0,policy.maxCandidates);
     await tx.query("update ride_dispatch_offers set status='expired' where tenant_id=$1 and trip_id=$2 and status='offered' and expires_at<=now()",[context.tenantId,trip.id]);
     await tx.query("update ride_trips set status='dispatching' where tenant_id=$1 and id=$2 and status in ('requested','dispatching')",[context.tenantId,trip.id]);
     const expiresAt=new Date(clock().getTime()+policy.offerTtlSeconds*1000).toISOString();
     const offers=[];
     for(const candidate of candidates){
      const inserted=rowsOf(await tx.query("insert into ride_dispatch_offers(tenant_id,trip_id,driver_profile_id,vehicle_id,distance_m,status,expires_at) values($1,$2,$3,$4,$5,'offered',$6) on conflict do nothing returning id,driver_profile_id,expires_at",[context.tenantId,trip.id,candidate.driverId,candidate.vehicleId,Math.round(candidate.distanceKm*1000),expiresAt]))[0];
      if(inserted)offers.push(inserted);
     }
     await appendEvent(tx,context.tenantId,trip.id,null,"dispatch.offers_created",{offerCount:offers.length});
     return offers;
    });
    const notifications=await Promise.allSettled(created.map(offer=>adapters.notifications.send({tenantId:context.tenantId,recipientType:"driver_profile",recipientId:offer.driver_profile_id,event:"iza_ride.dispatch_offer",resourceId:offer.id,expiresAt:offer.expires_at})));
    await context.audit({outcome:"dispatch_offers_created",resourceId:dispatchMatch[1],offerCount:created.length,notificationFailures:notifications.filter(x=>x.status==="rejected").length});
    return json({ok:true,offersCreated:created.length,expiresAt:created[0]?.expires_at??null});
   }
   if(request.method==="GET"&&path==="/api/v1/ops/dispatch"){
    const context=await authorizeRuntimeRequest({request,adapters,action:"dispatch.queue.read",resource:"dispatch:queue",sensitive:true});
    if(!["owner","dispatcher","support"].includes(context.role))throw new RuntimeGateError("FORTRESS_ACCESS_DENIED");
    const queue=await withTenantTransaction(adapters.database,context.tenantId,context.subjectId,async tx=>rowsOf(await tx.query("select t.id,t.status,t.pickup_label,t.dropoff_label,t.requested_at,t.quoted_fare_minor from ride_trips t where t.tenant_id=$1 and t.status in ('requested','dispatching','accepted','driver_arriving','in_progress') order by t.requested_at",[context.tenantId])));
    await context.audit({outcome:"dispatch_queue_read",count:queue.length});return json({ok:true,queue});
   }
   return fail("NOT_FOUND",404);
  }catch(error){const code=String(error?.code??error?.message??"INTERNAL_ERROR").slice(0,120);return fail(code,statusCode(code));}
 };
}
