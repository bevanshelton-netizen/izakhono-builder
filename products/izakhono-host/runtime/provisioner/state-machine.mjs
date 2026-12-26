import { createPublicKey, verify as verifySignature } from 'node:crypto';

export const PROVISIONING_STATES = Object.freeze([
  'PLANNED',
  'PAYMENT_VERIFIED',
  'DOMAIN_READY',
  'DNS_READY',
  'SITE_READY',
  'TLS_READY',
  'MAIL_READY',
  'INTEGRATIONS_READY',
  'ACCEPTANCE_PENDING',
  'LIVE',
  'FAILED',
  'PAUSED'
]);

export const TERMINAL_STATES = new Set(['LIVE', 'FAILED', 'PAUSED']);

const DEPENDENCIES = Object.freeze({
  PLANNED: [],
  PAYMENT_VERIFIED: ['PLANNED'],
  DOMAIN_READY: ['PAYMENT_VERIFIED'],
  DNS_READY: ['DOMAIN_READY'],
  SITE_READY: ['DNS_READY'],
  TLS_READY: ['SITE_READY'],
  MAIL_READY: ['TLS_READY'],
  INTEGRATIONS_READY: ['MAIL_READY'],
  ACCEPTANCE_PENDING: ['INTEGRATIONS_READY'],
  LIVE: ['ACCEPTANCE_PENDING'],
  FAILED: [],
  PAUSED: []
});

export const MAX_ATTEMPTS = 5;
export const RETRY_DELAYS_MS = Object.freeze([1000, 5000, 30000, 120000, 600000]);

export function dependenciesFor(state) {
  return [...(DEPENDENCIES[state] || [])];
}

export function canEnter(current, next) {
  if (!PROVISIONING_STATES.includes(next)) return false;
  if (next === 'FAILED' || next === 'PAUSED') return true;
  if (current === next) return true;
  return dependenciesFor(next).includes(current);
}

export function retryDelay(attempt) {
  const index = Math.max(0, Math.min(Number(attempt || 1) - 1, RETRY_DELAYS_MS.length - 1));
  return RETRY_DELAYS_MS[index];
}

export function newProvisioningRecord({ id, tenantId, customerId = null, domain, idempotencyKey }) {
  if (!id || !tenantId || !domain || !idempotencyKey) throw new Error('id, tenantId, domain and idempotencyKey are required');
  const now = new Date().toISOString();
  return {
    id,
    tenant_id: tenantId,
    customer_id: customerId,
    domain: String(domain).toLowerCase(),
    idempotency_key: idempotencyKey,
    state: 'PLANNED',
    attempts: 0,
    public_live: false,
    created_at: now,
    updated_at: now,
    accepted_at: null,
    failure: null,
    audit: [{ at: now, event: 'PROVISIONING_CREATED', state: 'PLANNED' }]
  };
}

const liveAuthorizationTokens = new WeakMap();

