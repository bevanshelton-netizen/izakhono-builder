import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { signedPayload, verifyCapacityTelemetry } from './runtime-capacity-verifier.mjs';

const now = Date.parse('2027-01-02T14:00:00.000Z');
const secret = 'test-only-secret-with-at-least-32-characters';
const binding = {
  logicalNodeId: 'NODE01',
  bindingId: 'binding-node01-a',
  host: { resourceId: 'owned-resource-01' },
  authority: { ownerVerified: true, adminAuthorityVerified: true },
  status: 'READY',
  roles: ['RUNTIME'],
  evidence: { healthAt: new Date(now - 5_000).toISOString(), releaseId: 'release-abc' },
};

function signedTelemetry(overrides = {}) {
  const value = {
    schema: 'izakhono.runtime-capacity-telemetry/v1',
    logicalNodeId: 'NODE01',
    executionResourceId: 'owned-resource-01',
    bindingId: 'binding-node01-a',
    observedAt: new Date(now - 5_000).toISOString(),
    expiresAt: new Date(now + 60_000).toISOString(),
    capacity: {
      totalSlots: 50,
      availableSlots: 42,
      slotProfile: 'runtime-general-v1',
      measurementId: 'measurement-001',
    },
    attestation: {
      issuer: 'fortress-runtime-agent',
      keyRef: 'fortress://runtime/capacity-key',
      algorithm: 'HMAC-SHA256',
      signature: '',
    },
    ...overrides,
  };
  value.attestation.signature = crypto.createHmac('sha256', secret).update(signedPayload(value)).digest('hex');
  return value;
}

const deps = {
  binding,
  keyResolver: (keyRef, issuer) => keyRef.startsWith('fortress://') && issuer === 'fortress-runtime-agent' ? secret : null,
  now,
};

{
  const seen = new Set();
  const result = verifyCapacityTelemetry({ ...deps, telemetry: signedTelemetry(), seenMeasurementIds: seen });
  assert.equal(result.status, 'verified');
  assert.equal(result.totalSlots, 50);
  assert.equal(seen.has('measurement-001'), true);
  assert.equal(verifyCapacityTelemetry({ ...deps, telemetry: signedTelemetry(), seenMeasurementIds: seen }).reason, 'capacity-measurement-replay-detected');
}
{
  const telemetry = signedTelemetry();
  telemetry.capacity.availableSlots = 51;
  assert.equal(verifyCapacityTelemetry({ ...deps, telemetry }).reason, 'capacity-measurement-invalid');
}
{
  const telemetry = signedTelemetry();
  telemetry.attestation.signature = '0'.repeat(64);
  assert.equal(verifyCapacityTelemetry({ ...deps, telemetry }).reason, 'capacity-attestation-signature-invalid');
}
{
  const telemetry = signedTelemetry({ bindingId: 'other-binding' });
  telemetry.attestation.signature = crypto.createHmac('sha256', secret).update(signedPayload(telemetry)).digest('hex');
  assert.equal(verifyCapacityTelemetry({ ...deps, telemetry }).reason, 'execution-binding-not-approved-or-healthy');
}
{
  const telemetry = signedTelemetry({ observedAt: new Date(now - 120_000).toISOString() });
  telemetry.attestation.signature = crypto.createHmac('sha256', secret).update(signedPayload(telemetry)).digest('hex');
  assert.equal(verifyCapacityTelemetry({ ...deps, telemetry }).reason, 'capacity-telemetry-stale-or-out-of-window');
}
{
  const seen = new Set();
  assert.equal(verifyCapacityTelemetry({ ...deps, telemetry: signedTelemetry(), binding: { ...binding, status: 'APPROVED' }, seenMeasurementIds: seen }).reason, 'execution-binding-not-approved-or-healthy');
}
{
  assert.equal(verifyCapacityTelemetry({ ...deps, telemetry: signedTelemetry(), keyResolver: () => null }).reason, 'fortress-verification-key-unavailable');
}

console.log('Runtime capacity verifier tests passed.');
