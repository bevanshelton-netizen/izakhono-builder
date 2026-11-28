import crypto from 'node:crypto';

const REQUEST_KEYS = new Set([
  'schema_version','request_id','project_id','source_repository_id','source_commit_sha',
  'manifest_digest','build_profile','resource_class','source_policy_id','network_policy_id',
  'source_policy_digest','artifact_policy_id','requested_by','expires_at','correlation_id'
]);
const RESULT_KEYS = new Set([
  'schema_version','request_id','project_id','source_commit_sha','manifest_digest',
  'status','artifact','evidence','completed_at','signer_key_id','signature',
  'correlation_id','failure'
]);
const PROFILES = new Set(['node-web-v1','static-site-v1']);
const RESOURCE_CLASSES = new Set(['build-small','build-medium','build-large']);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;
const PROJECT = /^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/;
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9._:/-]{2,159}$/;
const SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const POLICY = /^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/;
const fail = (code, message) => ({ ok: false, code, message });
const hasOnly = (value, allowed) => Object.keys(value).every(key => allowed.has(key));
const isDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) && /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(value);

export function validateBuildRequest(request, policy, now = Date.now()) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) return fail('INVALID_OBJECT','Request must be a JSON object');
  if (!hasOnly(request, REQUEST_KEYS)) return fail('UNKNOWN_PROPERTY','Request contains an undeclared property');
  const required = [...REQUEST_KEYS].filter(key => key !== 'correlation_id');
  if (required.some(key => !(key in request))) return fail('MISSING_PROPERTY','Request is missing a required property');
  if (request.schema_version !== 'izakhono.host.build-request.v1') return fail('SCHEMA_VERSION','Unsupported build request version');
  if (typeof request.request_id !== 'string' || !ID.test(request.request_id)) return fail('REQUEST_ID','Invalid request identifier');
  if (typeof request.project_id !== 'string' || !PROJECT.test(request.project_id)) return fail('PROJECT_ID','Invalid project identifier');
  if (typeof request.source_repository_id !== 'string' || !REPOSITORY.test(request.source_repository_id)) return fail('REPOSITORY_ID','Invalid repository identifier');
  if (typeof request.source_commit_sha !== 'string' || !SHA.test(request.source_commit_sha)) return fail('SOURCE_SHA','A full immutable commit SHA is required');
  if (typeof request.manifest_digest !== 'string' || !DIGEST.test(request.manifest_digest)) return fail('MANIFEST_DIGEST','Invalid manifest SHA-256 digest');
  if (!PROFILES.has(request.build_profile)) return fail('BUILD_PROFILE','Build profile is not allowlisted');
  if (!RESOURCE_CLASSES.has(request.resource_class)) return fail('RESOURCE_CLASS','Resource class is not allowlisted');
  if (typeof request.source_policy_id !== 'string' || !POLICY.test(request.source_policy_id)) return fail('SOURCE_POLICY','Invalid source policy identifier');
  if (typeof request.source_policy_digest !== 'string' || !DIGEST.test(request.source_policy_digest)) return fail('SOURCE_POLICY_DIGEST','Invalid source policy manifest digest');
  if (typeof request.network_policy_id !== 'string' || !POLICY.test(request.network_policy_id)) return fail('NETWORK_POLICY','Invalid network policy identifier');
  if (typeof request.artifact_policy_id !== 'string' || !POLICY.test(request.artifact_policy_id)) return fail('ARTIFACT_POLICY','Invalid artifact policy identifier');
  if (typeof request.requested_by !== 'string' || request.requested_by.trim().length < 1 || request.requested_by.length > 160) return fail('REQUESTER','Invalid requester');
  if (!isDate(request.expires_at)) return fail('EXPIRY','Expiry must be an ISO date-time');
  const expiry = Date.parse(request.expires_at);
  if (expiry <= now) return fail('EXPIRED','Build request has expired');
  if (expiry > now + 15 * 60 * 1000) return fail('EXPIRY_TOO_LONG','Build request expiry may not exceed 15 minutes');
  if (request.correlation_id !== undefined && (typeof request.correlation_id !== 'string' || !ID.test(request.correlation_id))) return fail('CORRELATION_ID','Invalid correlation identifier');
  if (!policy || !Array.isArray(policy.projects) || !Array.isArray(policy.repositories) || !Array.isArray(policy.sourcePolicies) || !Array.isArray(policy.sourcePolicyDigests) || !Array.isArray(policy.networkPolicies) || !Array.isArray(policy.artifactPolicies)) return fail('POLICY_UNAVAILABLE','A complete authorization policy is required');
  if (!policy.projects.includes(request.project_id)) return fail('PROJECT_DENIED','Project is not authorized');
  if (!policy.repositories.includes(request.source_repository_id)) return fail('REPOSITORY_DENIED','Repository is not authorized');
  if (!policy.sourcePolicies.includes(request.source_policy_id)) return fail('SOURCE_POLICY_DENIED','Source policy is not authorized');
  if (!policy.sourcePolicyDigests.includes(request.source_policy_digest)) return fail('SOURCE_POLICY_DIGEST_DENIED','Source policy manifest digest is not authorized');
  if (!policy.networkPolicies.includes(request.network_policy_id)) return fail('NETWORK_POLICY_DENIED','Network policy is not authorized');
  if (!policy.artifactPolicies.includes(request.artifact_policy_id)) return fail('ARTIFACT_POLICY_DENIED','Artifact policy is not authorized');
  if ((policy.profiles !== undefined && !Array.isArray(policy.profiles)) || (policy.resourceClasses !== undefined && !Array.isArray(policy.resourceClasses))) return fail('POLICY_INVALID','Optional build policy lists must be arrays');
  if (policy.profiles && !policy.profiles.includes(request.build_profile)) return fail('PROFILE_DENIED','Build profile is not authorized for this policy');
  if (policy.resourceClasses && !policy.resourceClasses.includes(request.resource_class)) return fail('RESOURCE_DENIED','Resource class is not authorized for this policy');
  return { ok: true, request_id: request.request_id, project_id: request.project_id, source_repository_id: request.source_repository_id, source_commit_sha: request.source_commit_sha, manifest_digest: request.manifest_digest, source_policy_id: request.source_policy_id, source_policy_digest: request.source_policy_digest, expires_at: request.expires_at };
}

