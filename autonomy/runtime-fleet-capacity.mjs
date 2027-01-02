import { verifyCapacityAttestation } from './runtime-capacity-attestation.mjs';
import { verifyInventorySnapshot } from './runtime-inventory-snapshot.mjs';
import { acceptInventoryVersion } from './runtime-inventory-version-ledger.mjs';

/**
 * Verify one signed authoritative inventory snapshot and exactly one signed
 * capacity observation for each approved binding. The durable version ledger
 * is updated only after all evidence has passed validation.
 */
export async function aggregateApprovedCapacity({
  attestations = [],
  inventoryEnvelope,
  trustedKeys = {},
  ledgerPath,
  now = Date.now(),
  maxAgeMs = 120_000,
} = {}) {
  const inventory = verifyInventorySnapshot(inventoryEnvelope, { trustedKeys, now, maxAgeMs });
  if (!Array.isArray(inventory.bindings)) {
    throw new Error('signed inventory snapshot bindings must be an array');
  }
  if (typeof ledgerPath !== 'string' || !ledgerPath.trim()) {
    throw new Error('durable inventory version ledgerPath is required');
  }
  if (!Array.isArray(attestations)) {
    throw new Error('capacity attestations must be an array');
  }

  const approvedBindings = inventory.bindings;
  const bindingsById = new Map();
  const approvedResources = new Set();
  const approvedPools = new Set();
  const approvedNodes = new Set();

  for (const binding of approvedBindings) {
    if (!binding || binding.ownerApproved !== true || binding.status !== 'approved') {
      throw new Error('inventory contains a binding that is not owner-approved');
    }
    for (const field of ['bindingId', 'resourceId', 'capacityPoolId', 'logicalNodeId']) {
      if (typeof binding[field] !== 'string' || !binding[field].trim()) {
        throw new Error(`approved inventory binding ${field} is required`);
      }
    }
    if (bindingsById.has(binding.bindingId) || approvedResources.has(binding.resourceId) ||
        approvedPools.has(binding.capacityPoolId) || approvedNodes.has(binding.logicalNodeId)) {
      throw new Error('authenticated inventory contains duplicate resource, pool, binding, or logical node');
    }
    bindingsById.set(binding.bindingId, binding);
    approvedResources.add(binding.resourceId);
    approvedPools.add(binding.capacityPoolId);
    approvedNodes.add(binding.logicalNodeId);
  }

  if (attestations.length !== approvedBindings.length) {
    throw new Error('capacity evidence must cover every approved binding exactly once');
  }
  const seenBindings = new Set();
  let totalSlots = 0;
  const verified = [];

  for (const envelope of attestations) {
    const evidence = verifyCapacityAttestation(envelope, { trustedKeys, now, maxAgeMs });
    const binding = bindingsById.get(evidence.bindingId);
    if (!binding) throw new Error('attestation does not match an approved inventory binding');
    if (seenBindings.has(evidence.bindingId)) throw new Error('duplicate capacity attestation for binding');
    if (binding.resourceId !== evidence.resourceId ||
        binding.capacityPoolId !== evidence.capacityPoolId ||
        binding.logicalNodeId !== evidence.logicalNodeId) {
      throw new Error('attested resource identity does not match authenticated inventory');
    }
    seenBindings.add(evidence.bindingId);
    totalSlots += evidence.totalSlots;
    if (!Number.isSafeInteger(totalSlots)) throw new Error('aggregate capacity exceeds safe integer range');
    verified.push(evidence);
  }

  // Commit anti-replay state only after the complete inventory and capacity set validates.
  await acceptInventoryVersion(inventory, { ledgerPath, now });

  return Object.freeze({
    contract: 'izakhono.runtime-fleet-capacity/v1',
    verified: true,
    bindingCount: verified.length,
    uniqueCapacityPools: verified.length,
    totalSlots,
    observedAt: new Date(now).toISOString(),
    evidence: verified,
    inventoryId: inventory.inventoryId,
    inventoryVersion: inventory.version,
    source: 'signed-authoritative-inventory-and-signed-capacity-attestations',
  });
}
