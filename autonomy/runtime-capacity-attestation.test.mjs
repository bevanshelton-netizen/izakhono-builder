import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyCapacityAttestation, canonicalizeCapacityPayload } from './runtime-capacity-attestation.mjs';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const trustedKeys = { 'runtime-fabric-test-key': publicKey.export({ type: 'spki', format: 'pem' }) };
const now = Date.parse('2027-01-02T14:00:00.000Z');
const payload = {
  schema: 'izakhono.runtime-capacity-attestation/v1',
  bindingId: 'binding-node01-approved',
  resourceId: 'owned-resource-001',\n  capacityPoolId: 'pool-node01',
  logicalNodeId: 'NODE01',
  ownerApproved: true,
  healthStatus: 'healthy',
  totalSlots: 50,
  observedAt: new Date(now - 10_000).toISOString(),
  expiresAt: new Date(now + 50_000).toISOString(),
};
const sign = (value) => ({
  payload: value,
  keyId: 'runtime-fabric-test-key',
  signature: crypto.sign(null, Buffer.from(JSON.stringify(canonicalizeCapacityPayload(value))), privateKey).toString('base64'),
});

const valid = verifyCapacityAttestation(sign(payload), { trustedKeys, now });
assert.equal(valid.verified, true);
assert.equal(valid.totalSlots, 50);
assert.equal(valid.logicalNodeId, 'NODE01');

assert.throws(() => verifyCapacityAttestation(null, { trustedKeys, now }), /required/);
assert.throws(() => verifyCapacityAttestation(sign({ ...payload, totalSlots: 0 }), { trustedKeys, now }), /positive integer/);
assert.throws(() => verifyCapacityAttestation(sign({ ...payload, ownerApproved: false }), { trustedKeys, now }), /owner-approved/);
assert.throws(() => verifyCapacityAttestation(sign({ ...payload, healthStatus: 'degraded' }), { trustedKeys, now }), /owner-approved/);
assert.throws(() => verifyCapacityAttestation(sign(payload), { trustedKeys: {}, now }), /not trusted/);
assert.throws(() => verifyCapacityAttestation({ ...sign(payload), signature: Buffer.alloc(64).toString('base64') }, { trustedKeys, now }), /signature verification failed/);
assert.throws(() => verifyCapacityAttestation(sign(payload), { trustedKeys, now: now + 200_000 }), /stale or expired/);
assert.throws(() => verifyCapacityAttestation(sign({ ...payload, expiresAt: new Date(now + 300_000).toISOString() }), { trustedKeys, now }), /validity exceeds/);
assert.throws(() => verifyCapacityAttestation(sign({ ...payload, logicalNodeId: 'NODE99' }), { trustedKeys, now }), /not recognized/);

console.log('Runtime capacity attestation tests passed.');
