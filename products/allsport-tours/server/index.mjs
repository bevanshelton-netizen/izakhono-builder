import http from 'node:http';
import pg from 'pg';
import {verifyBearer,requireRole} from './auth.mjs';
import {readJson,sendJson,createRequestId,createRateLimiter} from './http.mjs';
import {SUPPLIER_TRANSITIONS,PACKAGE_TRANSITIONS,canTransition,calculateQuote,assertBookable} from './domain.mjs';

const {Pool}=pg;
const env=process.env;
if(env.NODE_ENV==='production'&&(!env.DATABASE_URL||env.PGSSL!=='true'))throw new Error('Production requires DATABASE_URL and PGSSL=true with certificate verification.');
const pool=new Pool({connectionString:env.DATABASE_URL,ssl:env.PGSSL==='true'?{rejectUnauthorized:true}:undefined,max:10,idleTimeoutMillis:30000,connectionTimeoutMillis:5000});
const allowRate=createRateLimiter({limit:40,windowMs:60000});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const required=(body,fields)=>{const missing=fields.filter(k=>body[k]===undefined||body[k]===null||body[k]==='');if(missing.length)throw Object.assign(new Error('Required fields are missing.'),{status:400,code:'missing_fields',fields:missing});};
async function withPublicTenant(tenantId,fn){
 const client=await pool.connect();
 try{await client.query('BEGIN');await client.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);const result=await fn(client);await client.query('COMMIT');return result;}
 catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