export function createLiveEvidenceAuthorizer({ fortressPublicKey, expectedIssuer = 'fortress-evidence-registry', clock = () => new Date() } = {}) {
  if (!fortressPublicKey) throw new TypeError('A pinned FORTRESS public verification key is required');
  const publicKey = fortressPublicKey?.type === 'public' ? fortressPublicKey : createPublicKey(fortressPublicKey);
  return async function authorizeLiveEvidence(record, evidence, proof) {
    assertLiveEvidence(evidence);
    if (!record?.id || !record?.domain) throw new Error('A provisioning record is required for evidence authorization');
    const payload = proof?.payload;
    if (!payload || typeof proof.signature !== 'string') throw new Error('A signed FORTRESS acceptance proof is required');
    const domain = String(record.domain).toLowerCase();
    if (payload.version !== 1 || payload.issuer !== expectedIssuer
      || payload.tenantId !== record.tenant_id
      || payload.provisioningId !== record.id
      || String(payload.domain || '').toLowerCase() !== domain
      || !Number.isFinite(Date.parse(payload.issuedAt))
      || !Number.isFinite(Date.parse(payload.expiresAt))
      || Date.parse(payload.issuedAt) > clock().getTime()
      || Date.parse(payload.expiresAt) <= clock().getTime()) {
      throw new Error('FORTRESS proof is expired, not yet valid or scope mismatched');
    }
    const signedBytes = Buffer.from(JSON.stringify(payload));
    const signature = Buffer.from(proof.signature, 'base64');
    if (!signature.length || !verifySignature(null, signedBytes, publicKey, signature)) {
      throw new Error('FORTRESS acceptance proof signature is invalid');
    }
    for (const channel of ACCEPTANCE_CHANNELS) {
      const proofItem = payload.evidence?.[channel];
      const evidenceItem = evidence[channel];
      if (!proofItem || proofItem.evidenceRef !== evidenceItem.evidenceRef
        || proofItem.verifiedAt !== evidenceItem.verifiedAt) {
        throw new Error(`FORTRESS proof does not bind the supplied ${channel} evidence`);
      }
    }
    const token = Object.freeze({});
    liveAuthorizationTokens.set(token, Object.freeze({
      tenantId: record.tenant_id,
      provisioningId: record.id,
      domain,
      evidence: Object.freeze(Object.fromEntries(ACCEPTANCE_CHANNELS.map(channel => [
        channel, Object.freeze({ ...evidence[channel] })
      ])))
    }));
    return token;
  };
}

export function transition(record, next, metadata = {}) {
  if (next === 'LIVE') {
    const authorization = metadata.evidenceAuthorization;
    const authorized = authorization && liveAuthorizationTokens.get(authorization);
    if (!authorized || authorized.tenantId !== record.tenant_id || authorized.provisioningId !== record.id
      || authorized.domain !== String(record.domain).toLowerCase()) {
      throw new Error('LIVE requires authoritative FORTRESS evidence authorization for this provisioning record');
    }
    assertLiveEvidence(metadata.evidence);
    for (const channel of ACCEPTANCE_CHANNELS) {
      if (metadata.evidence[channel].evidenceRef !== authorized.evidence[channel].evidenceRef) {
        throw new Error('LIVE evidence does not match the authoritative authorization');
      }
    }
  }
  if (!canEnter(record.state, next)) {
    throw new Error(`Invalid provisioning transition: ${record.state} -> ${next}`);
  }
  const now = new Date().toISOString();
  const updated = {
    ...record,
    state: next,
    updated_at: now,
    public_live: next === 'LIVE',
    failure: next === 'FAILED' ? (metadata.error || record.failure || 'Provisioning failed') : null,
    audit: [...(record.audit || []), { at: now, event: `STATE_${next}`, state: next, metadata }]
  };
  if (next === 'LIVE') updated.accepted_at = metadata.accepted_at || now;
  return updated;
}

export function recordAttempt(record) {
  const attempts = Number(record.attempts || 0) + 1;
  if (attempts > MAX_ATTEMPTS) throw new Error('Provisioning retry limit reached');
  const now = new Date().toISOString();
  return {
    ...record,
    attempts,
    updated_at: now,
    audit: [...(record.audit || []), { at: now, event: 'ATTEMPT', attempt: attempts }]
  };
}

const ACCEPTANCE_CHANNELS = Object.freeze(['https', 'dns', 'content', 'mail']);

export function acceptanceComplete(evidence = {}) {
  const refs = [];
  for (const channel of ACCEPTANCE_CHANNELS) {
    const item = evidence[channel];
    if (!item || item.verified !== true) return false;
    if (typeof item.evidenceRef !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/.test(item.evidenceRef)) return false;
    if (typeof item.verifiedAt !== 'string' || !Number.isFinite(Date.parse(item.verifiedAt))) return false;
    refs.push(item.evidenceRef);
  }
  return new Set(refs).size === ACCEPTANCE_CHANNELS.length;
}

export function assertLiveEvidence(evidence = {}) {
  if (!acceptanceComplete(evidence)) {
    throw new Error('LIVE requires verified HTTPS, DNS, content and mail acceptance evidence');
  }
  return true;
}
