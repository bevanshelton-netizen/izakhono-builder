import http from "node:http";
import crypto from "node:crypto";
import pg from "pg";
import {assertPermission,assertCsrf,requireAllsportPrincipal} from "./fortress.mjs";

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
const server=http.createServer(async(req,res)=>{
  const id=requestId(req);
  const url=new URL(req.url||"/","http://allsport.internal");
  try{
    if(req.method==="GET"&&url.pathname==="/health")return send(res,200,{ok:true,service:"allsport-api",version:VERSION},id);
    if(req.method==="GET"&&url.pathname==="/ready"){
      if(!pool||!process.env.FORTRESS_IDENTITY_URL||!process.env.FORTRESS_TENANT_ID)return send(res,503,{ok:false,status:"not_configured",request_id:id},id);
      try{const ready=await pool.query("SELECT to_regclass('public.app_principals') IS NOT NULL AS principals, to_regclass('public.principal_roles') IS NOT NULL AS grants, to_regclass('public.audit_events') IS NOT NULL AS audit");if(!ready.rows[0].principals||!ready.rows[0].grants||!ready.rows[0].audit)return send(res,503,{ok:false,status:"schema_not_ready",request_id:id},id);return send(res,200,{ok:true,status:"ready",version:VERSION},id);}
      catch{return send(res,503,{ok:false,status:"database_unavailable",request_id:id},id);}
    }
    if(!url.pathname.startsWith("/api/v1/"))return send(res,404,{ok:false,error:"not_found",request_id:id},id);
    const mutating=["POST","PATCH","PUT","DELETE"].includes(req.method);
    if(mutating)assertCsrf(req,process.env);
    if(req.method==="GET"&&url.pathname==="/api/v1/me"){
      const principal=await authenticate(req,"dashboard:read");
      return send(res,200,{ok:true,principal:{id:principal.id,display_name:principal.displayName,roles:principal.roles,fortress_role:principal.fortressRole}},id);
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
    return send(res,404,{ok:false,error:"not_found",request_id:id},id);
  }catch(error){
    const status=Number(error.status||500);
    const code=error.code|| (status>=500?"INTERNAL_ERROR":"REQUEST_REJECTED");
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