async function withTenant(user,fn){
 const client=await pool.connect();
 try{await client.query('BEGIN');await client.query("SELECT set_config('app.tenant_id',$1,true)",[user.tenantId]);const identity=await client.query('SELECT id,role FROM app_users WHERE tenant_id=$1 AND auth_subject=$2 AND active=true',[user.tenantId,user.subject]);if(!identity.rowCount||identity.rows[0].role!==user.role)throw Object.assign(new Error('User identity or role is not provisioned.'),{status:403,code:'identity_not_provisioned'});user.actorId=identity.rows[0].id;const result=await fn(client);await client.query('COMMIT');return result;}
 catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
function auth(request,roles){
 const user=verifyBearer(request,{publicKey:env.IZAKHONO_AUTH_PUBLIC_KEY,issuer:env.IZAKHONO_AUTH_ISSUER,audience:env.IZAKHONO_AUTH_AUDIENCE});
 requireRole(user,roles);return user;
}
const json=(res,status,data,id)=>sendJson(res,status,data,id);
async function handle(req,res){
 const id=createRequestId(),url=new URL(req.url,'http://localhost');
 try{
  if(!allowRate(req.socket.remoteAddress||'unknown'))return json(res,429,{error:'rate_limited',requestId:id},id);
  if(req.method==='GET'&&url.pathname==='/api/health')return json(res,200,{ok:true,service:'allsport-tours-api',release:'foundation',productionReady:false},id);
  if(req.method==='GET'&&url.pathname==='/api/ready'){await pool.query('SELECT 1');return json(res,200,{ok:true,database:'reachable'},id);}
  if(req.method==='POST'&&url.pathname==='/api/public/enquiries'){
   const body=await readJson(req);required(body,['name','email','sport']);const privacyVersion=String(env.ALLSPORT_PRIVACY_NOTICE_VERSION||'').trim();if(!privacyVersion)throw Object.assign(new Error('The approved privacy notice is not configured.'),{status:503,code:'privacy_notice_unavailable'});if(body.privacy_notice_acknowledged!==true&&body.privacy_notice_acknowledged!=='true')throw Object.assign(new Error('Please acknowledge the privacy notice before submitting.'),{status:400,code:'privacy_acknowledgement_required'});if(!uuid.test(env.ALLSPORT_TENANT_ID||''))throw Object.assign(new Error('Public enquiry tenant is not configured.'),{status:503,code:'public_tenant_unavailable'});
   if(typeof body.name!=='string'||body.name.length>160||typeof body.email!=='string'||body.email.length>254||!/^\S+@\S+\.\S+$/.test(body.email))throw Object.assign(new Error('Invalid enquiry details.'),{status:400,code:'invalid_input'});
   const result=await withPublicTenant(env.ALLSPORT_TENANT_ID,c=>c.query('INSERT INTO public_enquiries (tenant_id,name,email,sport,destination,tier,party_size,message,privacy_notice_version,privacy_acknowledged_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,created_at',[env.ALLSPORT_TENANT_ID,body.name.trim(),body.email.trim().toLowerCase(),String(body.sport).slice(0,80),String(body.destination||'').slice(0,160),String(body.tier||'').slice(0,24),Math.min(1000,Math.max(1,Number.parseInt(body.party_size||'1',10)||1)),String(body.message||'').slice(0,2000),privacyVersion,new Date().toISOString()]));
   return json(res,201,{enquiry:{id:result.rows[0].id,createdAt:result.rows[0].created_at}},id);
  }
  if(req.method==='GET'&&url.pathname==='/api/admin/enquiries'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SALES','READ_ONLY']);const result=await withTenant(user,c=>c.query("SELECT id,name,email,sport,destination,tier,party_size,message,status,created_at FROM public_enquiries WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 200",[user.tenantId]));
   return json(res,200,{enquiries:result.rows},id);
  }
  if(req.method==='GET'&&url.pathname==='/api/admin/suppliers'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SUPPLIER_MANAGER','READ_ONLY']);
   const result=await withTenant(user,c=>c.query('SELECT id,legal_name,trading_name,category,country_code,status,created_at FROM suppliers WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 200',[user.tenantId]));
   return json(res,200,{suppliers:result.rows},id);
  }
  if(req.method==='POST'&&url.pathname==='/api/admin/suppliers'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SUPPLIER_MANAGER']);const body=await readJson(req);required(body,['legal_name','category']);
   const result=await withTenant(user,c=>c.query("INSERT INTO suppliers(tenant_id,legal_name,trading_name,category,country_code,status) VALUES($1,$2,$3,$4,$5,'PROSPECT') RETURNING id,status",[user.tenantId,String(body.legal_name).slice(0,200),String(body.trading_name||'').slice(0,200),String(body.category).slice(0,80),String(body.country_code||'').slice(0,2)]));
   return json(res,201,{supplier:result.rows[0]},id);
  }
  const supplierMatch=url.pathname.match(/^\/api\/admin\/suppliers\/([0-9a-f-]+)\/transition$/i);
  if(req.method==='POST'&&supplierMatch){
   const user=auth(req,['OWNER','ADMIN','SUPPLIER_MANAGER']);if(!uuid.test(supplierMatch[1]))throw Object.assign(new Error('Invalid supplier id.'),{status:400,code:'invalid_id'});
   const body=await readJson(req);required(body,['to']);const result=await withTenant(user,async c=>{
    const current=await c.query('SELECT status FROM suppliers WHERE id=$1 AND tenant_id=$2 FOR UPDATE',[supplierMatch[1],user.tenantId]);if(!current.rowCount)throw Object.assign(new Error('Supplier not found.'),{status:404,code:'not_found'});
    if(!canTransition(SUPPLIER_TRANSITIONS,current.rows[0].status,body.to))throw Object.assign(new Error('Supplier status transition is not permitted.'),{status:409,code:'invalid_transition'});
    if(body.to==='APPROVED'){const ev=await c.query("SELECT count(*)::int AS n FROM supplier_evidence WHERE supplier_id=$1 AND verified_at IS NOT NULL AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)",[supplierMatch[1]]);if(ev.rows[0].n<1)throw Object.assign(new Error('Verified current supplier evidence is required.'),{status:409,code:'evidence_required'});}
    return c.query('UPDATE suppliers SET status=$1,approved_by=CASE WHEN $1=\'APPROVED\' THEN $2 ELSE approved_by END,approved_at=CASE WHEN $1=\'APPROVED\' THEN now() ELSE approved_at END,updated_at=now() WHERE id=$3 RETURNING id,status',[body.to, user.actorId, supplierMatch[1]]);
   });return json(res,200,{supplier:result.rows[0]},id);
  }
  const evidenceMatch=url.pathname.match(/^\/api\/admin\/suppliers\/([0-9a-f-]+)\/evidence$/i);
  if(req.method==='POST'&&evidenceMatch){
   const user=auth(req,['OWNER','ADMIN','SUPPLIER_MANAGER']);if(!uuid.test(evidenceMatch[1]))throw Object.assign(new Error('Invalid supplier id.'),{status:400,code:'invalid_id'});
   const body=await readJson(req);required(body,['evidence_type','storage_key']);
   if(!/^[a-zA-Z0-9/_-]{8,500}$/.test(body.storage_key)||body.storage_key.includes('..'))throw Object.assign(new Error('Invalid private storage reference.'),{status:400,code:'invalid_storage_key'});
   const result=await withTenant(user,async c=>{
    const supplier=await c.query('SELECT id FROM suppliers WHERE id=$1 AND tenant_id=$2',[evidenceMatch[1],user.tenantId]);if(!supplier.rowCount)throw Object.assign(new Error('Supplier not found.'),{status:404,code:'not_found'});
    return c.query('INSERT INTO supplier_evidence(supplier_id,evidence_type,storage_key,issuer,issued_at,expires_at,checksum_sha256) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,evidence_type,expires_at,verified_at',[evidenceMatch[1],String(body.evidence_type).slice(0,80),body.storage_key,String(body.issuer||'').slice(0,160),body.issued_at||null,body.expires_at||null,body.checksum_sha256||null]);
   });return json(res,201,{evidence:result.rows[0]},id);
  }
  const verifyEvidenceMatch=url.pathname.match(/^\/api\/admin\/suppliers\/([0-9a-f-]+)\/evidence\/([0-9a-f-]+)\/verify$/i);
  if(req.method==='POST'&&verifyEvidenceMatch){
   const user=auth(req,['OWNER','ADMIN']);if(!uuid.test(verifyEvidenceMatch[1])||!uuid.test(verifyEvidenceMatch[2]))throw Object.assign(new Error('Invalid evidence reference.'),{status:400,code:'invalid_id'});
   const result=await withTenant(user,async c=>{
    const check=await c.query('SELECT se.id FROM supplier_evidence se JOIN suppliers s ON s.id=se.supplier_id WHERE se.id=$1 AND se.supplier_id=$2 AND s.tenant_id=$3 AND (se.expires_at IS NULL OR se.expires_at>=CURRENT_DATE)',[verifyEvidenceMatch[2],verifyEvidenceMatch[1],user.tenantId]);
    if(!check.rowCount)throw Object.assign(new Error('Current evidence not found.'),{status:404,code:'not_found'});
    return c.query('UPDATE supplier_evidence SET verified_by=$1,verified_at=now() WHERE id=$2 RETURNING id,verified_at',[user.actorId,verifyEvidenceMatch[2]]);
   });return json(res,200,{evidence:result.rows[0]},id);
  }
  const termsMatch=url.pathname.match(/^\/api\/admin\/suppliers\/([0-9a-f-]+)\/terms$/i);
  if(req.method==='POST'&&termsMatch){
   const user=auth(req,['OWNER','ADMIN','SUPPLIER_MANAGER']);if(!uuid.test(termsMatch[1]))throw Object.assign(new Error('Invalid supplier id.'),{status:400,code:'invalid_id'});
   const body=await readJson(req);required(body,['product_scope','resale_rights']);
   const approved=body.approve===true&&user.role==='OWNER';
   if(body.approve===true&&!approved)throw Object.assign(new Error('Only the owner can approve supplier terms.'),{status:403,code:'owner_approval_required'});
   if(!['UNCONFIRMED','NO_RESALE','RESALE_ALLOWED','INCLUDED_IN_PACKAGE'].includes(body.resale_rights))throw Object.assign(new Error('Invalid resale-rights status.'),{status:400,code:'invalid_resale_rights'});
   const result=await withTenant(user,async c=>{
    const supplier=await c.query('SELECT id FROM suppliers WHERE id=$1 AND tenant_id=$2',[termsMatch[1],user.tenantId]);if(!supplier.rowCount)throw Object.assign(new Error('Supplier not found.'),{status:404,code:'not_found'});
    if(approved){const ev=await c.query('SELECT id FROM supplier_evidence WHERE id=$1 AND supplier_id=$2 AND verified_at IS NOT NULL',[body.contract_evidence_id,termsMatch[1]]);if(!ev.rowCount)throw Object.assign(new Error('Verified contract evidence is required.'),{status:409,code:'contract_evidence_required'});}
    return c.query('INSERT INTO supplier_terms(supplier_id,product_scope,commission_percent,net_rate_allowed,resale_rights,territory,minimum_volume,deposit_required,payment_terms,cancellation_terms,contract_evidence_id,valid_from,valid_to,approved) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id,approved,resale_rights',[termsMatch[1],String(body.product_scope).slice(0,160),body.commission_percent??null,!!body.net_rate_allowed,body.resale_rights,String(body.territory||'').slice(0,160),body.minimum_volume??null,!!body.deposit_required,String(body.payment_terms||'').slice(0,1000),String(body.cancellation_terms||'').slice(0,1000),body.contract_evidence_id||null,body.valid_from||null,body.valid_to||null,approved]);
   });return json(res,201,{terms:result.rows[0]},id);
  }
  if(req.method==='GET'&&url.pathname==='/api/public/events'){
   const result=await pool.query("SELECT id,name,sport,venue,city,country_code,starts_at,ends_at,official_url FROM events WHERE starts_at IS NULL OR starts_at>=now()-interval '1 day' ORDER BY starts_at NULLS LAST LIMIT 100");
   return json(res,200,{events:result.rows},id);
  }
  if(req.method==='GET'&&url.pathname==='/api/public/packages'){
   const result=await pool.query("SELECT p.id,p.name,p.tier,p.destination_city,p.destination_country,p.duration_days,p.public_summary,e.name AS event_name,e.sport,q.currency,q.sell_price_minor FROM packages p LEFT JOIN events e ON e.id=p.event_id JOIN LATERAL (SELECT currency,sell_price_minor FROM package_quotes WHERE package_id=p.id AND approved_at IS NOT NULL AND (valid_until IS NULL OR valid_until>=now()) ORDER BY created_at DESC LIMIT 1) q ON true WHERE p.status='BOOKABLE' AND p.bookable_at<=now() ORDER BY p.created_at DESC LIMIT 100");
   return json(res,200,{packages:result.rows},id);
  }
  if(req.method==='POST'&&url.pathname==='/api/admin/events'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS']);const body=await readJson(req);required(body,['name','sport']);
   const result=await withTenant(user,c=>c.query('INSERT INTO events(tenant_id,name,sport,organiser,venue,city,country_code,starts_at,ends_at,official_url) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,name,sport,ticket_authority_status',[user.tenantId,String(body.name).slice(0,200),String(body.sport).slice(0,80),String(body.organiser||'').slice(0,200),String(body.venue||'').slice(0,200),String(body.city||'').slice(0,120),String(body.country_code||'').slice(0,2),body.starts_at||null,body.ends_at||null,String(body.official_url||'').slice(0,500)]));
   return json(res,201,{event:result.rows[0]},id);
  }
  if(req.method==='POST'&&url.pathname==='/api/admin/customers'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SALES']);const body=await readJson(req);required(body,['full_name','email']);
   if(!/^\\S+@\\S+\\.\\S+$/.test(body.email)||String(body.email).length>254)throw Object.assign(new Error('Invalid customer email.'),{status:400,code:'invalid_input'});
   const result=await withTenant(user,c=>c.query('INSERT INTO customers(tenant_id,full_name,email,phone,country_code,preferred_currency,privacy_notice_version) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(tenant_id,email) DO UPDATE SET full_name=EXCLUDED.full_name,phone=COALESCE(EXCLUDED.phone,customers.phone) RETURNING id,full_name,email',[user.tenantId,String(body.full_name).slice(0,200),body.email.trim().toLowerCase(),String(body.phone||'').slice(0,40),String(body.country_code||'').slice(0,2),String(body.preferred_currency||'ZAR').slice(0,3),String(body.privacy_notice_version||'').slice(0,40)]));
   return json(res,201,{customer:result.rows[0]},id);
  }
  if(req.method==='POST'&&url.pathname==='/api/admin/bookings'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SALES']);const body=await readJson(req);required(body,['package_id','customer_id','party_size']);
   if(!uuid.test(body.package_id)||!uuid.test(body.customer_id)||!Number.isSafeInteger(body.party_size)||body.party_size<1||body.party_size>1000)throw Object.assign(new Error('Invalid booking details.'),{status:400,code:'invalid_input'});
   const result=await withTenant(user,async c=>{
    const customer=await c.query('SELECT id FROM customers WHERE id=$1 AND tenant_id=$2',[body.customer_id,user.tenantId]);if(!customer.rowCount)throw Object.assign(new Error('Customer not found.'),{status:404,code:'customer_not_found'});
    const pack=await c.query("SELECT p.id,p.status,q.currency,q.sell_price_minor FROM packages p JOIN LATERAL (SELECT currency,sell_price_minor FROM package_quotes WHERE package_id=p.id AND approved_at IS NOT NULL AND (valid_until IS NULL OR valid_until>=now()) ORDER BY created_at DESC LIMIT 1) q ON true WHERE p.id=$1 AND p.tenant_id=$2 FOR UPDATE OF p",[body.package_id,user.tenantId]);
    if(!pack.rowCount||pack.rows[0].status!=='BOOKABLE')throw Object.assign(new Error('Only a currently bookable package can be reserved.'),{status:409,code:'package_not_bookable'});
    const total=Number(pack.rows[0].sell_price_minor)*body.party_size;if(!Number.isSafeInteger(total))throw Object.assign(new Error('Booking total exceeds supported amount range.'),{status:400,code:'amount_overflow'});
    return c.query("INSERT INTO bookings(tenant_id,package_id,customer_id,status,party_size,currency,total_minor) VALUES($1,$2,$3,'AWAITING_CUSTOMER',$4,$5,$6) RETURNING id,status,party_size,currency,total_minor",[user.tenantId,body.package_id,body.customer_id,body.party_size,pack.rows[0].currency,total]);
   });return json(res,201,{booking:result.rows[0],paymentRequired:false},id);
  }
  if(req.method==='GET'&&url.pathname==='/api/admin/bookings'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SALES','FINANCE','READ_ONLY']);
   const result=await withTenant(user,c=>c.query('SELECT b.id,b.status,b.party_size,b.currency,b.total_minor,b.created_at,c.full_name AS customer_name,p.name AS package_name FROM bookings b JOIN customers c ON c.id=b.customer_id JOIN packages p ON p.id=b.package_id WHERE b.tenant_id=$1 ORDER BY b.created_at DESC LIMIT 200',[user.tenantId]));
   return json(res,200,{bookings:result.rows},id);
  }
  if(req.method==='POST'&&url.pathname==='/api/admin/packages'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SALES']);const body=await readJson(req);required(body,['name','tier']);
   const result=await withTenant(user,c=>c.query('INSERT INTO packages(tenant_id,name,tier,destination_city,destination_country,public_summary,status) VALUES($1,$2,$3,$4,$5,$6,\'DRAFT\') RETURNING id,status',[user.tenantId,String(body.name).slice(0,200),body.tier,String(body.destination_city||'').slice(0,100),String(body.destination_country||'').slice(0,2),String(body.public_summary||'').slice(0,2000)]));
   return json(res,201,{package:result.rows[0]},id);
  }
  const componentMatch=url.pathname.match(/^\/api\/admin\/packages\/([0-9a-f-]+)\/components$/i);
  if(req.method==='POST'&&componentMatch){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS']);if(!uuid.test(componentMatch[1]))throw Object.assign(new Error('Invalid package id.'),{status:400,code:'invalid_id'});
   const body=await readJson(req);required(body,['supplier_id','component_type','description','currency','unit_cost_minor']);
   if(!uuid.test(body.supplier_id)||!Number.isSafeInteger(body.unit_cost_minor)||body.unit_cost_minor<0)throw Object.assign(new Error('Invalid component values.'),{status:400,code:'invalid_input'});
   const result=await withTenant(user,async c=>{
    const p=await c.query('SELECT id FROM packages WHERE id=$1 AND tenant_id=$2',[componentMatch[1],user.tenantId]);if(!p.rowCount)throw Object.assign(new Error('Package not found.'),{status:404,code:'not_found'});
    const supplier=await c.query("SELECT id FROM suppliers WHERE id=$1 AND tenant_id=$2 AND status IN ('APPROVED','ACTIVE','PERFORMANCE_MONITORING')",[body.supplier_id,user.tenantId]);if(!supplier.rowCount)throw Object.assign(new Error('Supplier must be approved before use.'),{status:409,code:'supplier_not_approved'});
    return c.query('INSERT INTO package_components(package_id,supplier_id,component_type,description,quantity,currency,unit_cost_minor,due_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',[componentMatch[1],body.supplier_id,String(body.component_type).slice(0,80),String(body.description).slice(0,500),Number(body.quantity||1),String(body.currency).toUpperCase().slice(0,3),body.unit_cost_minor,body.due_at||null]);
   });return json(res,201,{component:result.rows[0]},id);
  }
  const componentVerifyMatch=url.pathname.match(/^\/api\/admin\/packages\/([0-9a-f-]+)\/components\/([0-9a-f-]+)\/verify$/i);
  if(req.method==='POST'&&componentVerifyMatch){
   const user=auth(req,['OWNER']);if(!uuid.test(componentVerifyMatch[1])||!uuid.test(componentVerifyMatch[2]))throw Object.assign(new Error('Invalid component reference.'),{status:400,code:'invalid_id'});
   const body=await readJson(req);required(body,['rightsEvidenceRef','inventoryEvidenceRef']);
   const result=await withTenant(user,async c=>{
    const check=await c.query('SELECT pc.id FROM package_components pc JOIN packages p ON p.id=pc.package_id WHERE pc.id=$1 AND pc.package_id=$2 AND p.tenant_id=$3',[componentVerifyMatch[2],componentVerifyMatch[1],user.tenantId]);
    if(!check.rowCount)throw Object.assign(new Error('Package component not found.'),{status:404,code:'not_found'});
    return c.query('UPDATE package_components SET rights_verified=true,inventory_confirmed=true,rights_evidence_ref=$1,inventory_evidence_ref=$2,verified_by=$3,verified_at=now() WHERE id=$4 RETURNING id,rights_verified,inventory_confirmed,verified_at',[String(body.rightsEvidenceRef).slice(0,500),String(body.inventoryEvidenceRef).slice(0,500),user.actorId,componentVerifyMatch[2]]);
   });return json(res,200,{component:result.rows[0]},id);
  }
  const quoteMatch=url.pathname.match(/^\/api\/admin\/packages\/([0-9a-f-]+)\/quotes$/i);
  if(req.method==='POST'&&quoteMatch){
   const user=auth(req,['OWNER','ADMIN','FINANCE']);if(!uuid.test(quoteMatch[1]))throw Object.assign(new Error('Invalid package id.'),{status:400,code:'invalid_id'});
   const body=await readJson(req);required(body,['supplierCostMinor','sellPriceMinor','currency']);
   const calc=calculateQuote({supplierCostMinor:body.supplierCostMinor,taxesFeesMinor:body.taxesFeesMinor||0,paymentCostMinor:body.paymentCostMinor||0,riskReserveMinor:body.riskReserveMinor||0,sellPriceMinor:body.sellPriceMinor});
   if(!/^[A-Z]{3}$/.test(String(body.currency).toUpperCase()))throw Object.assign(new Error('Currency must be a three-letter ISO code.'),{status:400,code:'invalid_currency'});
   const approve=body.approve===true&&user.role==='OWNER';
   if(body.approve===true&&!approve)throw Object.assign(new Error('Only the owner can approve a package quote.'),{status:403,code:'owner_approval_required'});
   if(approve&&calc.grossMarginPercent<20)throw Object.assign(new Error('Quote is below the ordinary 20% gross-margin gate.'),{status:409,code:'margin_gate_failed'});
   const result=await withTenant(user,async c=>{
    const p=await c.query('SELECT id FROM packages WHERE id=$1 AND tenant_id=$2',[quoteMatch[1],user.tenantId]);if(!p.rowCount)throw Object.assign(new Error('Package not found.'),{status:404,code:'not_found'});
    return c.query('INSERT INTO package_quotes(package_id,currency,supplier_cost_minor,taxes_fees_minor,payment_cost_minor,risk_reserve_minor,sell_price_minor,gross_margin_percent,contribution_minor,approved_by,approved_at,valid_until) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $10::uuid IS NULL THEN NULL ELSE now() END,$11) RETURNING id,gross_margin_percent,contribution_minor,approved_at',[quoteMatch[1],String(body.currency).toUpperCase(),body.supplierCostMinor,body.taxesFeesMinor||0,body.paymentCostMinor||0,body.riskReserveMinor||0,body.sellPriceMinor,calc.grossMarginPercent,calc.contributionMinor,approve?user.actorId:null,body.validUntil||null]);
   });return json(res,201,{quote:result.rows[0]},id);
  }
  const readinessMatch=url.pathname.match(/^\/api\/admin\/packages\/([0-9a-f-]+)\/readiness$/i);
  if(req.method==='POST'&&readinessMatch){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS']);if(!uuid.test(readinessMatch[1]))throw Object.assign(new Error('Invalid package id.'),{status:400,code:'invalid_id'});
   const body=await readJson(req);required(body,['ticketAuthorityVerified','visaFeasibilityChecked','customerTermsReady','evidence']);
   if(user.role!=='OWNER')throw Object.assign(new Error('Owner approval is required to certify package readiness.'),{status:403,code:'owner_approval_required'});
   const e=body.evidence;if(!e||typeof e!=='object'||(body.ticketAuthorityVerified&&!e.ticketAuthorityRef)||(body.visaFeasibilityChecked&&!e.visaFeasibilityRef)||(body.customerTermsReady&&!e.customerTermsRef))throw Object.assign(new Error('Evidence references are required for every readiness assertion.'),{status:400,code:'readiness_evidence_required'});
   const result=await withTenant(user,c=>c.query('UPDATE packages SET ticket_authority_verified=$1,visa_feasibility_checked=$2,customer_terms_ready=$3,readiness_evidence=$4::jsonb,readiness_checked_at=now(),updated_at=now() WHERE id=$5 AND tenant_id=$6 RETURNING id,ticket_authority_verified,visa_feasibility_checked,customer_terms_ready,readiness_checked_at',[!!body.ticketAuthorityVerified,!!body.visaFeasibilityChecked,!!body.customerTermsReady,JSON.stringify(e),readinessMatch[1],user.tenantId]));
   if(!result.rowCount)throw Object.assign(new Error('Package not found.'),{status:404,code:'not_found'});
   return json(res,200,{readiness:result.rows[0]},id);
  }
  const packageMatch=url.pathname.match(/^\/api\/admin\/packages\/([0-9a-f-]+)\/transition$/i);
  if(req.method==='POST'&&packageMatch){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS']);if(!uuid.test(packageMatch[1]))throw Object.assign(new Error('Invalid package id.'),{status:400,code:'invalid_id'});
   const body=await readJson(req);required(body,['to']);const result=await withTenant(user,async c=>{
    const current=await c.query('SELECT status FROM packages WHERE id=$1 AND tenant_id=$2 FOR UPDATE',[packageMatch[1],user.tenantId]);if(!current.rowCount)throw Object.assign(new Error('Package not found.'),{status:404,code:'not_found'});
    if(!canTransition(PACKAGE_TRANSITIONS,current.rows[0].status,body.to))throw Object.assign(new Error('Package status transition is not permitted.'),{status:409,code:'invalid_transition'});
    if(body.to==='BOOKABLE'){
     const q=await c.query("SELECT p.visa_feasibility_checked,p.customer_terms_ready,p.ticket_authority_verified,q.gross_margin_percent,q.approved_at,(SELECT count(*) FROM package_components pc WHERE pc.package_id=p.id) AS components,(SELECT count(*) FROM package_components pc JOIN suppliers s ON s.id=pc.supplier_id WHERE pc.package_id=p.id AND s.status IN ('APPROVED','ACTIVE','PERFORMANCE_MONITORING') AND pc.rights_verified AND pc.inventory_confirmed AND EXISTS(SELECT 1 FROM supplier_terms st WHERE st.supplier_id=s.id AND st.approved AND st.resale_rights IN ('RESALE_ALLOWED','INCLUDED_IN_PACKAGE') AND (st.valid_from IS NULL OR st.valid_from<=CURRENT_DATE) AND (st.valid_to IS NULL OR st.valid_to>=CURRENT_DATE))) AS verified_components FROM packages p LEFT JOIN package_quotes q ON q.package_id=p.id WHERE p.id=$1 ORDER BY q.created_at DESC LIMIT 1",[packageMatch[1]]);
     const row=q.rows[0];const gate=assertBookable({ownerApproved:user.role==='OWNER',currentQuote:!!row?.approved_at,ticketRightsVerified:!!row?.ticket_authority_verified&&Number(row?.components||0)>0&&Number(row?.verified_components||0)===Number(row?.components||0),inventoryConfirmed:Number(row?.components||0)>0&&Number(row?.verified_components||0)===Number(row?.components||0),allSuppliersActive:Number(row?.components||0)>0&&Number(row?.verified_components||0)===Number(row?.components||0),visaFeasibilityChecked:!!row?.visa_feasibility_checked,customerTermsReady:!!row?.customer_terms_ready,grossMarginPercent:Number(row?.gross_margin_percent||0),minimumMarginPercent:20});
     if(!gate.ok)throw Object.assign(new Error('Package has not passed the bookability gate.'),{status:409,code:'bookability_gate_failed',missing:gate.missing});
    }
    return c.query('UPDATE packages SET status=$1,approved_by=CASE WHEN $1=\'BOOKABLE\' THEN $2 ELSE approved_by END,approved_at=CASE WHEN $1=\'BOOKABLE\' THEN now() ELSE approved_at END,bookable_at=CASE WHEN $1=\'BOOKABLE\' THEN now() ELSE bookable_at END,updated_at=now() WHERE id=$3 RETURNING id,status',[body.to,user.actorId,packageMatch[1]]);
   });return json(res,200,{package:result.rows[0]},id);
  }
  if(req.method==='POST'&&url.pathname==='/api/admin/groups'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SALES']);const body=await readJson(req);required(body,['name']);
   const result=await withTenant(user,async c=>{if(body.organiser_customer_id){const customer=await c.query('SELECT id FROM customers WHERE id=$1 AND tenant_id=$2',[body.organiser_customer_id,user.tenantId]);if(!customer.rowCount)throw Object.assign(new Error('Group organiser not found.'),{status:404,code:'customer_not_found'});}return c.query('INSERT INTO travel_groups(tenant_id,name,organiser_customer_id,target_size) VALUES($1,$2,$3,$4) RETURNING id,name,target_size',[user.tenantId,String(body.name).slice(0,160),body.organiser_customer_id||null,body.target_size||null]);});
   return json(res,201,{group:result.rows[0]},id);
  }
  const contributionMatch=url.pathname.match(/^\/api\/admin\/bookings\/([0-9a-f-]+)\/contributions$/i);
  if(req.method==='POST'&&contributionMatch){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','FINANCE']);if(!uuid.test(contributionMatch[1]))throw Object.assign(new Error('Invalid booking id.'),{status:400,code:'invalid_id'});
   const body=await readJson(req);required(body,['contributor_name','amount_due_minor']);
   if(!Number.isSafeInteger(body.amount_due_minor)||body.amount_due_minor<=0)throw Object.assign(new Error('Contribution must be a positive integer minor-unit amount.'),{status:400,code:'invalid_amount'});
   const result=await withTenant(user,async c=>{
    const booking=await c.query('SELECT id,total_minor FROM bookings WHERE id=$1 AND tenant_id=$2 FOR UPDATE',[contributionMatch[1],user.tenantId]);if(!booking.rowCount)throw Object.assign(new Error('Booking not found.'),{status:404,code:'not_found'});
    const sum=await c.query("SELECT COALESCE(sum(amount_due_minor),0)::bigint AS allocated FROM group_contributions WHERE booking_id=$1 AND status<>'REFUNDED'",[contributionMatch[1]]);
    if(Number(sum.rows[0].allocated)+body.amount_due_minor>Number(booking.rows[0].total_minor))throw Object.assign(new Error('Group contributions cannot exceed the booking total.'),{status:409,code:'allocation_exceeds_booking'});
    return c.query("INSERT INTO group_contributions(booking_id,contributor_name,contributor_email,amount_due_minor,due_at) VALUES($1,$2,$3,$4,$5) RETURNING id,contributor_name,amount_due_minor,due_at,status",[contributionMatch[1],String(body.contributor_name).slice(0,160),String(body.contributor_email||'').slice(0,254),body.amount_due_minor,body.due_at||null]);
   });return json(res,201,{contribution:result.rows[0]},id);
  }
  if(req.method==='GET'&&contributionMatch){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','FINANCE','READ_ONLY']);if(!uuid.test(contributionMatch[1]))throw Object.assign(new Error('Invalid booking id.'),{status:400,code:'invalid_id'});
   const result=await withTenant(user,c=>c.query(`SELECT gc.id,gc.contributor_name,gc.contributor_email,gc.amount_due_minor,gc.due_at,gc.status,COALESCE(sum(pl.amount_minor) FILTER(WHERE pl.status='SETTLED'),0)::bigint AS settled_minor FROM group_contributions gc LEFT JOIN payment_ledger pl ON pl.contribution_id=gc.id WHERE gc.booking_id=$1 GROUP BY gc.id ORDER BY gc.created_at`,[contributionMatch[1]]));
   return json(res,200,{contributions:result.rows},id);
  }
  if(req.method==='POST'&&url.pathname==='/api/admin/visa-cases'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SUPPORT']);const body=await readJson(req);required(body,['booking_id','traveller_customer_id','destination_country','disclaimer_acknowledged']);if(body.disclaimer_acknowledged!==true)throw Object.assign(new Error('Visa-support disclaimer must be acknowledged.'),{status:400,code:'disclaimer_required'});
   if(!uuid.test(body.booking_id)||!uuid.test(body.traveller_customer_id))throw Object.assign(new Error('Invalid booking or traveller reference.'),{status:400,code:'invalid_id'});
   const result=await withTenant(user,async c=>{
    const booking=await c.query('SELECT id FROM bookings WHERE id=$1 AND tenant_id=$2',[body.booking_id,user.tenantId]);if(!booking.rowCount)throw Object.assign(new Error('Booking not found.'),{status:404,code:'not_found'});
    const customer=await c.query('SELECT id FROM customers WHERE id=$1 AND tenant_id=$2',[body.traveller_customer_id,user.tenantId]);if(!customer.rowCount)throw Object.assign(new Error('Traveller not found.'),{status:404,code:'traveller_not_found'});
    return c.query("INSERT INTO visa_cases(booking_id,traveller_customer_id,destination_country,passport_country,travel_date,disclaimer_acknowledged_at,assigned_to) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,status,destination_country,travel_date",[body.booking_id,body.traveller_customer_id,String(body.destination_country).slice(0,2).toUpperCase(),String(body.passport_country||'').slice(0,2).toUpperCase(),body.travel_date||null,body.disclaimer_acknowledged?new Date():null,user.actorId]);
   });return json(res,201,{visaCase:result.rows[0],advisory:'Administrative document support only. Visa decisions are made by official authorities.'},id);
  }
  if(req.method==='POST'&&url.pathname==='/api/admin/incidents'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SUPPORT']);const body=await readJson(req);required(body,['booking_id','severity','incident_type','description','occurred_at']);
   if(!uuid.test(body.booking_id))throw Object.assign(new Error('Invalid booking id.'),{status:400,code:'invalid_id'});
   if(!['LOW','MEDIUM','HIGH','CRITICAL'].includes(body.severity))throw Object.assign(new Error('Invalid incident severity.'),{status:400,code:'invalid_severity'});
   const result=await withTenant(user,async c=>{
    const booking=await c.query('SELECT id FROM bookings WHERE id=$1 AND tenant_id=$2',[body.booking_id,user.tenantId]);if(!booking.rowCount)throw Object.assign(new Error('Booking not found.'),{status:404,code:'not_found'});
    return c.query('INSERT INTO traveller_incidents(booking_id,severity,incident_type,description,occurred_at,response_owner) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,severity,incident_type,occurred_at',[body.booking_id,body.severity,String(body.incident_type).slice(0,100),String(body.description).slice(0,4000),body.occurred_at,user.actorId]);
   });return json(res,201,{incident:result.rows[0]},id);
  }
  if(req.method==='GET'&&url.pathname==='/api/admin/owner-summary'){
   const user=auth(req,['OWNER','ADMIN','OPERATIONS','SALES','FINANCE','SUPPLIER_MANAGER','READ_ONLY']);const result=await withTenant(user,c=>c.query("SELECT (SELECT count(*)::int FROM suppliers WHERE tenant_id=$1) suppliers,(SELECT count(*)::int FROM packages WHERE tenant_id=$1) packages,(SELECT count(*)::int FROM bookings WHERE tenant_id=$1) bookings,(SELECT count(*)::int FROM bookings WHERE tenant_id=$1 AND status='CONFIRMED') confirmed_bookings",( [user.tenantId] )));
   return json(res,200,{summary:result.rows[0]},id);
  }
  return json(res,404,{error:'not_found',requestId:id},id);
 }catch(error){const status=Number.isInteger(error.status)?error.status:500;return json(res,status,{error:error.code||'internal_error',message:status>=500?'The request could not be completed.':error.message,fields:error.fields,missing:error.missing,requestId:id},id);}
}
const server=http.createServer((req,res)=>{void handle(req,res);});
const port=Number(env.PORT||8080);
server.listen(port,'0.0.0.0',()=>process.stdout.write('ALLSPORT TOURS API listening on '+port+'\n'));
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{server.close(()=>pool.end(()=>process.exit(0)));});