export function canonicalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalize).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalize(value[key])).join(',') + '}';
}

export function verifyBuildResult(result, publicKeys, expected, now = Date.now()) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return fail('INVALID_OBJECT','Result must be a JSON object');
  if (!hasOnly(result, RESULT_KEYS)) return fail('UNKNOWN_PROPERTY','Result contains an undeclared property');
  const required = ['schema_version','request_id','project_id','source_commit_sha','manifest_digest','status','completed_at','signer_key_id','signature'];
  if (required.some(key => !(key in result))) return fail('MISSING_PROPERTY','Result is missing a required property');
  if (result.schema_version !== 'izakhono.host.build-result.v1') return fail('SCHEMA_VERSION','Unsupported build result version');
  if (!['completed','failed','rejected'].includes(result.status)) return fail('STATUS','Unsupported result status');
  if (!ID.test(String(result.request_id)) || !PROJECT.test(String(result.project_id)) || !SHA.test(String(result.source_commit_sha)) || !DIGEST.test(String(result.manifest_digest))) return fail('IDENTITY','Result identity fields are invalid');
  if (!isDate(result.completed_at) || Date.parse(result.completed_at) > now + 60_000) return fail('COMPLETION_TIME','Invalid completion timestamp');
  if (typeof result.signer_key_id !== 'string' || result.signer_key_id.length < 3 || result.signer_key_id.length > 160) return fail('SIGNER','Invalid signer key identifier');
  if (result.status === 'completed') {
    if (!result.artifact || !result.evidence || result.failure !== undefined) return fail('COMPLETED_EVIDENCE','Completed result requires artifact and evidence and cannot contain failure');
    if (!hasOnly(result.artifact, new Set(['media_type','digest','reference'])) || !hasOnly(result.evidence, new Set(['sbom_reference','provenance_reference']))) return fail('UNKNOWN_NESTED_PROPERTY','Artifact or evidence contains an undeclared property');
    if (result.artifact.media_type !== 'application/vnd.oci.image.manifest.v1+json' || !DIGEST.test(String(result.artifact.digest)) || !/^registry:\/\/[A-Za-z0-9._/-]+@sha256:[a-f0-9]{64}$/.test(String(result.artifact.reference)) || !String(result.artifact.reference).endsWith('@'+result.artifact.digest)) return fail('ARTIFACT','Invalid OCI artifact descriptor or digest/reference mismatch');
    if (!/^evidence:\/\/[A-Za-z0-9._/-]+$/.test(String(result.evidence.sbom_reference)) || !/^evidence:\/\/[A-Za-z0-9._/-]+$/.test(String(result.evidence.provenance_reference))) return fail('EVIDENCE','Invalid SBOM or provenance reference');
  } else {
    if (!result.failure || result.artifact !== undefined || result.evidence !== undefined) return fail('FAILURE_EVIDENCE','Failed/rejected result requires failure and must not claim an artifact');
    if (!hasOnly(result.failure, new Set(['code','message']))) return fail('UNKNOWN_NESTED_PROPERTY','Failure contains an undeclared property');
    if (!/^[A-Z0-9_]{1,80}$/.test(String(result.failure.code)) || typeof result.failure.message !== 'string' || !result.failure.message.length || result.failure.message.length > 500) return fail('FAILURE','Invalid bounded failure descriptor');
  }
  if (result.correlation_id !== undefined && !ID.test(String(result.correlation_id))) return fail('CORRELATION_ID','Invalid correlation identifier');
  if (result.request_id !== expected?.request_id || result.project_id !== expected?.project_id || result.source_commit_sha !== expected?.source_commit_sha || result.manifest_digest !== expected?.manifest_digest) return fail('BINDING_MISMATCH','Result does not match the authorized request');
  if (expected?.expires_at && (!isDate(expected.expires_at) || Date.parse(result.completed_at) > Date.parse(expected.expires_at))) return fail('AUTHORIZATION_EXPIRED','Result completed after the request authorization expired');
  const key = publicKeys?.[result.signer_key_id];
  if (!key || typeof result.signature !== 'string' || result.signature.length < 32 || result.signature.length > 2048) return fail('SIGNATURE_KEY','Unknown signer or invalid signature encoding');
  let signature;
  try { signature = Buffer.from(result.signature, 'base64'); } catch { return fail('SIGNATURE_ENCODING','Invalid signature encoding'); }
  if (signature.length === 0 || signature.toString('base64') !== result.signature) return fail('SIGNATURE_ENCODING','Signature must be canonical base64');
  const unsigned = { ...result };
  delete unsigned.signature;
  let valid = false;
  try { valid = crypto.verify(null, Buffer.from(canonicalize(unsigned)), key, signature); } catch { valid = false; }
  if (!valid) return fail('SIGNATURE_INVALID','Result signature verification failed');
  return { ok: true, request_id: result.request_id, status: result.status, artifact_digest: result.artifact?.digest ?? null, signer_key_id: result.signer_key_id };
}
