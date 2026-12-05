import { createHash, createPublicKey, randomUUID, timingSafeEqual } from 'node:crypto';
import { createNodeAttestationService } from './node-attestation.mjs';
import { createSupabaseNodeAttestationStore } from './supabase-node-attestation-store.mjs';

function bearerMatches(headers, expected) {
  const secret = String(expected || '');
  const supplied = String(headers?.authorization || '').replace(/^Bearer\\s+/i, '');
  if (!secret || !supplied) return false;
  const left = Buffer.from(secret);
  const right = Buffer.from(supplied);
  return left.length === right.length && timingSafeEqual(left, right);
}

function preparePublicKey(input = {}, nodeId) {
  const pem = String(input.public_key_pem || '');
  if (!pem || pem.length > 8192) return { ok:false, status:400, reason:'ed25519_public_key_pem_required' };
  try {
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') return { ok:false, status:400, reason:'registered_key_must_be_ed25519' };
    const der = key.export({ type:'spki', format:'der' });
    return {
      ok:true,
      key:{
        key_id:randomUUID(),
        node_id:nodeId,
        algorithm:'Ed25519',
        public_key_pem:key.export({ type:'spki', format:'pem' }),
        fingerprint:createHash('sha256').update(der).digest('hex'),
        metadata:{ enrollment_source:'owner_authenticated_api' }
      }
    };
  } catch {
    return { ok:false, status:400, reason:'invalid_ed25519_public_key' };
  }
}

export function createNodeAttestationApi(options = {}) {
  const store = options.store || createSupabaseNodeAttestationStore(options);
  const controlToken = String(options.controlToken || '');
  const service = createNodeAttestationService({
    store,
    evidenceVerifier:options.evidenceVerifier,
    clock:options.clock,
    challengeTtlMs:options.challengeTtlMs
  });
  const owner = headers => bearerMatches(headers, controlToken)
    ? { id:'control-token-owner', role:'owner', authenticated:true, verified:true }
    : null;

  async function enrollKey(headers, nodeId, input = {}) {
    const principal = owner(headers);
    if (!principal) return { ok:false, status:401, reason:'control_authentication_required' };
    const prepared = preparePublicKey(input, nodeId);
    if (!prepared.ok) return prepared;
    if (typeof store.enrollKey !== 'function') return { ok:false, status:503, reason:'durable_key_store_unavailable' };
    try {
      const result = await store.enrollKey(prepared.key);
      return result?.ok
        ? { ok:true, key:{ key_id:prepared.key.key_id, node_id:nodeId, algorithm:'Ed25519', fingerprint:prepared.key.fingerprint } }
        : { ok:false, status:result?.status || 503, reason:result?.reason || 'key_enrollment_failed' };
    } catch {
      return { ok:false, status:503, reason:'key_enrollment_failed' };
    }
  }

  async function rotateKey(headers, nodeId, oldKeyId, input = {}) {
    const principal = owner(headers);
    if (!principal) return { ok:false, status:401, reason:'control_authentication_required' };
    const prepared = preparePublicKey(input, nodeId);
    if (!prepared.ok) return prepared;
    if (typeof store.rotateKey !== 'function') return { ok:false, status:503, reason:'durable_key_store_unavailable' };
    try {
      const result = await store.rotateKey(String(oldKeyId || ''), prepared.key);
      return result?.ok
        ? { ok:true, key:{ key_id:prepared.key.key_id, node_id:nodeId, algorithm:'Ed25519', fingerprint:prepared.key.fingerprint } }
        : { ok:false, status:result?.status || 503, reason:result?.reason || 'key_rotation_failed' };
    } catch {
      return { ok:false, status:503, reason:'key_rotation_failed' };
    }
  }

  async function revokeKey(headers, nodeId, keyId) {
    if (!owner(headers)) return { ok:false, status:401, reason:'control_authentication_required' };
    if (typeof store.getActiveNodeKey !== 'function' || typeof store.revokeKey !== 'function') return { ok:false, status:503, reason:'durable_key_store_unavailable' };
    try {
      const active = await store.getActiveNodeKey(nodeId, String(keyId || ''));
      if (!active?.ok) return { ok:false, status:active?.status || 503, reason:active?.reason || 'node_key_lookup_failed' };
      if (!active.key?.active) return { ok:false, status:404, reason:'active_node_key_not_found' };
      const result = await store.revokeKey(String(keyId || ''));
      return result?.ok
        ? { ok:true, node_id:nodeId, key_id:keyId }
        : { ok:false, status:result?.status || 503, reason:result?.reason || 'key_revocation_failed' };
    } catch {
      return { ok:false, status:503, reason:'key_revocation_failed' };
    }
  }

  async function createChallenge(headers, input = {}) {
    const principal = owner(headers);
    if (!principal) return { ok:false, status:401, reason:'control_authentication_required' };
    return service.createChallenge({ ...input, principal });
  }

  async function submitAttestation(nodeId, input = {}) {
    if (String(input?.statement?.node_id || '') !== String(nodeId || '')) {
      return { ok:false, status:400, reason:'attestation_node_route_mismatch' };
    }
    return service.submitAttestation(input);
  }

  return {
    store,
    service,
    contract:{ owner_auth:'control_bearer_token', key_algorithm:'Ed25519', challenge_ttl_max_ms:60_000, independent_evidence_required:true, production_ready:false },
    enrollKey,
    rotateKey,
    revokeKey,
    createChallenge,
    submitAttestation
  };
}
