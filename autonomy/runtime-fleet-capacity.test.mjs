import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { aggregateApprovedCapacity } from './runtime-fleet-capacity.mjs';
import { canonicalizeCapacityPayload } from './runtime-capacity-attestation.mjs';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const trustedKeys = { fleetTest: publicKey.export({ type: 'spki', format: 'pem' }) };
const now = Date.parse('2027-01-02T14:00:00.000Z');
const bindings = [
  { bindingId: 'b1', resourceId: 'r1', capacityPoolId: 'pool1', logicalNodeId: 'NODE01', ownerApproved: true, status: 'approved' },
  { bindingId: 'b2', resourceId: 'r2', capacityPoolId: 'pool2', logicalNodeId: 'NODE02', ownerApproved: true, status: 'approved' },
];
function sign(payload) {
  return {
    payload,
    keyId: 'fleetTest',
    signature: crypto.sign(null, Buffer.from(JSON.stringify(canonicalizeCapacityPayload(payload))), privateKey).toString('base64'),
  };
}
function capacity(binding, totalSlots) {
  return sign({
    schema: 'izakhono.runtime-capacity-attestation/v1',
    ...binding,
    healthStatus: 'healthy',
    totalSlots,
    observedAt: new Date(now - 5000).toISOString(),
    expiresAt: new Date(now + 55000).toISOString(),
  });
}
function inventory(items = bindings, version = 1) {
  return sign({
    schema: 'izakhono.runtime-inventory-snapshot/v1',
    inventoryId: 'inventory-test',
    version,
    issuedAt: new Date(now - 5000).toISOString(),
    expiresAt: new Date(now + 55000).toISOString(),
    bindings: items,
  });
}

const evidence = [capacity(bindings[0], 30), capacity(bindings[1], 20)];
const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'izakhono-fleet-capacity-'));
const ledgerPath = path.join(directory, 'inventory-versions.json');
try {
  const fleet = await aggregateApprovedCapacity({
    attestations: evidence, inventoryEnvelope: inventory(), trustedKeys, ledgerPath, now,
  });
  assert.equal(fleet.totalSlots, 50);
  assert.equal(fleet.bindingCount, 2);
  assert.equal(fleet.inventoryVersion, 1);

  await assert.rejects(
    aggregateApprovedCapacity({ attestations: evidence, inventoryEnvelope: inventory(), trustedKeys, ledgerPath, now }),
    /replay detected/,
  );
  await assert.rejects(
    aggregateApprovedCapacity({ attestations: evidence, inventoryEnvelope: inventory(bindings, 0), trustedKeys, ledgerPath, now }),
    /identity, version and bindings/,
  );
  await assert.rejects(
    aggregateApprovedCapacity({ attestations: [evidence[0], evidence[0]], inventoryEnvelope: inventory(bindings, 2), trustedKeys, ledgerPath, now }),
    /duplicate capacity attestation/,
  );
  await assert.rejects(
    aggregateApprovedCapacity({ attestations: evidence, inventoryEnvelope: inventory([bindings[0], { ...bindings[1], capacityPoolId: 'pool1' }], 2), trustedKeys, ledgerPath, now }),
    /duplicate resource/,
  );
  await assert.rejects(
    aggregateApprovedCapacity({ attestations: [evidence[0]], inventoryEnvelope: inventory(bindings, 2), trustedKeys, ledgerPath, now }),
    /cover every approved binding/,
  );
  await assert.rejects(
    aggregateApprovedCapacity({ attestations: [capacity({ ...bindings[0], resourceId: 'unlisted' }, 30), evidence[1]], inventoryEnvelope: inventory(bindings, 2), trustedKeys, ledgerPath, now }),
    /does not match authenticated inventory/,
  );
  await assert.rejects(
    aggregateApprovedCapacity({ attestations: evidence, inventoryEnvelope: inventory(bindings.map(b => ({ ...b, ownerApproved: false })), 2), trustedKeys, ledgerPath, now }),
    /not owner-approved/,
  );
  await assert.rejects(
    aggregateApprovedCapacity({ attestations: evidence, inventoryEnvelope: inventory(bindings, 2), trustedKeys, now }),
    /durable inventory version ledgerPath is required/,
  );

  const ledger = JSON.parse(await fs.readFile(ledgerPath, 'utf8'));
  assert.equal(ledger.entries['inventory-test'].version, 1);
  console.log('Runtime fleet capacity aggregation tests passed.');
} finally {
  await fs.rm(directory, { recursive: true, force: true });
}
