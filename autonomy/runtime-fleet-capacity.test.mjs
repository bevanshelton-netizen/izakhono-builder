import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { aggregateApprovedCapacity } from './runtime-fleet-capacity.mjs';
import { canonicalizeCapacityPayload } from './runtime-capacity-attestation.mjs';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const trustedKeys = { fleetTest: publicKey.export({ type: 'spki', format: 'pem' }) };
const now = Date.parse('2027-01-02T14:00:00.000Z');
const bindings = [
  { bindingId: 'b1', resourceId: 'r1', capacityPoolId: 'pool1', logicalNodeId: 'NODE01', ownerApproved: true, status: 'approved' },
  { bindingId: 'b2', resourceId: 'r2', capacityPoolId: 'pool2', logicalNodeId: 'NODE02', ownerApproved: true, status: 'approved' },
];
function envelope(binding, totalSlots) {
  const payload = {
    schema: 'izakhono.runtime-capacity-attestation/v1',
    ...binding,
    healthStatus: 'healthy',
    totalSlots,
    observedAt: new Date(now - 5000).toISOString(),
    expiresAt: new Date(now + 55000).toISOString(),
  };
  return {
    payload,
    keyId: 'fleetTest',
    signature: crypto.sign(null, Buffer.from(JSON.stringify(canonicalizeCapacityPayload(payload))), privateKey).toString('base64'),
  };
}
const evidence = [envelope(bindings[0], 30), envelope(bindings[1], 20)];\nconst inventoryPayload = { schema: 'izakhono.runtime-inventory-snapshot/v1', inventoryId: 'inventory-test', version: 1, issuedAt: new Date(now - 5000).toISOString(), expiresAt: new Date(now + 55000).toISOString(), bindings };\nconst inventoryEnvelope = { payload: inventoryPayload, keyId: 'fleetTest', signature: crypto.sign(null, Buffer.from(JSON.stringify(canonicalizeCapacityPayload(inventoryPayload))), privateKey).toString('base64') };\nconst signedInventory = (items) => { const payload = { ...inventoryPayload, bindings: items }; return { payload, keyId: 'fleetTest', signature: crypto.sign(null, Buffer.from(JSON.stringify(canonicalizeCapacityPayload(payload))), privateKey).toString('base64') }; };
const fleet = aggregateApprovedCapacity({ attestations: evidence, inventoryEnvelope, trustedKeys, now });
assert.equal(fleet.totalSlots, 50);
assert.equal(fleet.bindingCount, 2);
assert.throws(() => aggregateApprovedCapacity({ attestations: evidence, trustedKeys, now }), /signed authenticated inventory snapshot/);
assert.throws(() => aggregateApprovedCapacity({ attestations: [evidence[0], evidence[0]], inventoryEnvelope, trustedKeys, now }), /duplicate capacity attestation/);
assert.throws(() => aggregateApprovedCapacity({ attestations: evidence, inventoryEnvelope: signedInventory([bindings[0], { ...bindings[1], capacityPoolId: 'pool1' }]), trustedKeys, now }), /duplicate resource/);
assert.throws(() => aggregateApprovedCapacity({ attestations: [evidence[0]], inventoryEnvelope, trustedKeys, now }), /cover every approved binding/);
assert.throws(() => aggregateApprovedCapacity({ attestations: [envelope({ ...bindings[0], resourceId: 'unlisted' }, 30), evidence[1]], inventoryEnvelope, trustedKeys, now }), /does not match authenticated inventory/);
assert.throws(() => aggregateApprovedCapacity({ attestations: evidence, inventoryEnvelope: signedInventory(bindings.map(b => ({ ...b, ownerApproved: false })) ), trustedKeys, now }), /not owner-approved/);
console.log('Runtime fleet capacity aggregation tests passed.');
