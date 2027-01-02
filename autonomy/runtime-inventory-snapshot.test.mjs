import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyInventorySnapshot } from './runtime-inventory-snapshot.mjs';
import { canonicalizeCapacityPayload } from './runtime-capacity-attestation.mjs';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const trustedKeys = { inventoryTest: publicKey.export({ type: 'spki', format: 'pem' }) };
const now = Date.parse('2027-01-02T14:00:00.000Z');
const payload = {
  schema: 'izakhono.runtime-inventory-snapshot/v1',
  inventoryId: 'izakhono-owned-runtime-inventory',
  version: 17,
  issuedAt: new Date(now - 5000).toISOString(),
  expiresAt: new Date(now + 55000).toISOString(),
  bindings: [{ bindingId: 'b1', resourceId: 'r1', capacityPoolId: 'pool1', logicalNodeId: 'NODE01', ownerApproved: true, status: 'approved' }],
};
const envelope = {
  payload, keyId: 'inventoryTest',
  signature: crypto.sign(null, Buffer.from(JSON.stringify(canonicalizeCapacityPayload(payload))), privateKey).toString('base64'),
};
assert.equal(verifyInventorySnapshot(envelope, { trustedKeys, now }).version, 17);
assert.throws(() => verifyInventorySnapshot(null, { trustedKeys, now }), /required/);
assert.throws(() => verifyInventorySnapshot({ ...envelope, signature: Buffer.alloc(64).toString('base64') }, { trustedKeys, now }), /signature verification failed/);
assert.throws(() => verifyInventorySnapshot(envelope, { trustedKeys: {}, now }), /not trusted/);
assert.throws(() => verifyInventorySnapshot(envelope, { trustedKeys, now: now + 200000 }), /stale, expired/);
console.log('Runtime inventory snapshot tests passed.');
