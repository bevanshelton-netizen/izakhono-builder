import crypto from 'node:crypto';

const MAX_CLOCK_SKEW_MS = 30_000;
const DEFAULT_MAX_AGE_MS = 90_000;

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalize(value[key])]));
  }
  return value;
}

function signedPayload(telemetry) {
  const copy = structuredClone(telemetry);
  delete copy.attestation.signature;
  return JSON.stringify(canonicalize(copy));
}

function fail(reason) {
  return { status: 'waiting', reason, capacityVerified: false };
}

/**
 * Verify a signed capacity report against a currently approved execution binding.
 *
 * keyResolver(keyRef, issuer) must return the Fortress-managed secret as a
 * Buffer or string. seenMeasurementIds must be backed by durable, atomic
 * replay protection in the caller before this verifier is used operationally.
 */
export function verifyCapacityTelemetry({
  telemetry,
  binding,
  keyResolver,
  seenMeasurementIds = new Set(),
  now = Date.now(),
  maxAgeMs = DEFAULT_MAX_AGE_MS,
} = {}) {
  if (!telemetry || telemetry.schema !== 'izakhono.runtime-capacity-telemetry/v1') {
    return fail('unsupported-or-missing-capacity-schema');
  }
  if (!binding || typeof keyResolver !== 'function' || !(seenMeasurementIds instanceof Set)) {
    return fail('verification-dependencies-unavailable');
  }

  const capacity = telemetry.capacity;
  const attestation = telemetry.attestation;
  if (!telemetry.logicalNodeId || !telemetry.executionResourceId || !telemetry.bindingId ||
      !capacity || !attestation || attestation.algorithm !== 'HMAC-SHA256' ||
      !attestation.issuer || !attestation.keyRef || !/^[a-f0-9]{64}$/.test(attestation.signature || '')) {
    return fail('capacity-telemetry-shape-invalid');
  }
  if (!Number.isSafeInteger(capacity.totalSlots) || capacity.totalSlots < 1 ||
      !Number.isSafeInteger(capacity.availableSlots) || capacity.availableSlots < 0 ||
      capacity.availableSlots > capacity.totalSlots ||
      typeof capacity.slotProfile !== 'string' || !capacity.slotProfile ||
      typeof capacity.measurementId !== 'string' || !capacity.measurementId) {
    return fail('capacity-measurement-invalid');
  }

  const observedAt = Date.parse(telemetry.observedAt);
  const expiresAt = Date.parse(telemetry.expiresAt);
  const bindingHealthAt = Date.parse(binding.evidence?.healthAt || '');
  if (!Number.isFinite(observedAt) || !Number.isFinite(expiresAt) ||
      observedAt > now + MAX_CLOCK_SKEW_MS || now - observedAt > maxAgeMs ||
      expiresAt <= now || expiresAt <= observedAt) {
    return fail('capacity-telemetry-stale-or-out-of-window');
  }

  const bindingApproved = binding.logicalNodeId === telemetry.logicalNodeId &&
    binding.bindingId === telemetry.bindingId &&
    binding.host?.resourceId === telemetry.executionResourceId &&
    binding.authority?.ownerVerified === true &&
    binding.authority?.adminAuthorityVerified === true &&
    binding.status === 'READY' &&
    Array.isArray(binding.roles) && binding.roles.includes('RUNTIME') &&
    typeof binding.evidence?.releaseId === 'string' && binding.evidence.releaseId.length > 0 &&
    Number.isFinite(bindingHealthAt) && bindingHealthAt <= now + MAX_CLOCK_SKEW_MS &&
    now - bindingHealthAt <= maxAgeMs;
  if (!bindingApproved) return fail('execution-binding-not-approved-or-healthy');

  if (seenMeasurementIds.has(capacity.measurementId)) {
    return fail('capacity-measurement-replay-detected');
  }

  let key;
  try {
    key = keyResolver(attestation.keyRef, attestation.issuer);
  } catch {
    return fail('fortress-verification-key-unavailable');
  }
  if (!(typeof key === 'string' && key.length >= 32) &&
      !(Buffer.isBuffer(key) && key.length >= 32)) {
    return fail('fortress-verification-key-unavailable');
  }

  const expected = crypto.createHmac('sha256', key).update(signedPayload(telemetry)).digest();
  const supplied = Buffer.from(attestation.signature, 'hex');
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(expected, supplied)) {
    return fail('capacity-attestation-signature-invalid');
  }

  // In-memory deduplication is useful for tests/single-process callers only.
  // Production must provide durable, atomic replay storage around this call.
  seenMeasurementIds.add(capacity.measurementId);
  return {
    status: 'verified',
    capacityVerified: true,
    logicalNodeId: telemetry.logicalNodeId,
    executionResourceId: telemetry.executionResourceId,
    bindingId: telemetry.bindingId,
    totalSlots: capacity.totalSlots,
    availableSlots: capacity.availableSlots,
    slotProfile: capacity.slotProfile,
    measurementId: capacity.measurementId,
    observedAt: telemetry.observedAt,
    expiresAt: telemetry.expiresAt,
    replayProtection: 'caller-must-persist-atomically',
  };
}

export { signedPayload };
