import crypto from 'node:crypto';
import { canonicalize, validateBuildRequest } from './build-contract.mjs';

export function authorizeBuildRequest(state, request, policy, options = {}) {
  const now = options.now ?? Date.now();
  const validation = validateBuildRequest(request, policy, now);
  if (!validation.ok) return { status: validation.code === 'POLICY_UNAVAILABLE' ? 503 : 403, body: { ok:false, error:validation.message, code:validation.code } };
  if (!Array.isArray(state.build_requests)) state.build_requests = [];
  const fingerprint = crypto.createHash('sha256').update(canonicalize(request)).digest('hex');
  const prior = state.build_requests.find(item => item.request_id === request.request_id);
  if (prior) {
    if (prior.request_fingerprint !== fingerprint) return { status:409, body:{ok:false,error:'Request ID was already used with different request content',code:'IDEMPOTENCY_CONFLICT'} };
    const { request_fingerprint, ...authorization } = prior;
    return { status:200, body:{ok:true,authorization,idempotent_replay:true,execution_started:false} };
  }
  if (state.build_requests.length >= 5000) return { status:429, body:{ok:false,error:'Build authorization history capacity reached'} };
  const record = {
    request_id:request.request_id, project_id:request.project_id,
    source_repository_id:request.source_repository_id, source_commit_sha:request.source_commit_sha,
    manifest_digest:request.manifest_digest, build_profile:request.build_profile,
    resource_class:request.resource_class, source_policy_id:request.source_policy_id,
    source_policy_digest:request.source_policy_digest, network_policy_id:request.network_policy_id,
    artifact_policy_id:request.artifact_policy_id, requested_by:request.requested_by,
    correlation_id:request.correlation_id || null, expires_at:request.expires_at,
    status:'authorized', authorized_at:new Date(now).toISOString(), request_fingerprint:fingerprint
  };
  state.build_requests.push(record);
  options.audit?.('build.request_authorized',request.requested_by,{
    request_id:request.request_id,project_id:request.project_id,
    source_commit_sha:request.source_commit_sha,manifest_digest:request.manifest_digest,
    source_policy_id:request.source_policy_id,source_policy_digest:request.source_policy_digest
  });
  const { request_fingerprint, ...authorization } = record;
  return { status:201, body:{ok:true,authorization,idempotent_replay:false,execution_started:false} };
}
