import crypto from 'node:crypto';

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  }
  return value;
}

function validDate(value) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Verify a detached Ed25519 capacity attestation against an operator-managed
 * trust store. Public keys must come from protected IZAKHONO configuration,
 * never from the attestation itself or an untrusted request.
 */
export function verifyCapacityAttestation(attestation, {
  trustedKeys = {},
  now = Date.now(),
  maxAgeMs = 120_000,
  maxFutureSkewMs = 15_000,
} = {}) {
  if (!attestation || typeof attestation !== 'object') {
    throw new Error('capacity attestation is required');
  }
  const { payload, keyId, signature } = attestation;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('capacity attestation payload is required');
  }
  if (payload.schema !== 'izakhono.runtime-capacity-attestation/v1') {
    throw new Error('unsupported capacity attestation schema');
  }
  if (typeof keyId !== 'string' || !keyId || typeof trustedKeys[keyId] !== 'string') {
    throw new Error('capacity attestation signing key is not trusted');
  }
  if (typeof signature !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature)) {
    throw new Error('capacity attestation signature is malformed');
  }
  for (const field of ['bindingId', 'resourceId', 'capacityPoolId', 'logicalNodeId']) {
    if (typeof payload[field] !== 'string' || !payload[field].trim()) {
      throw new Error(`capacity attestation ${field} is required`);
    }
  }
  if (!['NODE01', 'NODE02', 'NODE03', 'NODE04'].includes(payload.logicalNodeId)) {
    throw new Error('capacity attestation logical node is not recognized');
  }
  if (payload.ownerApproved !== true || payload.healthStatus !== 'healthy') {
    throw new Error('capacity binding is not owner-approved and healthy');
  }
  if (!Number.isSafeInteger(payload.totalSlots) || payload.totalSlots < 1) {
    throw new Error('attested totalSlots must be a positive integer');
  }
  const observedAt = validDate(payload.observedAt);
  const expiresAt = validDate(payload.expiresAt);
  if (observedAt === null || expiresAt === null || expiresAt <= observedAt) {
    throw new Error('capacity attestation timestamps are invalid');
  }
  if (observedAt > now + maxFutureSkewMs) {
    throw new Error('capacity attestation observation is from the future');
  }
  if (now - observedAt > maxAgeMs || expiresAt <= now) {
    throw new Error('capacity attestation is stale or expired');
  }
  if (expiresAt - observedAt > maxAgeMs) {
    throw new Error('capacity attestation validity exceeds the permitted window');
  }

  let publicKey;
  try {
    publicKey = crypto.createPublicKey(trustedKeys[keyId]);
  } catch {
    throw new Error('trusted capacity signing key is invalid');
  }
  if (publicKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('capacity signing key must use Ed25519');
  }
  const message = Buffer.from(JSON.stringify(canonicalize(payload)));
  const signatureBytes = Buffer.from(signature, 'base64');
  if (!crypto.verify(null, message, publicKey, signatureBytes)) {
    throw new Error('capacity attestation signature verification failed');
  }

  return Object.freeze({
    verified: true,
    totalSlots: payload.totalSlots,
    bindingId: payload.bindingId,
    resourceId: payload.resourceId,
    capacityPoolId: payload.capacityPoolId,
    logicalNodeId: payload.logicalNodeId,
    observedAt: payload.observedAt,
    expiresAt: payload.expiresAt,
    keyId,
  });
}

export { canonicalize as canonicalizeCapacityPayload };
