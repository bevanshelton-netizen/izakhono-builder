import {assertPermission} from "./access.mjs";

const SESSION_COOKIE="__Host-izakhono_session";
const CSRF_COOKIE="__Host-izakhono_csrf";
const platformRank={VIEWER:0,ANALYST:1,SECURITY_ADMIN:2,OWNER:3};

function cookieValue(header,name){
  for(const part of String(header||"").split(";")){
    const i=part.indexOf("=");
    if(i<0)continue;
    if(part.slice(0,i).trim()===name){
      try{return decodeURIComponent(part.slice(i+1).trim())}catch{return null}
    }
  }
  return null;
}
export function readSessionToken(req){
  const authorization=String(req.headers.authorization||"");
  const bearer=authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  return bearer||cookieValue(req.headers.cookie,SESSION_COOKIE);
}
export function assertCsrf(req,env){
  const authorization=String(req.headers.authorization||"");
  const bearer=authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if(bearer&&!cookieValue(req.headers.cookie,SESSION_COOKIE))return;
  const expected=String(env.APP_PUBLIC_ORIGIN||"");
  const origin=String(req.headers.origin||"");
  const cookie=cookieValue(req.headers.cookie,CSRF_COOKIE);
  const header=String(req.headers["x-csrf-token"]||"");
  if(!expected||origin!==expected||!cookie||cookie.length<32||header!==cookie){
    throw Object.assign(new Error("csrf_or_origin_validation_failed"),{status:403,code:"CSRF_REJECTED"});
  }
}
function identityEndpoint(env){
  if(env.FORTRESS_AUDIENCE!=="allsport-tours-api"||env.FORTRESS_INTEGRATION_ACCEPTED!=="true"||env.FORTRESS_MFA_ENFORCED!=="true")throw Object.assign(new Error("fortress_all_sport_relying_party_acceptance_required"),{status:503,code:"IDENTITY_NOT_ACCEPTED"});
  if(!env.FORTRESS_IDENTITY_URL)throw Object.assign(new Error("fortress_identity_not_configured"),{status:503,code:"IDENTITY_UNAVAILABLE"});
  let base;
  try{base=new URL(env.FORTRESS_IDENTITY_URL)}catch{throw Object.assign(new Error("fortress_identity_configuration_invalid"),{status:503,code:"IDENTITY_UNAVAILABLE"})}
  const local=process.env.NODE_ENV==="development"&&["localhost","127.0.0.1"].includes(base.hostname);
  if(base.protocol!=="https:"&&!local)throw Object.assign(new Error("fortress_identity_must_use_internal_tls"),{status:503,code:"IDENTITY_UNAVAILABLE"});
  if(!local&&!base.hostname.endsWith(".izakhono.internal"))throw Object.assign(new Error("fortress_identity_must_use_owned_internal_service"),{status:503,code:"IDENTITY_UNAVAILABLE"});
  return new URL("/api/fortress/session",base);
}
export async function introspectFortress(req,env){
  const token=readSessionToken(req);
  if(!token||token.length>8192)throw Object.assign(new Error("authentication_required"),{status:401,code:"AUTHENTICATION_REQUIRED"});
  const endpoint=identityEndpoint(env);
  let response;
  try{
    response=await fetch(endpoint,{method:"GET",headers:{authorization:"Bearer "+token,accept:"application/json"},signal:AbortSignal.timeout(4000),redirect:"error"});
  }catch{
    throw Object.assign(new Error("fortress_identity_unavailable"),{status:503,code:"IDENTITY_UNAVAILABLE"});
  }
  if(response.status===401||response.status===403)throw Object.assign(new Error("invalid_or_revoked_fortress_session"),{status:401,code:"SESSION_INVALID"});
  if(!response.ok)throw Object.assign(new Error("fortress_identity_unavailable"),{status:503,code:"IDENTITY_UNAVAILABLE"});
  const body=await response.json().catch(()=>null);
  const p=body?.principal;
  if(body?.valid!==true||!p||typeof p.id!=="string"||typeof p.tenantId!=="string"||!["OWNER","SECURITY_ADMIN","ANALYST","VIEWER"].includes(p.role)){
    throw Object.assign(new Error("fortress_identity_response_invalid"),{status:503,code:"IDENTITY_UNAVAILABLE"});
  }
  return {id:p.id,tenantId:p.tenantId,role:p.role,email:p.email||null,displayName:p.displayName||null};
}
export async function requireAllsportPrincipal(req,pool,env){
  const identity=await introspectFortress(req,env);
  if(!env.FORTRESS_TENANT_ID||identity.tenantId!==env.FORTRESS_TENANT_ID){
    throw Object.assign(new Error("fortress_tenant_mismatch"),{status:403,code:"TENANT_FORBIDDEN"});
  }
  const result=await pool.query(
    `SELECT p.id,p.fortress_subject_id,p.display_name,p.email_normalized,p.status,
            array_agg(r.role_key ORDER BY r.role_key) FILTER (WHERE r.role_key IS NOT NULL) AS roles
       FROM app_principals p
       LEFT JOIN principal_roles pr ON pr.principal_id=p.id
       LEFT JOIN app_roles r ON r.id=pr.role_id
      WHERE p.fortress_subject_id=$1
      GROUP BY p.id
      LIMIT 1`,
    [identity.id]
  );
  if(!result.rowCount||result.rows[0].status!=="active"||!result.rows[0].roles?.length){
    throw Object.assign(new Error("allsport_application_access_not_granted"),{status:403,code:"APPLICATION_ACCESS_DENIED"});
  }
  const roles=result.rows[0].roles;
  if(roles.includes("OWNER")&&identity.role!=="OWNER"){
    throw Object.assign(new Error("fortress_owner_role_required"),{status:403,code:"OWNER_REQUIRED"});
  }
  const internalRoles=["OWNER","OPERATIONS_ADMIN","TRAVEL_CONSULTANT","SUPPLIER_REVIEWER","FINANCE","CUSTOMER_SUPPORT","SAFETY_OFFICER","CONTENT_EDITOR"];
  if(roles.some(role=>internalRoles.includes(role))&&platformRank[identity.role]<1){
    throw Object.assign(new Error("fortress_privileged_role_required"),{status:403,code:"PRIVILEGED_ROLE_REQUIRED"});
  }
  return {id:result.rows[0].id,fortressSubjectId:identity.id,displayName:result.rows[0].display_name,email:result.rows[0].email_normalized,roles,fortressRole:identity.role,tenantId:identity.tenantId};
}
export {assertPermission};
