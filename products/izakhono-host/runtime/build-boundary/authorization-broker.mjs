import crypto from 'node:crypto';
import { validateBuildRequest, canonicalize } from './build-contract.mjs';

const MAX_TOKEN_TTL_MS=300_000;
const b64url=value=>Buffer.from(value).toString('base64url');
const safeEqual=(a,b)=>{const x=Buffer.from(String(a));const y=Buffer.from(String(b));return x.length===y.length&&x.length>0&&crypto.timingSafeEqual(x,y)};
const isDate=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(value);

export async function authorizeBuildRequest(request,{policy,privateKey,keyId,store,now=Date.now(),tokenTtlMs=60_000}={}) {
  const checked=validateBuildRequest(request,policy,now);
  if(!checked.ok)return checked;
  if(!privateKey||!keyId||!store||typeof store.authorizeOnce!=='function')return {ok:false,code:'BROKER_NOT_CONFIGURED',message:'Signing key, key ID and transactional durable authorization/audit store are required'};
  if(!Number.isInteger(tokenTtlMs)||tokenTtlMs<1000||tokenTtlMs>MAX_TOKEN_TTL_MS)return {ok:false,code:'TOKEN_TTL',message:'Authorization token TTL is outside the permitted range'};
  const expiresAt=Math.min(Date.parse(request.expires_at),now+tokenTtlMs);
  const claims={iss:'izakhono-host-build-broker',aud:'izakhono-host-rootless-executor',jti:crypto.randomUUID(),iat:Math.floor(now/1000),exp:Math.floor(expiresAt/1000),request_id:request.request_id,project_id:request.project_id,source_repository_id:request.source_repository_id,source_commit_sha:request.source_commit_sha,manifest_digest:request.manifest_digest,build_profile:request.build_profile,resource_class:request.resource_class,source_policy_id:request.source_policy_id,source_policy_digest:request.source_policy_digest,network_policy_id:request.network_policy_id,artifact_policy_id:request.artifact_policy_id};
  const payload=b64url(canonicalize(claims)),input='IZKH-BUILD-AUTH-V1.'+payload;
  let signature;
  try{signature=crypto.sign(null,Buffer.from(input),privateKey).toString('base64url')}catch{return {ok:false,code:'SIGNING_FAILED',message:'Broker could not sign authorization'}};
  const token=input+'.'+signature,record={request_id:request.request_id,jti:claims.jti,expires_at:new Date(expiresAt).toISOString(),project_id:request.project_id,source_commit_sha:request.source_commit_sha,source_policy_id:request.source_policy_id,source_policy_digest:request.source_policy_digest};
  try{
    const auditEvent={action:'build.authorization_issued',at:new Date(now).toISOString(),actor:request.requested_by,request_id:request.request_id,jti:claims.jti,project_id:request.project_id,source_commit_sha:request.source_commit_sha,source_policy_id:request.source_policy_id,source_policy_digest:request.source_policy_digest,expires_at:record.expires_at};
    if(!await store.authorizeOnce(request.request_id,record,auditEvent))return {ok:false,code:'REPLAY',message:'Request ID has already been authorized or claimed'};
  }catch{return {ok:false,code:'BROKER_STORE_FAILURE',message:'Durable replay protection or audit write failed; authorization denied'}}
  return {ok:true,token,key_id:keyId,expires_at:record.expires_at,request_id:request.request_id,jti:claims.jti};
}

export function verifyBuildAuthorization(token,publicKeys,expected,now=Date.now()) {
  if(typeof token!=='string'||token.length>8192)return {ok:false,code:'TOKEN_FORMAT',message:'Invalid authorization token'};
  const parts=token.split('.');
  if(parts.length!==3||parts[0]!=='IZKH-BUILD-AUTH-V1')return {ok:false,code:'TOKEN_FORMAT',message:'Invalid authorization token format'};
  let claims;try{claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'))}catch{return {ok:false,code:'TOKEN_PAYLOAD',message:'Invalid authorization token payload'}};
  const allowed=new Set(['iss','aud','jti','iat','exp','request_id','project_id','source_repository_id','source_commit_sha','manifest_digest','build_profile','resource_class','source_policy_id','source_policy_digest','network_policy_id','artifact_policy_id']);
  if(!claims||typeof claims!=='object'||Array.isArray(claims)||Object.keys(claims).length!==allowed.size||Object.keys(claims).some(k=>!allowed.has(k)))return {ok:false,code:'TOKEN_CLAIMS',message:'Unexpected or missing authorization claims'};
  if(claims.iss!=='izakhono-host-build-broker'||claims.aud!=='izakhono-host-rootless-executor')return {ok:false,code:'TOKEN_AUDIENCE',message:'Authorization token audience mismatch'};
  if(!Number.isInteger(claims.exp)||!Number.isInteger(claims.iat)||claims.exp<=Math.floor(now/1000)||claims.iat>Math.floor(now/1000)+30||claims.exp-claims.iat>300||! /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(claims.jti)))return {ok:false,code:'TOKEN_EXPIRED',message:'Authorization token is expired or has invalid lifetime'};
  const key=publicKeys?.[expected?.key_id];
  const bindingFields=['request_id','project_id','source_repository_id','source_commit_sha','manifest_digest','build_profile','resource_class','source_policy_id','source_policy_digest','network_policy_id','artifact_policy_id'];
  if(!key||bindingFields.some(field=>typeof expected?.[field]!=='string')||!isDate(expected?.expires_at))return {ok:false,code:'VERIFIER_CONFIG',message:'Complete expected request binding, expiry and trusted key are required'};
  let valid=false;try{valid=crypto.verify(null,Buffer.from(parts[0]+'.'+parts[1]),key,Buffer.from(parts[2],'base64url'))}catch{valid=false};
  if(!valid)return {ok:false,code:'TOKEN_SIGNATURE',message:'Authorization token signature is invalid'};
  for(const field of bindingFields)if(!safeEqual(claims[field],expected[field]))return {ok:false,code:'TOKEN_BINDING',message:'Authorization token is not bound to the complete expected request'};
  if(claims.exp*1000>Date.parse(expected.expires_at))return {ok:false,code:'TOKEN_EXPIRY_BINDING',message:'Authorization capability outlives its build request'};
  return {ok:true,claims};
}

export async function redeemBuildAuthorization(token,publicKeys,expected,store,now=Date.now()) {
  const checked=verifyBuildAuthorization(token,publicKeys,expected,now);
  if(!checked.ok)return checked;
  if(!store||typeof store.consumeJti!=='function')return {ok:false,code:'REDEMPTION_STORE_REQUIRED',message:'Durable single-use token redemption is required'};
  try{const auditEvent={action:'build.authorization_redeemed',at:new Date(now).toISOString(),request_id:checked.claims.request_id,jti:checked.claims.jti,project_id:checked.claims.project_id,source_commit_sha:checked.claims.source_commit_sha,source_policy_id:checked.claims.source_policy_id,source_policy_digest:checked.claims.source_policy_digest};if(!await store.consumeJti(checked.claims.jti,new Date(checked.claims.exp*1000).toISOString(),auditEvent))return {ok:false,code:'TOKEN_REPLAY',message:'Authorization token has already been redeemed'}}
  catch{return {ok:false,code:'REDEMPTION_STORE_FAILURE',message:'Token redemption store failed; execution denied'}}
  return {ok:true,claims:checked.claims};
}
