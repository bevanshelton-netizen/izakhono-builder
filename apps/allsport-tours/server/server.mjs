import http from "node:http";
import crypto from "node:crypto";
import pg from "pg";
import {assertPermission,assertCsrf,requireAllsportPrincipal} from "./fortress.mjs";
import {can,assertOwner,assertGateReviewer} from "./access.mjs";

const {Pool}=pg;
const PORT=Number(process.env.PORT||8080);
const VERSION=process.env.RELEASE_VERSION||"allsport-api-0.1.0";
const MAX_BODY=64*1024;
const pool=process.env.DATABASE_URL?new Pool({
  connectionString:process.env.DATABASE_URL,
  max:Number(process.env.DB_POOL_SIZE||8),
  idleTimeoutMillis:30000,
  connectionTimeoutMillis:5000,
  ...(process.env.DATABASE_SSL==="true"?{ssl:{rejectUnauthorized:true}}:{})
}):null;

function requestId(req){
  const candidate=String(req.headers["x-request-id"]||"");
  return /^[a-zA-Z0-9._:-]{1,80}$/.test(candidate)?candidate:crypto.randomUUID();
}
function send(res,status,body,id){
  res.writeHead(status,{
    "content-type":"application/json; charset=utf-8",
    "cache-control":"no-store",
    "x-content-type-options":"nosniff",
    "referrer-policy":"no-referrer",
    "x-frame-options":"DENY",
    "content-security-policy":"default-src 'none'; frame-ancestors 'none'",
    "x-request-id":id
  });
  res.end(JSON.stringify(body));
}
async function readBody(req){
  if(!String(req.headers["content-type"]||"").toLowerCase().startsWith("application/json"))throw Object.assign(new Error("application_json_required"),{status:415,code:"UNSUPPORTED_MEDIA_TYPE"});
  const chunks=[];let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>MAX_BODY)throw Object.assign(new Error("request_body_too_large"),{status:413,code:"PAYLOAD_TOO_LARGE"});
    chunks.push(chunk);
  }
  if(!size)return {};
  try{
    const value=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(!value||typeof value!=="object"||Array.isArray(value))throw new Error();
    return value;
  }catch{throw Object.assign(new Error("invalid_json_body"),{status:400,code:"INVALID_JSON"});}
}
function cleanText(value,max){
  if(typeof value!=="string")return "";
  return value.trim().replace(/[\u0000-\u001f\u007f]/g,"").slice(0,max);
}
function requirePool(){
  if(!pool)throw Object.assign(new Error("database_not_configured"),{status:503,code:"DATABASE_UNAVAILABLE"});
}
async function authenticate(req,permission){
  requirePool();
  const principal=await requireAllsportPrincipal(req,pool,process.env);
  assertPermission(principal.roles,permission);
  return principal;
}
async function audit(client,{actor,action,entityType,entityId,outcome="SUCCESS",correlationId,metadata={}}){
  await client.query(
    `INSERT INTO audit_events(id,actor_principal_id,action_key,entity_type,entity_id,outcome,correlation_id,redacted_metadata)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
    [crypto.randomUUID(),actor,action,entityType,entityId,outcome,correlationId,JSON.stringify(metadata)]
  );
}
async function overview(){
  const r=await pool.query(`
    SELECT
      (SELECT count(*)::int FROM customer_enquiries WHERE enquiry_state NOT IN ('COMPLETED','DECLINED','EXPIRED','CANCELLED')) AS open_enquiries,
      (SELECT count(*)::int FROM suppliers WHERE lifecycle_state IN ('PROSPECT','CONTACTED','RESPONDED','DOCUMENTS_REQUESTED','UNDER_REVIEW')) AS suppliers_under_review,
      (SELECT count(*)::int FROM suppliers WHERE lifecycle_state IN ('APPROVED','ACTIVE','PERFORMANCE_MONITORING')) AS approved_suppliers,
      (SELECT count(*)::int FROM travel_packages WHERE publication_state='BOOKABLE') AS bookable_packages,
      (SELECT count(*)::int FROM trip_groups WHERE group_state NOT IN ('COMPLETED','CANCELLED')) AS active_groups,
      (SELECT count(*)::int FROM customer_support_cases WHERE case_state NOT IN ('RESOLVED','CLOSED')) AS open_support_cases,
      (SELECT count(*)::int FROM package_release_gates WHERE gate_state='pending') AS pending_release_gates
  `);
  return r.rows[0];
}
async function listSuppliers(url){
  const limit=Math.min(100,Math.max(1,Number(url.searchParams.get("limit")||50)||50));
  const offset=Math.max(0,Number(url.searchParams.get("offset")||0)||0);
  const state=cleanText(url.searchParams.get("state"),32);
  const search=cleanText(url.searchParams.get("q"),100);
  const r=await pool.query(
    `SELECT id,legal_name,trading_name,supplier_type,country_code,lifecycle_state,created_at,updated_at
       FROM suppliers
      WHERE ($1='' OR lifecycle_state=$1)
        AND ($2='' OR legal_name ILIKE '%'||$2||'%' OR COALESCE(trading_name,'') ILIKE '%'||$2||'%')
      ORDER BY updated_at DESC,id
      LIMIT $3 OFFSET $4`,
    [state,search,limit,offset]
  );
  return {items:r.rows,limit,offset};
}
async function createSupplier(req,actor,id){
  const body=await readBody(req);
  const legalName=cleanText(body.legal_name,200);
  const tradingName=cleanText(body.trading_name,200)||null;
  const type=cleanText(body.supplier_type,40).toUpperCase();
  const country=cleanText(body.country_code,2).toUpperCase()||null;
  const website=cleanText(body.website_url,500)||null;
  const types=new Set(["AIRLINE","HOTEL","TICKETING","HOSPITALITY","DMC","GROUND_TRANSPORT","CRUISE","PRIVATE_AVIATION","YACHT_CHARTER","ATTRACTION","RESTAURANT","OTHER"]);
  if(legalName.length<2)throw Object.assign(new Error("legal_name_required"),{status:400,code:"VALIDATION_ERROR"});
  if(!types.has(type))throw Object.assign(new Error("supplier_type_invalid"),{status:400,code:"VALIDATION_ERROR"});
  if(country&&!/^[A-Z]{2}$/.test(country))throw Object.assign(new Error("country_code_must_be_iso_alpha2"),{status:400,code:"VALIDATION_ERROR"});
  if(website){
    let parsed;try{parsed=new URL(website)}catch{throw Object.assign(new Error("website_url_invalid"),{status:400,code:"VALIDATION_ERROR"});}
    if(parsed.protocol!=="https:"||parsed.username||parsed.password)throw Object.assign(new Error("website_url_must_be_https"),{status:400,code:"VALIDATION_ERROR"});
  }
  const client=await pool.connect();
  const supplierId=crypto.randomUUID();
  try{
    await client.query("BEGIN");
    if(country){
      const exists=await client.query("SELECT 1 FROM countries WHERE country_code=$1",[country]);
      if(!exists.rowCount)throw Object.assign(new Error("country_code_not_in_catalogue"),{status:422,code:"REFERENCE_NOT_FOUND"});
    }
    const inserted=await client.query(
      `INSERT INTO suppliers(id,legal_name,trading_name,supplier_type,country_code,website_url,lifecycle_state)
       VALUES($1,$2,$3,$4,$5,$6,'PROSPECT')
       RETURNING id,legal_name,trading_name,supplier_type,country_code,lifecycle_state,created_at`,
      [supplierId,legalName,tradingName,type,country,website]
    );
    await audit(client,{actor:actor.id,action:"supplier.prospect.created",entityType:"supplier",entityId:supplierId,correlationId:id,metadata:{supplier_type:type,country_code:country}});
    await client.query("COMMIT");
    return inserted.rows[0];
  }catch(error){
    await client.query("ROLLBACK").catch(()=>{});
    throw error;
  }finally{client.release();}
}
async function listEvents(url){
  const limit=Math.min(100,Math.max(1,Number(url.searchParams.get("limit")||50)||50));
  const r=await pool.query(
    `SELECT e.id,e.event_name,e.organiser_name,e.starts_at,e.ends_at,e.verification_state,e.publication_state,
            e.source_checked_at,e.official_event_url,s.sport_name,d.city_name,c.country_name
       FROM sporting_events e
       JOIN sports s ON s.id=e.sport_id
       LEFT JOIN destinations d ON d.id=e.destination_id
       LEFT JOIN countries c ON c.country_code=d.country_code
      ORDER BY e.starts_at NULLS LAST,e.event_name
      LIMIT $1`,[limit]
  );
  return {items:r.rows};
}
async function listPackages(url){
  const limit=Math.min(100,Math.max(1,Number(url.searchParams.get("limit")||50)||50));
  const r=await pool.query(
    `SELECT p.id,p.package_code,p.public_name,p.internal_name,p.collection_key,p.publication_state,p.quote_currency,p.quote_valid_until,
            e.event_name,d.city_name,c.country_name,p.updated_at
       FROM travel_packages p
       LEFT JOIN sporting_events e ON e.id=p.event_id
       LEFT JOIN destinations d ON d.id=p.destination_id
       LEFT JOIN countries c ON c.country_code=d.country_code
      ORDER BY p.updated_at DESC,p.package_code
      LIMIT $1`,[limit]
  );
  return {items:r.rows};
}

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function requireUuid(value,name){
  if(typeof value!=="string"||!uuidPattern.test(value))throw Object.assign(new Error(name+"_invalid"),{status:400,code:"VALIDATION_ERROR"});
  return value;
}
async function listApprovals(){
  const r=await pool.query(`
    SELECT * FROM (
      SELECT 'SUPPLIER_EVIDENCE'::text AS item_type,e.id AS item_id,s.legal_name AS entity_label,e.evidence_type AS scope,e.review_state AS state,e.created_at
        FROM supplier_evidence e JOIN suppliers s ON s.id=e.supplier_id WHERE e.review_state='pending'
      UNION ALL
      SELECT 'SUPPLIER_APPROVAL'::text,a.id,s.legal_name,a.service_scope,a.approval_state,a.created_at
        FROM supplier_approvals a JOIN suppliers s ON s.id=a.supplier_id WHERE a.approval_state='PENDING'
      UNION ALL
      SELECT 'TICKET_RIGHTS'::text,t.id,e.event_name,t.rights_scope,t.verification_state,t.created_at
        FROM ticket_rights t JOIN sporting_events e ON e.id=t.event_id WHERE t.verification_state='pending'
      UNION ALL
      SELECT 'PACKAGE_GATE'::text,g.id,p.internal_name,g.gate_key,g.gate_state,p.updated_at
        FROM package_release_gates g JOIN travel_packages p ON p.id=g.package_id WHERE g.gate_state='pending'
    ) queue ORDER BY created_at ASC LIMIT 100
  `);
  return {items:r.rows};
}
async function transitionSupplier(req,actor,requestIdValue,supplierId){
  requireUuid(supplierId,"supplier_id");
  const body=await readBody(req);
  const nextState=cleanText(body.next_state,40).toUpperCase();
  const reason=cleanText(body.reason,500);
  const states=new Set(["CONTACTED","RESPONDED","DOCUMENTS_REQUESTED","UNDER_REVIEW","VERIFIED","APPROVED","ACTIVE","PERFORMANCE_MONITORING","SUSPENDED","REJECTED","EXPIRED"]);
  if(!states.has(nextState)||reason.length<5)throw Object.assign(new Error("valid_next_state_and_reason_required"),{status:400,code:"VALIDATION_ERROR"});
  if(nextState==="VERIFIED")assertPermission(actor.roles,"suppliers:evidence:review");
  else if(["APPROVED","ACTIVE","PERFORMANCE_MONITORING"].includes(nextState))assertOwner(actor.roles);
  else assertPermission(actor.roles,"suppliers:transition");
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const result=await client.query(
      `UPDATE suppliers SET lifecycle_state=$1,lifecycle_change_reason=$2,updated_at=now()
        WHERE id=$3 RETURNING id,legal_name,trading_name,supplier_type,country_code,lifecycle_state,updated_at`,
      [nextState,reason,supplierId]
    );
    if(!result.rowCount)throw Object.assign(new Error("supplier_not_found"),{status:404,code:"NOT_FOUND"});
    await audit(client,{actor:actor.id,action:"supplier.lifecycle.changed",entityType:"supplier",entityId:supplierId,correlationId:requestIdValue,metadata:{next_state:nextState}});
    await client.query("COMMIT");
    return result.rows[0];
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}

async function reviewSupplierEvidence(req,actor,requestIdValue,evidenceId){
  requireUuid(evidenceId,"evidence_id");
  assertPermission(actor.roles,"suppliers:evidence:review");
  const body=await readBody(req);
  const decision=cleanText(body.decision,20).toLowerCase();
  const notes=cleanText(body.review_notes,1000)||null;
  if(!["accepted","rejected"].includes(decision)||(decision==="rejected"&&(!notes||notes.length<5))){
    throw Object.assign(new Error("supplier_evidence_decision_invalid"),{status:400,code:"VALIDATION_ERROR"});
  }
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const r=await client.query(
      `UPDATE supplier_evidence SET review_state=$1,reviewed_by=$2,reviewed_at=now(),review_notes=$3
        WHERE id=$4 AND review_state='pending' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)
        RETURNING id,supplier_id,evidence_type,review_state,expires_at,reviewed_at`,
      [decision,actor.id,notes,evidenceId]
    );
    if(!r.rowCount)throw Object.assign(new Error("pending_current_supplier_evidence_not_found"),{status:409,code:"EVIDENCE_NOT_REVIEWABLE"});
    await audit(client,{actor:actor.id,action:"supplier.evidence.reviewed",entityType:"supplier_evidence",entityId:evidenceId,correlationId:requestIdValue,metadata:{decision}});
    await client.query("COMMIT");return r.rows[0];
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}
async function approveSupplierScope(req,actor,requestIdValue,supplierId){
  requireUuid(supplierId,"supplier_id");assertOwner(actor.roles);
  const body=await readBody(req);
  const evidenceId=requireUuid(body.evidence_id,"evidence_id");
  const serviceScope=cleanText(body.service_scope,120);
  const territory=cleanText(body.territory_country_code,2).toUpperCase()||null;
  const validFrom=cleanText(body.valid_from,10)||null;
  const validUntil=cleanText(body.valid_until,10)||null;
  const restrictions=cleanText(body.restrictions,1000)||null;
  if(serviceScope.length<2|| (territory&&!/^[A-Z]{2}$/.test(territory)) ||
    (validFrom&&!/^\d{4}-\d{2}-\d{2}$/.test(validFrom)) ||
    (validUntil&&!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) ||
    (validFrom&&validUntil&&validUntil<validFrom)){
    throw Object.assign(new Error("supplier_approval_scope_invalid"),{status:400,code:"VALIDATION_ERROR"});
  }
  const client=await pool.connect();const approvalId=crypto.randomUUID();
  try{
    await client.query("BEGIN");
    const supplier=await client.query("SELECT lifecycle_state FROM suppliers WHERE id=$1 FOR UPDATE",[supplierId]);
    if(!supplier.rowCount)throw Object.assign(new Error("supplier_not_found"),{status:404,code:"NOT_FOUND"});
    if(supplier.rows[0].lifecycle_state!=="VERIFIED")throw Object.assign(new Error("supplier_must_be_verified_before_approval"),{status:409,code:"SUPPLIER_NOT_VERIFIED"});
    const evidence=await client.query(
      "SELECT id FROM supplier_evidence WHERE id=$1 AND supplier_id=$2 AND review_state='accepted' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)",
      [evidenceId,supplierId]
    );
    if(!evidence.rowCount)throw Object.assign(new Error("accepted_current_supplier_evidence_required"),{status:409,code:"EVIDENCE_NOT_ACCEPTED"});
    const inserted=await client.query(
      `INSERT INTO supplier_approvals(id,supplier_id,service_scope,territory_country_code,approval_state,evidence_reference,approved_by,approved_at,valid_from,valid_until,restrictions)
       VALUES($1,$2,$3,$4,'APPROVED',$5,$6,now(),$7,$8,$9)
       RETURNING id,supplier_id,service_scope,territory_country_code,approval_state,valid_from,valid_until,approved_at`,
      [approvalId,supplierId,serviceScope,territory,evidenceId,actor.id,validFrom,validUntil,restrictions]
    );
    await audit(client,{actor:actor.id,action:"supplier.scope.approved",entityType:"supplier_approval",entityId:approvalId,correlationId:requestIdValue,metadata:{supplier_id:supplierId,service_scope:serviceScope,territory_country_code:territory,evidence_id:evidenceId}});
    await client.query("COMMIT");return inserted.rows[0];
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}
async function reviewTicketRight(req,actor,requestIdValue,rightId){
  requireUuid(rightId,"ticket_right_id");
  const body=await readBody(req);const decision=cleanText(body.decision,20).toLowerCase();
  if(!["verified","rejected"].includes(decision))throw Object.assign(new Error("decision_must_be_verified_or_rejected"),{status:400,code:"VALIDATION_ERROR"});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const r=await client.query(
      `UPDATE ticket_rights SET verification_state=$1,verified_by=$2,verified_at=now()
        WHERE id=$3 AND verification_state IN ('pending','rejected') RETURNING id,supplier_id,event_id,rights_scope,verification_state,verified_at`,
      [decision,actor.id,rightId]
    );
    if(!r.rowCount)throw Object.assign(new Error("ticket_right_not_found_or_not_reviewable"),{status:404,code:"NOT_FOUND"});
    await audit(client,{actor:actor.id,action:"ticket_rights.reviewed",entityType:"ticket_rights",entityId:rightId,correlationId:requestIdValue,metadata:{decision}});
    await client.query("COMMIT");return r.rows[0];
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}
async function reviewPackageGate(req,actor,requestIdValue,packageId,gateKey){
  requireUuid(packageId,"package_id");
  const gateKeys=new Set(["event_authority","ticket_rights","supplier_availability","travel_components","visa_feasibility","insurance","costing","customer_terms","payment_rails","owner_approval"]);
  if(!gateKeys.has(gateKey))throw Object.assign(new Error("gate_key_invalid"),{status:400,code:"VALIDATION_ERROR"});
  assertGateReviewer(actor.roles,gateKey);
  const body=await readBody(req);
  const state=cleanText(body.gate_state,20).toLowerCase();
  const evidence=cleanText(body.evidence_reference,500)||null;
  const rationale=cleanText(body.rationale,1000)||null;
  if(!["passed","failed","not_applicable","pending"].includes(state))throw Object.assign(new Error("gate_state_invalid"),{status:400,code:"VALIDATION_ERROR"});
  if(state==="passed"&&!evidence)throw Object.assign(new Error("passed_gate_requires_evidence"),{status:400,code:"EVIDENCE_REQUIRED"});
  if(["not_applicable","failed"].includes(state)&&!rationale)throw Object.assign(new Error("gate_decision_requires_rationale"),{status:400,code:"RATIONALE_REQUIRED"});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const r=await client.query(
      `UPDATE package_release_gates g SET gate_state=$1,evidence_reference=$2,reviewer_id=CASE WHEN $1='pending' THEN NULL ELSE $3 END,reviewed_at=CASE WHEN $1='pending' THEN NULL ELSE now() END,rationale=$4
        FROM travel_packages p WHERE g.package_id=$5 AND g.gate_key=$6 AND p.id=g.package_id AND p.publication_state<>'BOOKABLE'
        RETURNING g.id,g.package_id,g.gate_key,g.gate_state,g.evidence_reference,g.reviewer_id,g.reviewed_at,g.rationale`,
      [state,evidence,actor.id,rationale,packageId,gateKey]
    );
    if(!r.rowCount)throw Object.assign(new Error("package_gate_not_found_or_package_bookable"),{status:409,code:"GATE_NOT_REVIEWABLE"});
    await audit(client,{actor:actor.id,action:"package.release_gate.reviewed",entityType:"package_release_gate",entityId:r.rows[0].id,correlationId:requestIdValue,metadata:{package_id:packageId,gate_key:gateKey,gate_state:state,evidence_present:Boolean(evidence)}});
    await client.query("COMMIT");return r.rows[0];
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}
async function releasePackage(req,actor,requestIdValue,packageId){
  requireUuid(packageId,"package_id");assertOwner(actor.roles);
  const body=await readBody(req);const evidence=cleanText(body.evidence_reference,500);
  if(evidence.length<8)throw Object.assign(new Error("owner_release_evidence_required"),{status:400,code:"EVIDENCE_REQUIRED"});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const gate=await client.query(
      `UPDATE package_release_gates SET gate_state='passed',evidence_reference=$1,reviewer_id=$2,reviewed_at=now(),rationale=NULL
        WHERE package_id=$3 AND gate_key='owner_approval' AND gate_state IN ('pending','failed','passed') RETURNING id`,
      [evidence,actor.id,packageId]
    );
    if(!gate.rowCount)throw Object.assign(new Error("owner_approval_gate_missing_or_not_reviewable"),{status:409,code:"OWNER_GATE_NOT_READY"});
    const released=await client.query(
      `UPDATE travel_packages SET publication_state='BOOKABLE',release_approved_by=$1,release_approved_at=now(),bookable_at=now(),updated_at=now()
        WHERE id=$2 AND publication_state='READY_FOR_APPROVAL'
        RETURNING id,package_code,public_name,publication_state,bookable_at`,
      [actor.id,packageId]
    );
    if(!released.rowCount)throw Object.assign(new Error("package_not_ready_for_owner_release"),{status:409,code:"PACKAGE_NOT_READY"});
    await audit(client,{actor:actor.id,action:"package.released.bookable",entityType:"travel_package",entityId:packageId,correlationId:requestIdValue,metadata:{release_evidence_present:true}});
    await client.query("COMMIT");return released.rows[0];
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}
async function withdrawPackage(req,actor,requestIdValue,packageId){
  requireUuid(packageId,"package_id");assertOwner(actor.roles);
  const body=await readBody(req);const reason=cleanText(body.reason,500);
  if(reason.length<5)throw Object.assign(new Error("withdrawal_reason_required"),{status:400,code:"VALIDATION_ERROR"});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const withdrawn=await client.query(
      `UPDATE travel_packages SET publication_state='READY_FOR_APPROVAL',release_approved_by=NULL,release_approved_at=NULL,bookable_at=NULL,updated_at=now()
        WHERE id=$1 AND publication_state='BOOKABLE' RETURNING id,package_code,publication_state`,
      [packageId]
    );
    if(!withdrawn.rowCount)throw Object.assign(new Error("bookable_package_not_found"),{status:404,code:"NOT_FOUND"});
    await client.query(
      `UPDATE package_release_gates SET gate_state='pending',evidence_reference=NULL,reviewer_id=NULL,reviewed_at=NULL,rationale=$2
        WHERE package_id=$1 AND gate_key='owner_approval'`,
      [packageId,reason]
    );
    await audit(client,{actor:actor.id,action:"package.withdrawn.for_review",entityType:"travel_package",entityId:packageId,correlationId:requestIdValue,metadata:{withdrawal_reason_present:true}});
    await client.query("COMMIT");return withdrawn.rows[0];
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}


async function authenticateAny(req,permissions){
  requirePool();
  const principal=await requireAllsportPrincipal(req,pool,process.env);
  if(!permissions.some(permission=>can(principal.roles,permission)))throw Object.assign(new Error("permission_denied"),{status:403,code:"FORBIDDEN"});
  return principal;
}
async function customerEnquiries(principal){
  const r=await pool.query(
    `SELECT e.id,e.enquiry_reference,e.enquiry_state,e.preferred_start,e.preferred_end,e.party_size,
            e.collection_preference,e.created_at,e.updated_at,s.sport_name,ev.event_name,d.city_name,c.country_name
       FROM customer_enquiries e
       LEFT JOIN sports s ON s.id=e.sport_id
       LEFT JOIN sporting_events ev ON ev.id=e.event_id
       LEFT JOIN destinations d ON d.id=e.destination_id
       LEFT JOIN countries c ON c.country_code=d.country_code
      WHERE e.principal_id=$1 ORDER BY e.created_at DESC LIMIT 100`,
    [principal.id]
  );
  return {items:r.rows};
}
async function customerBookings(principal){
  const r=await pool.query(
    `SELECT b.id,b.booking_reference,b.booking_state,b.accepted_at,b.created_at,b.updated_at,
            q.quote_reference,q.customer_total,q.currency_code,p.package_code,p.public_name,
            e.enquiry_reference
       FROM bookings b
       JOIN customer_enquiries e ON e.id=b.enquiry_id
       JOIN customer_quotes q ON q.id=b.quote_id
       LEFT JOIN travel_packages p ON p.id=b.package_id
      WHERE e.principal_id=$1 ORDER BY b.created_at DESC LIMIT 100`,
    [principal.id]
  );
  return {items:r.rows};
}
async function customerItinerary(principal,bookingId){
  requireUuid(bookingId,"booking_id");
  const r=await pool.query(
    `SELECT b.id,b.booking_reference,b.booking_state,q.quote_reference,q.customer_total,q.currency_code,
            p.public_name,p.package_code,
            COALESCE(json_agg(json_build_object('description',ql.description,'quantity',ql.quantity,'line_price',ql.line_price,'currency_code',ql.currency_code)
              ORDER BY ql.created_at) FILTER (WHERE ql.id IS NOT NULL),'[]'::json) AS components
       FROM bookings b
       JOIN customer_enquiries e ON e.id=b.enquiry_id
       JOIN customer_quotes q ON q.id=b.quote_id
       LEFT JOIN travel_packages p ON p.id=b.package_id
       LEFT JOIN quote_lines ql ON ql.quote_id=q.id
      WHERE b.id=$1 AND e.principal_id=$2
      GROUP BY b.id,q.id,p.id`,
    [bookingId,principal.id]
  );
  if(!r.rowCount)throw Object.assign(new Error("booking_not_found"),{status:404,code:"NOT_FOUND"});
  return r.rows[0];
}
async function customerReadiness(principal,bookingId){
  requireUuid(bookingId,"booking_id");
  const access=await pool.query(
    `SELECT b.id FROM bookings b JOIN customer_enquiries e ON e.id=b.enquiry_id
      WHERE b.id=$1 AND e.principal_id=$2`,
    [bookingId,principal.id]
  );
  if(!access.rowCount)throw Object.assign(new Error("booking_not_found"),{status:404,code:"NOT_FOUND"});
  const r=await pool.query(
    `SELECT tp.full_name,tc.item_key,tc.item_state,tc.required,tc.due_at,tc.verified_at
       FROM booking_travellers bt
       JOIN traveller_profiles tp ON tp.id=bt.traveller_id
       LEFT JOIN traveller_checklist_items tc ON tc.booking_id=bt.booking_id AND tc.traveller_id=bt.traveller_id
      WHERE bt.booking_id=$1 AND tc.item_key IS NOT NULL ORDER BY bt.added_at,tc.item_key`,
    [bookingId]
  );
  return {items:r.rows};
}

async function customerGroups(principal){
  const r=await pool.query(
    `SELECT g.id,g.group_reference,g.group_name,g.group_state,g.target_size,
            (g.organiser_principal_id=$1) AS is_organiser,
            (SELECT count(*)::int FROM trip_group_members gm WHERE gm.group_id=g.id AND gm.member_state='JOINED') AS joined_members
       FROM trip_groups g
      WHERE g.organiser_principal_id=$1 OR EXISTS(
        SELECT 1 FROM trip_group_members gm WHERE gm.group_id=g.id AND gm.principal_id=$1 AND gm.member_state='JOINED'
      )
      ORDER BY g.created_at DESC LIMIT 100`,
    [principal.id]
  );
  return {items:r.rows};
}
async function customerConsents(principal){
  const r=await pool.query(
    `SELECT purpose_key,consent_state,privacy_notice_version,recorded_at,withdrawn_at,capture_source
       FROM customer_consents WHERE principal_id=$1 ORDER BY recorded_at DESC`,
    [principal.id]
  );
  return {items:r.rows};
}
async function groupAccess(principal,groupId){
  requireUuid(groupId,"group_id");
  const r=await pool.query(
    `SELECT g.id,g.group_reference,g.group_name,g.target_size,g.group_state,g.created_at,
            (g.organiser_principal_id=$2) AS is_organiser,
            (SELECT gm.member_name FROM trip_group_members gm WHERE gm.group_id=g.id AND gm.principal_id=$2 AND gm.member_state='JOINED' LIMIT 1) AS member_name,
            (SELECT count(*)::int FROM trip_group_members gm WHERE gm.group_id=g.id AND gm.member_state='JOINED') AS joined_members
       FROM trip_groups g
      WHERE g.id=$1 AND (g.organiser_principal_id=$2 OR EXISTS(
        SELECT 1 FROM trip_group_members gm WHERE gm.group_id=g.id AND gm.principal_id=$2 AND gm.member_state='JOINED'
      ))`,
    [groupId,principal.id]
  );
  if(!r.rowCount)throw Object.assign(new Error("group_not_found"),{status:404,code:"NOT_FOUND"});
  return r.rows[0];
}
async function groupContributions(principal,groupId){
  const group=await groupAccess(principal,groupId);
  if(group.is_organiser){
    const r=await pool.query(
      `SELECT entry_type,currency_code,sum(amount)::numeric(18,2) AS total,count(*)::int AS entries
         FROM contribution_ledger WHERE group_id=$1 GROUP BY entry_type,currency_code ORDER BY currency_code,entry_type`,
      [groupId]
    );
    return {view:"GROUP_TOTALS",items:r.rows};
  }
  if(!group.member_name)throw Object.assign(new Error("joined_group_member_required"),{status:403,code:"GROUP_MEMBER_REQUIRED"});
  const r=await pool.query(
    `SELECT entry_type,amount,currency_code,reference_note,created_at
       FROM contribution_ledger WHERE group_id=$1 AND member_name=$2
      ORDER BY created_at DESC LIMIT 100`,
    [groupId,group.member_name]
  );
  return {view:"OWN_CONTRIBUTIONS",items:r.rows};
}
async function groupPaymentSchedule(principal,groupId){
  const group=await groupAccess(principal,groupId);
  const r=await pool.query(
    `SELECT id,milestone_key,description,amount,funded_amount,currency_code,due_at,schedule_state
       FROM travel_payment_schedules WHERE group_id=$1 ORDER BY due_at,milestone_key`,
    [groupId]
  );
  return {group_reference:group.group_reference,items:r.rows};
}




async function listAllSupplierPortalAccess(actor){
  assertOwner(actor.roles);
  const r=await pool.query(
    `SELECT spa.id,spa.supplier_id,s.legal_name,p.display_name,p.email_normalized,spa.access_role,spa.access_state,spa.granted_at,spa.valid_until,spa.revoked_at
       FROM supplier_principal_access spa
       JOIN suppliers s ON s.id=spa.supplier_id
       JOIN app_principals p ON p.id=spa.principal_id
      ORDER BY s.legal_name,spa.granted_at DESC LIMIT 500`
  );
  return {items:r.rows};
}
async function listSupplierPortalAccess(actor,supplierId){
  requireUuid(supplierId,"supplier_id");assertOwner(actor.roles);
  const r=await pool.query(
    `SELECT spa.id,spa.principal_id,p.display_name,p.email_normalized,spa.access_role,spa.access_state,spa.granted_at,spa.valid_until,spa.revoked_at
       FROM supplier_principal_access spa
       JOIN app_principals p ON p.id=spa.principal_id
      WHERE spa.supplier_id=$1 ORDER BY spa.granted_at DESC`,
    [supplierId]
  );
  return {items:r.rows};
}
async function grantSupplierPortalAccess(req,actor,requestIdValue,supplierId){
  requireUuid(supplierId,"supplier_id");assertOwner(actor.roles);
  const body=await readBody(req);
  const principalId=requireUuid(body.principal_id,"principal_id");
  const accessRole=cleanText(body.access_role,30).toUpperCase();
  const roles=new Set(["SUPPLIER_ADMIN","SALES","GROUPS","TICKETING","FINANCE","OPERATIONS","LEGAL","SAFETY","VIEW_ONLY"]);
  const validUntil=cleanText(body.valid_until,10)||null;
  if(!roles.has(accessRole)||(validUntil&&!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)))throw Object.assign(new Error("supplier_access_grant_invalid"),{status:400,code:"VALIDATION_ERROR"});
  const client=await pool.connect();let accessId=crypto.randomUUID();
  try{
    await client.query("BEGIN");
    const supplier=await client.query("SELECT id FROM suppliers WHERE id=$1 AND lifecycle_state='ACTIVE' FOR UPDATE",[supplierId]);
    if(!supplier.rowCount)throw Object.assign(new Error("supplier_must_be_active"),{status:409,code:"SUPPLIER_NOT_ACTIVE"});
    const principal=await client.query(
      `SELECT p.id,p.email_normalized FROM app_principals p
        JOIN principal_roles pr ON pr.principal_id=p.id
        JOIN app_roles r ON r.id=pr.role_id AND r.role_key='SUPPLIER_USER'
       WHERE p.id=$1 AND p.status='active'`,
      [principalId]
    );
    if(!principal.rowCount||!principal.rows[0].email_normalized)throw Object.assign(new Error("active_supplier_user_principal_required"),{status:409,code:"SUPPLIER_USER_NOT_READY"});
    const contact=await client.query(
      `SELECT id FROM supplier_contacts WHERE supplier_id=$1 AND lower(email_normalized)=lower($2) AND active=true AND (principal_id IS NULL OR principal_id=$3) LIMIT 1 FOR UPDATE`,
      [supplierId,principal.rows[0].email_normalized,principalId]
    );
    if(!contact.rowCount)throw Object.assign(new Error("matching_active_supplier_contact_required"),{status:409,code:"SUPPLIER_CONTACT_NOT_MATCHED"});
    const existing=await client.query("SELECT id,supplier_id,access_state FROM supplier_principal_access WHERE principal_id=$1 FOR UPDATE",[principalId]);
    let grant;
    if(existing.rowCount){
      if(existing.rows[0].supplier_id!==supplierId||existing.rows[0].access_state==="ACTIVE")throw Object.assign(new Error("supplier_principal_already_assigned"),{status:409,code:"SUPPLIER_ACCESS_CONFLICT"});
      accessId=existing.rows[0].id;
      grant=await client.query(
        `UPDATE supplier_principal_access SET access_role=$1,access_state='ACTIVE',granted_by=$2,granted_at=now(),valid_until=$3,revoked_by=NULL,revoked_at=NULL
          WHERE id=$4 RETURNING id,supplier_id,principal_id,access_role,access_state,granted_at,valid_until`,
        [accessRole,actor.id,validUntil,accessId]
      );
    }else{
      grant=await client.query(
        `INSERT INTO supplier_principal_access(id,supplier_id,principal_id,access_role,access_state,granted_by,valid_until)
         VALUES($1,$2,$3,$4,'ACTIVE',$5,$6)
         RETURNING id,supplier_id,principal_id,access_role,access_state,granted_at,valid_until`,
        [accessId,supplierId,principalId,accessRole,actor.id,validUntil]
      );
    }
    await client.query("UPDATE supplier_contacts SET principal_id=$1,updated_at=now() WHERE id=$2",[principalId,contact.rows[0].id]);
    await audit(client,{actor:actor.id,action:"supplier.portal_access.granted",entityType:"supplier_principal_access",entityId:accessId,correlationId:requestIdValue,metadata:{supplier_id:supplierId,principal_id:principalId,access_role:accessRole}});
    await client.query("COMMIT");return grant.rows[0];
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}
async function revokeSupplierPortalAccess(req,actor,requestIdValue,accessId){
  requireUuid(accessId,"access_id");assertOwner(actor.roles);
  const body=await readBody(req);const reason=cleanText(body.reason,500);
  if(reason.length<5)throw Object.assign(new Error("revocation_reason_required"),{status:400,code:"VALIDATION_ERROR"});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const r=await client.query(
      `UPDATE supplier_principal_access SET access_state='REVOKED',revoked_by=$1,revoked_at=now()
        WHERE id=$2 AND access_state IN ('ACTIVE','SUSPENDED') RETURNING id,supplier_id,principal_id,access_state,revoked_at`,
      [actor.id,accessId]
    );
    if(!r.rowCount)throw Object.assign(new Error("active_supplier_access_not_found"),{status:404,code:"NOT_FOUND"});
    await audit(client,{actor:actor.id,action:"supplier.portal_access.revoked",entityType:"supplier_principal_access",entityId:accessId,correlationId:requestIdValue,metadata:{supplier_id:r.rows[0].supplier_id,principal_id:r.rows[0].principal_id,reason_present:true}});
    await client.query("COMMIT");return r.rows[0];
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}
async function requireSupplierPrincipal(req){
  requirePool();
  const principal=await requireAllsportPrincipal(req,pool,process.env);
  assertPermission(principal.roles,"supplier:self:read");
  if(!principal.email)throw Object.assign(new Error("supplier_contact_email_required"),{status:403,code:"SUPPLIER_CONTACT_NOT_LINKED"});
  const r=await pool.query(
    `SELECT s.id AS supplier_id,s.legal_name,s.trading_name,s.supplier_type,s.country_code,s.website_url,s.lifecycle_state,
            spa.access_role,sc.id AS contact_id,sc.contact_name,sc.email_normalized
       FROM supplier_principal_access spa
       JOIN suppliers s ON s.id=spa.supplier_id
       JOIN supplier_contacts sc ON sc.supplier_id=s.id AND sc.principal_id=spa.principal_id
      WHERE spa.principal_id=$1 AND spa.access_state='ACTIVE'
        AND (spa.valid_until IS NULL OR spa.valid_until>=CURRENT_DATE)
        AND s.lifecycle_state='ACTIVE' AND sc.active=true
        AND lower(sc.email_normalized)=lower($2)
      LIMIT 1`,
    [principal.id,principal.email]
  );
  if(!r.rowCount)throw Object.assign(new Error("active_supplier_portal_access_not_found"),{status:403,code:"SUPPLIER_ACCESS_DENIED"});
  return {...principal,...r.rows[0]};
}
async function supplierProfile(supplier){
  return {supplier:{id:supplier.supplier_id,legal_name:supplier.legal_name,trading_name:supplier.trading_name,supplier_type:supplier.supplier_type,country_code:supplier.country_code,website_url:supplier.website_url,lifecycle_state:supplier.lifecycle_state,access_role:supplier.access_role,contact_name:supplier.contact_name,contact_email:supplier.email_normalized}};
}
async function supplierEvidence(supplier){
  const r=await pool.query(
    `SELECT id,evidence_type,issued_by,issued_at,expires_at,review_state,reviewed_at,created_at
       FROM supplier_evidence WHERE supplier_id=$1 ORDER BY created_at DESC LIMIT 100`,
    [supplier.supplier_id]
  );
  return {items:r.rows};
}
async function supplierRates(supplier){
  const r=await pool.query(
    `SELECT id,service_code,service_description,rate_basis,currency_code,unit_rate,minimum_quantity,maximum_quantity,
            rate_state,valid_from,valid_until,cancellation_terms,updated_at
       FROM supplier_rate_cards WHERE supplier_id=$1 ORDER BY updated_at DESC LIMIT 100`,
    [supplier.supplier_id]
  );
  return {items:r.rows};
}
async function supplierQuoteRequests(supplier){
  const r=await pool.query(
    `SELECT id,request_reference,service_scope,travel_start,travel_end,party_size,requested_currency,response_deadline,
            request_state,non_sensitive_requirements,created_at,updated_at
       FROM supplier_quote_requests
      WHERE supplier_id=$1 AND request_state IN ('SENT','RESPONDED','UNDER_REVIEW')
      ORDER BY response_deadline NULLS LAST,created_at DESC LIMIT 100`,
    [supplier.supplier_id]
  );
  return {items:r.rows};
}
async function submitSupplierQuoteResponse(req,supplier,requestIdValue){
  if(!["SUPPLIER_ADMIN","SALES","GROUPS","TICKETING","OPERATIONS"].includes(supplier.access_role)){
    throw Object.assign(new Error("supplier_access_role_cannot_submit_quotes"),{status:403,code:"SUPPLIER_ACTION_FORBIDDEN"});
  }
  const body=await readBody(req);
  const requestId=requireUuid(body.request_id,"request_id");
  const availability=cleanText(body.availability_state,20).toUpperCase();
  const currency=cleanText(body.response_currency,3).toUpperCase();
  const validUntil=cleanText(body.valid_until,40)||null;
  const cancellationTerms=cleanText(body.cancellation_terms,2000)||null;
  const paymentTerms=cleanText(body.payment_terms,2000)||null;
  const validAvailability=new Set(["AVAILABLE","LIMITED","ON_REQUEST","UNAVAILABLE"]);
  if(!validAvailability.has(availability)||! /^[A-Z]{3}$/.test(currency)||!Array.isArray(body.lines)||body.lines.length<1||body.lines.length>30){
    throw Object.assign(new Error("quote_response_fields_invalid"),{status:400,code:"VALIDATION_ERROR"});
  }
  let expiry=null;
  if(validUntil){expiry=new Date(validUntil);if(Number.isNaN(expiry.getTime())||expiry.getTime()<=Date.now())throw Object.assign(new Error("valid_until_must_be_future_date"),{status:400,code:"VALIDATION_ERROR"});}
  const lines=body.lines.map(line=>{
    const serviceCode=cleanText(line.service_code,80);
    const description=cleanText(line.description,500);
    const quantity=Number(line.quantity);
    const unitRate=Number(line.unit_rate);
    const lineCurrency=cleanText(line.currency_code,3).toUpperCase();
    if(!serviceCode||!description||!Number.isInteger(quantity)||quantity<1||quantity>10000||!Number.isFinite(unitRate)||unitRate<0||lineCurrency!==currency){
      throw Object.assign(new Error("quote_response_line_invalid"),{status:400,code:"VALIDATION_ERROR"});
    }
    return {serviceCode,description,quantity,unitRate,lineTotal:Math.round(unitRate*quantity*100)/100,currency:lineCurrency,taxIncluded:line.tax_included===true,mandatoryExtra:line.mandatory_extra===true};
  });
  const client=await pool.connect();const responseId=crypto.randomUUID();
  try{
    await client.query("BEGIN");
    const request=await client.query(
      `SELECT id,request_state,response_deadline,requested_currency FROM supplier_quote_requests
        WHERE id=$1 AND supplier_id=$2 FOR UPDATE`,
      [requestId,supplier.supplier_id]
    );
    if(!request.rowCount||request.rows[0].requested_currency!==currency||!["SENT","RESPONDED","UNDER_REVIEW"].includes(request.rows[0].request_state)||
      (request.rows[0].response_deadline&&new Date(request.rows[0].response_deadline).getTime()<Date.now())){
      throw Object.assign(new Error("supplier_quote_request_not_open"),{status:409,code:"QUOTE_REQUEST_CLOSED"});
    }
    const version=await client.query("SELECT COALESCE(MAX(response_version),0)::int+1 AS next_version FROM supplier_quote_responses WHERE request_id=$1",[requestId]);
    await client.query(
      `INSERT INTO supplier_quote_responses(id,request_id,response_version,response_currency,response_state,availability_state,valid_until,cancellation_terms,payment_terms,submitted_by_contact_id)
       VALUES($1,$2,$3,$4,'SUBMITTED',$5,$6,$7,$8,$9)`,
      [responseId,requestId,version.rows[0].next_version,currency,availability,expiry,cancellationTerms,paymentTerms,supplier.contact_id]
    );
    for(const line of lines){
      await client.query(
        `INSERT INTO supplier_quote_response_lines(id,response_id,service_code,description,quantity,unit_rate,line_total,currency_code,tax_included,mandatory_extra)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [crypto.randomUUID(),responseId,line.serviceCode,line.description,line.quantity,line.unitRate,line.lineTotal,line.currency,line.taxIncluded,line.mandatoryExtra]
      );
    }
    await client.query("UPDATE supplier_quote_requests SET request_state='RESPONDED',updated_at=now() WHERE id=$1",[requestId]);
    await audit(client,{actor:supplier.id,action:"supplier.quote_response.submitted",entityType:"supplier_quote_response",entityId:responseId,correlationId:requestIdValue,metadata:{request_id:requestId,line_count:lines.length,availability_state:availability}});
    await client.query("COMMIT");
    return {id:responseId,request_id:requestId,response_version:version.rows[0].next_version,response_state:"SUBMITTED",availability_state:availability,response_currency:currency,valid_until:expiry,submitted_at:new Date().toISOString()};
  }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}
  finally{client.release();}
}

