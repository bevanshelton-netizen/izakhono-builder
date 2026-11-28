import crypto from 'node:crypto';
import { validateBuildRequest, canonicalize } from './build-contract.mjs';

const TOKEN_TTL_MS = 60_000;
const MAX_TOKEN_TTL_MS = 5 * 60_000;
const b64url = value => Buffer.from(value).toString('base64url');
const safeEqual = (a,b) => {
  const x=Buffer.from(String(a)); const y=Buffer.from(String(b));
  return x.length===y.length && x.length>0 && crypto.timingSafeEqual(x,y);
};

/**
 * Issues a short-lived, single-request authorization capability.
 * store.claimRequestId(requestId, expiresAt) MUST be a durable atomic
 * insert with a unique constraint; returning false means replay/duplicate.
 * store.appendAudit(event) MUST durably append before this function returns.
 */
export async function authorizeBuildRequest(request, {
  policy,
  privateKey,
  keyId,
  store,
  now = Date.now(),
  tokenTtlMs = TOKEN_TTL_MS
} = {}) {
  const checked = validateBuildRequest(request, policy, now);
  if (!checked.ok) return checked;
  if (!privateKey || !keyId || !store || typeof store.claimRequestId !== 'function' || typeof store.appendAudit !== 'function') {
    return { ok:false, code:'BROKER_NOT_CONFIGURED', message:'Signing key, key ID and durable replay/audit store are required' };
  }
  if (!Number.isInteger(tokenTtlMs) || tokenTtlMs < 1_000 || tokenTtlMs > MAX_TOKEN_TTL_MS) {
    return { ok:false, code:'TOKEN_TTL', message:'Authorization token TTL is outside the permitted range' };
  }
  const expiresAt = Math.min(Date.parse(request.expires_at), now + tokenTtlMs);
  const jti = crypto.randomUUID();
  const claims = {
    iss:'izakhono-host-build-broker',
    aud:'izakhono-host-rootless-executor',
    jti,
    iat:Math.floor(now/1000),
    exp:Math.floor(expiresAt/1000),
    request_id:request.request_id,
    project_id:request.project_id,
    source_repository_id:request.source_repository_id,
    source_commit_sha:request.source_commit_sha,
    manifest_digest:request.manifest_digest,
    build_profile:request.build_profile,
    resource_class:request.resource_class,
    network_policy_id:request.network_policy_id,
    artifact_policy_id:request.artifact_policy_id
  };
  const payload = b64url(canonicalize(claims));
  const signingInput = 'IZKH-BUILD-AUTH-V1.' + payload;
  let signature;
  try { signature = crypto.sign(null, Buffer.from(signingInput), privateKey).toString('base64url'); }
  catch { return { ok:false, code:'SIGNING_FAILED', message:'Broker could not sign authorization' }; }
  const token = signingInput + '.' + signature;
  const record = { request_id:request.request_id, jti, expires_at:new Date(expiresAt).toISOString(), project_id:request.project_id, source_commit_sha:request.source_commit_sha };
  try {
    const claimed = await store.claimRequestId(request.request_id, record);
    if (!claimed) return { ok:false, code:'REPLAY', message:'Request ID has already been authorized or claimed' };
    await store.appendAudit({ action:'build.authorization_issued', at:new Date(now).toISOString(), actor:request.requested_by, request_id:request.request_id, jti, project_id:request.project_id, source_commit_sha:request.source_commit_sha, expires_at:record.expires_at });
  } catch {
    return { ok:false, code:'BROKER_STORE_FAILURE', message:'Durable replay protection or audit write failed; authorization denied' };
  }
  return { ok:true, token, key_id:keyId, expires_at:record.expires_at, request_id:request.request_id, jti };
}

export function verifyBuildAuthorization(token, publicKeys, expected, now = Date.now()) {
  if (typeof token !== 'string' || token.length > 8192) return { ok:false, code:'TOKEN_FORMAT', message:'Invalid authorization token' };
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'IZKH-BUILD-AUTH-V1') return { ok:false, code:'TOKEN_FORMAT', message:'Invalid authorization token format' };
  let claims;
  try { claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return { ok:false, code:'TOKEN_PAYLOAD', message:'Invalid authorization token payload' }; }
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) return { ok:false, code:'TOKEN_PAYLOAD', message:'Invalid authorization token payload' };
  const allowed = new Set(['iss','aud','jti','iat','exp','request_id','project_id','source_repository_id','source_commit_sha','manifest_digest','build_profile','resource_class','network_policy_id','artifact_policy_id']);
  if (Object.keys(claims).some(k=>!allowed.has(k)) || Object.keys(claims).length !== allowed.size) return { ok:false, code:'TOKEN_CLAIMS', message:'Unexpected or missing authorization claims' };
  if (claims.iss !== 'izakhono-host-build-broker' || claims.aud !== 'izakhono-host-rootless-executor') return { ok:false, code:'TOKEN_AUDIENCE', message:'Authorization token audience mismatch' };
  if (!Number.isInteger(claims.exp) || !Number.isInteger(claims.iat) || claims.exp <= Math.floor(now/1000) || claims.iat > Math.floor(now/1000)+30 || claims.exp-claims.iat > 300) return { ok:false, code:'TOKEN_EXPIRED', message:'Authorization token is expired or has invalid lifetime' };
  const keyId = expected?.key_id;
  const key = publicKeys?.[keyId];
  if (!key || !expected?.request_id || !expected?.project_id || !expected?.source_commit_sha || !expected?.manifest_digest) return { ok:false, code:'VERIFIER_CONFIG', message:'Expected request binding or trusted key is missing' };
  let valid=false;
  try { valid=crypto.verify(null,Buffer.from(parts[0]+'.'+parts[1]),key,Buffer.from(parts[2],'base64url')); } catch { valid=false; }
  if (!valid) return { ok:false, code:'TOKEN_SIGNATURE', message:'Authorization token signature is invalid' };
  for (const field of ['request_id','project_id','source_commit_sha','manifest_digest']) {
    if (!safeEqual(claims[field],expected[field])) return { ok:false, code:'TOKEN_BINDING', message:'Authorization token is not bound to the expected request' };
  }
  return { ok:true, claims };
}
