import crypto from 'node:crypto';
import { canonicalizeCapacityPayload } from './runtime-capacity-attestation.mjs';

export function verifyInventorySnapshot(envelope, { trustedKeys = {}, now = Date.now(), maxAgeMs = 120_000 } = {}) {
  if (!envelope || typeof envelope !== 'object' || !envelope.payload) {
    throw new Error('signed authenticated inventory snapshot is required');
  }
  const { payload, keyId, signature } = envelope;
  if (payload.schema !== 'izakhono.runtime-inventory-snapshot/v1') {
    throw new Error('unsupported runtime inventory snapshot schema');
  }
  if (typeof keyId !== 'string' || typeof trustedKeys[keyId] !== 'string') {
    throw new Error('runtime inventory signing key is not trusted');
  }
  if (typeof payload.inventoryId !== 'string' || !payload.inventoryId.trim() ||
      !Number.isSafeInteger(payload.version) || payload.version < 1 ||
      !Array.isArray(payload.bindings)) {
    throw new Error('runtime inventory snapshot identity, version and bindings are required');
  }
  const issuedAt = Date.parse(payload.issuedAt || '');
  const expiresAt = Date.parse(payload.expiresAt || '');
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) ||
      issuedAt > now + 15_000 || now - issuedAt > maxAgeMs ||
      expiresAt <= now || expiresAt <= issuedAt || expiresAt - issuedAt > maxAgeMs) {
    throw new Error('runtime inventory snapshot is stale, expired or has invalid timestamps');
  }
  let publicKey;
  try { publicKey = crypto.createPublicKey(trustedKeys[keyId]); }
  catch { throw new Error('runtime inventory trusted key is invalid'); }
  if (publicKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('runtime inventory signing key must use Ed25519');
  }
  if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature) ||
      !crypto.verify(null, Buffer.from(JSON.stringify(canonicalizeCapacityPayload(payload))),
        publicKey, Buffer.from(signature, 'base64'))) {
    throw new Error('runtime inventory snapshot signature verification failed');
  }
  return Object.freeze({
    verified: true,
    inventoryId: payload.inventoryId,
    version: payload.version,
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt,
    bindings: payload.bindings,
  });
}