const server=http.createServer(async(req,res)=>{
  const id=requestId(req);
  const url=new URL(req.url||"/","http://allsport.internal");
  try{
    if(req.method==="GET"&&url.pathname==="/health")return send(res,200,{ok:true,service:"allsport-api",version:VERSION},id);
    if(req.method==="GET"&&url.pathname==="/ready"){
      if(!pool||!process.env.FORTRESS_IDENTITY_URL||!process.env.FORTRESS_TENANT_ID||process.env.FORTRESS_AUDIENCE!=="allsport-tours-api"||process.env.FORTRESS_INTEGRATION_ACCEPTED!=="true"||process.env.FORTRESS_MFA_ENFORCED!=="true"||!process.env.APP_PUBLIC_ORIGIN)return send(res,503,{ok:false,status:"not_configured",request_id:id},id);
      try{const ready=await pool.query(`SELECT to_regclass('public.app_principals') IS NOT NULL AS principals,
        to_regclass('public.principal_roles') IS NOT NULL AS grants,
        to_regclass('public.audit_events') IS NOT NULL AS audit,
        to_regclass('public.package_release_gates') IS NOT NULL AS package_gates,
        to_regclass('public.supplier_quote_responses') IS NOT NULL AS supplier_quotes,
        to_regclass('public.customer_consents') IS NOT NULL AS customer,
        to_regclass('public.supplier_principal_access') IS NOT NULL AS supplier_portal`);if(!ready.rows[0].principals||!ready.rows[0].grants||!ready.rows[0].audit||!ready.rows[0].package_gates||!ready.rows[0].supplier_quotes||!ready.rows[0].customer||!ready.rows[0].supplier_portal)return send(res,503,{ok:false,status:"schema_not_ready",request_id:id},id);return send(res,200,{ok:true,status:"ready",version:VERSION},id);}
      catch{return send(res,503,{ok:false,status:"database_unavailable",request_id:id},id);}
    }
    if(!url.pathname.startsWith("/api/v1/"))return send(res,404,{ok:false,error:"not_found",request_id:id},id);
    const mutating=["POST","PATCH","PUT","DELETE"].includes(req.method);
    if(mutating)assertCsrf(req,process.env);
    if(req.method==="GET"&&url.pathname==="/api/v1/me"){
      const principal=await authenticate(req,"dashboard:read");
      return send(res,200,{ok:true,principal:{id:principal.id,display_name:principal.displayName,roles:principal.roles,fortress_role:principal.fortressRole}},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/supplier/profile"){
      const supplier=await requireSupplierPrincipal(req);
      return send(res,200,{ok:true,...await supplierProfile(supplier)},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/supplier/evidence"){
      const supplier=await requireSupplierPrincipal(req);
      return send(res,200,{ok:true,...await supplierEvidence(supplier)},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/supplier/rates"){
      const supplier=await requireSupplierPrincipal(req);
      return send(res,200,{ok:true,...await supplierRates(supplier)},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/supplier/quote-requests"){
      const supplier=await requireSupplierPrincipal(req);
      return send(res,200,{ok:true,...await supplierQuoteRequests(supplier)},id);
    }
    if(req.method==="POST"&&url.pathname==="/api/v1/supplier/quote-responses"){
      const supplier=await requireSupplierPrincipal(req);
      const response=await submitSupplierQuoteResponse(req,supplier,id);
      return send(res,201,{ok:true,response},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/customer/profile"){
      const principal=await authenticate(req,"customer:self:read");
      return send(res,200,{ok:true,profile:{id:principal.id,display_name:principal.displayName,email:principal.email}},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/customer/enquiries"){
      const principal=await authenticate(req,"customer:self:read");
      return send(res,200,{ok:true,...await customerEnquiries(principal)},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/customer/bookings"){
      const principal=await authenticate(req,"customer:self:read");
      return send(res,200,{ok:true,...await customerBookings(principal)},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/customer/groups"){
      const principal=await authenticateAny(req,["group:self:read","customer:self:read"]);
      return send(res,200,{ok:true,...await customerGroups(principal)},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/customer/consents"){
      const principal=await authenticate(req,"customer:self:read");
      return send(res,200,{ok:true,...await customerConsents(principal)},id);
    }
    const customerItineraryMatch=url.pathname.match(/^\/api\/v1\/customer\/bookings\/([0-9a-f-]{36})\/itinerary$/i);
    if(req.method==="GET"&&customerItineraryMatch){
      const principal=await authenticate(req,"customer:self:read");
      return send(res,200,{ok:true,itinerary:await customerItinerary(principal,customerItineraryMatch[1])},id);
    }
    const customerReadinessMatch=url.pathname.match(/^\/api\/v1\/customer\/bookings\/([0-9a-f-]{36})\/readiness$/i);
    if(req.method==="GET"&&customerReadinessMatch){
      const principal=await authenticate(req,"customer:self:read");
      return send(res,200,{ok:true,...await customerReadiness(principal,customerReadinessMatch[1])},id);
    }
    const groupSummaryMatch=url.pathname.match(/^\/api\/v1\/groups\/([0-9a-f-]{36})\/summary$/i);
    if(req.method==="GET"&&groupSummaryMatch){
      const principal=await authenticateAny(req,["group:self:read","customer:self:read"]);
      const group=await groupAccess(principal,groupSummaryMatch[1]);
      return send(res,200,{ok:true,group:{id:group.id,group_reference:group.group_reference,group_name:group.group_name,target_size:group.target_size,group_state:group.group_state,joined_members:group.joined_members,is_organiser:group.is_organiser}},id);
    }
    const groupContributionsMatch=url.pathname.match(/^\/api\/v1\/groups\/([0-9a-f-]{36})\/contributions$/i);
    if(req.method==="GET"&&groupContributionsMatch){
      const principal=await authenticateAny(req,["group:self:read","customer:self:read"]);
      return send(res,200,{ok:true,...await groupContributions(principal,groupContributionsMatch[1])},id);
    }
    const groupScheduleMatch=url.pathname.match(/^\/api\/v1\/groups\/([0-9a-f-]{36})\/payment-schedule$/i);
    if(req.method==="GET"&&groupScheduleMatch){
      const principal=await authenticateAny(req,["group:self:read","customer:self:read"]);
      return send(res,200,{ok:true,...await groupPaymentSchedule(principal,groupScheduleMatch[1])},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/ops/overview"){
      const principal=await authenticate(req,"dashboard:read");
      const metrics=await overview();
      return send(res,200,{ok:true,metrics,activation:{customer_portal:"PENDING_FORTRESS_ACCEPTANCE",supplier_portal:"PENDING_TENANT_ACCEPTANCE",payments:"DISABLED",bookable_inventory:"OWNER_RELEASE_GATED"}},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/ops/suppliers"){
      await authenticate(req,"suppliers:read");
      return send(res,200,{ok:true,...await listSuppliers(url)},id);
    }
    if(req.method==="POST"&&url.pathname==="/api/v1/ops/suppliers"){
      const actor=await authenticate(req,"suppliers:create");
      const supplier=await createSupplier(req,actor,id);
      return send(res,201,{ok:true,supplier},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/ops/events"){
      await authenticate(req,"events:read");
      return send(res,200,{ok:true,...await listEvents(url)},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/ops/packages"){
      await authenticate(req,"packages:read");
      return send(res,200,{ok:true,...await listPackages(url)},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/ops/approvals"){
      await authenticate(req,"approvals:read");
      return send(res,200,{ok:true,...await listApprovals()},id);
    }
    if(req.method==="GET"&&url.pathname==="/api/v1/ops/supplier-portal-access"){
      const actor=await authenticate(req,"suppliers:read");
      return send(res,200,{ok:true,...await listAllSupplierPortalAccess(actor)},id);
    }
    const supplierPortalList=url.pathname.match(/^\/api\/v1\/ops\/suppliers\/([0-9a-f-]{36})\/portal-access$/i);
    if(req.method==="GET"&&supplierPortalList){
      const actor=await authenticate(req,"suppliers:read");
      return send(res,200,{ok:true,...await listSupplierPortalAccess(actor,supplierPortalList[1])},id);
    }
    if(req.method==="POST"&&supplierPortalList){
      const actor=await authenticate(req,"suppliers:read");
      const grant=await grantSupplierPortalAccess(req,actor,id,supplierPortalList[1]);
      return send(res,201,{ok:true,access:grant},id);
    }
    const supplierPortalRevoke=url.pathname.match(/^\/api\/v1\/ops\/supplier-portal-access\/([0-9a-f-]{36})\/revoke$/i);
    if(req.method==="POST"&&supplierPortalRevoke){
      const actor=await authenticate(req,"suppliers:read");
      const access=await revokeSupplierPortalAccess(req,actor,id,supplierPortalRevoke[1]);
      return send(res,200,{ok:true,access},id);
    }
    const supplierTransition=url.pathname.match(/^\/api\/v1\/ops\/suppliers\/([0-9a-f-]{36})\/transition$/i);
    if(req.method==="POST"&&supplierTransition){
      const actor=await authenticate(req,"suppliers:transition");
      const supplier=await transitionSupplier(req,actor,id,supplierTransition[1]);
      return send(res,200,{ok:true,supplier},id);
    }
    const supplierApproval=url.pathname.match(/^\/api\/v1\/ops\/suppliers\/([0-9a-f-]{36})\/approvals$/i);
    if(req.method==="POST"&&supplierApproval){
      const actor=await authenticate(req,"suppliers:read");
      const approval=await approveSupplierScope(req,actor,id,supplierApproval[1]);
      return send(res,201,{ok:true,approval},id);
    }
    const supplierEvidenceReview=url.pathname.match(/^\/api\/v1\/ops\/supplier-evidence\/([0-9a-f-]{36})\/review$/i);
    if(req.method==="POST"&&supplierEvidenceReview){
      const actor=await authenticate(req,"suppliers:evidence:review");
      const evidence=await reviewSupplierEvidence(req,actor,id,supplierEvidenceReview[1]);
      return send(res,200,{ok:true,evidence},id);
    }
    const ticketReview=url.pathname.match(/^\/api\/v1\/ops\/ticket-rights\/([0-9a-f-]{36})\/review$/i);
    if(req.method==="POST"&&ticketReview){
      const actor=await authenticate(req,"ticket-rights:verify");
      const right=await reviewTicketRight(req,actor,id,ticketReview[1]);
      return send(res,200,{ok:true,ticket_right:right},id);
    }
    const packageGate=url.pathname.match(/^\/api\/v1\/ops\/packages\/([0-9a-f-]{36})\/gates\/([a-z_]+)$/i);
    if(req.method==="POST"&&packageGate){
      const actor=await authenticate(req,"packages:gates:write");
      const gate=await reviewPackageGate(req,actor,id,packageGate[1],packageGate[2]);
      return send(res,200,{ok:true,gate},id);
    }
    const packageRelease=url.pathname.match(/^\/api\/v1\/ops\/packages\/([0-9a-f-]{36})\/release$/i);
    if(req.method==="POST"&&packageRelease){
      const actor=await authenticate(req,"packages:read");
      const packageRecord=await releasePackage(req,actor,id,packageRelease[1]);
      return send(res,200,{ok:true,package:packageRecord},id);
    }
    const packageWithdraw=url.pathname.match(/^\/api\/v1\/ops\/packages\/([0-9a-f-]{36})\/withdraw$/i);
    if(req.method==="POST"&&packageWithdraw){
      const actor=await authenticate(req,"packages:read");
      const packageRecord=await withdrawPackage(req,actor,id,packageWithdraw[1]);
      return send(res,200,{ok:true,package:packageRecord},id);
    }
    return send(res,404,{ok:false,error:"not_found",request_id:id},id);
  }catch(error){
    const databaseErrors={"23514":[409,"CONSTRAINT_REJECTED"],"23503":[422,"REFERENCE_NOT_FOUND"],"23505":[409,"CONFLICT"],"22P02":[400,"INVALID_VALUE"],"23502":[400,"VALIDATION_ERROR"]};
    const databaseFailure=databaseErrors[error.code];
    const status=Number(error.status||databaseFailure?.[0]||500);
    const code=error.status?error.code:(databaseFailure?.[1]||(status>=500?"INTERNAL_ERROR":"REQUEST_REJECTED"));
    if(status>=500)process.stderr.write(JSON.stringify({event:"allsport.api.error",request_id:id,code})+"\n");
    return send(res,status,{ok:false,error:code,request_id:id},id);
  }
});
server.requestTimeout=10000;
server.headersTimeout=12000;
server.keepAliveTimeout=5000;
server.listen(PORT,"0.0.0.0",()=>process.stdout.write(JSON.stringify({event:"allsport.api.started",version:VERSION,port:PORT})+"\n"));
const shutdown=async()=>{server.close(()=>{});await pool?.end().catch(()=>{});};
process.on("SIGTERM",shutdown);
process.on("SIGINT",shutdown);
