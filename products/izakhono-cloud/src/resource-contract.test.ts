import assert from "node:assert/strict";
import { assertTransition, transitionResource, validateCloudResource, validateInstanceSpec } from "./resource-contract";
import { collectInventory, createDryRunPlan } from "./inventory";
import type { ProviderContext, ReadOnlyProviderAdapter } from "./provider-adapter";

const validSpec = {
  imageId: "img-approved",
  flavorId: "small-v1",
  vcpus: 2,
  memoryMiB: 2048,
  rootDiskGiB: 20,
  networkIds: ["net-private"],
  billingMode: "hourly" as const
};
assert.deepEqual(validateInstanceSpec(validSpec), []);
assert.ok(validateInstanceSpec({ ...validSpec, vcpus: 0 }).some(x => x.path === "spec.vcpus"));
assert.ok(validateInstanceSpec({ ...validSpec, networkIds: "net-private" }).some(x => x.path === "spec.networkIds"));

const resource = {
  id: "ins_1", tenantId: "ten_1", projectId: "prj_1", kind: "compute.instance" as const,
  name: "test", regionId: "region-test", desiredState: "present" as const,
  lifecycleState: "requested" as const, spec: validSpec,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", version: 1,
  providerBinding: { adapterId: "adapter-test", providerResourceId: "external-1" }
};
assert.deepEqual(validateCloudResource(resource), []);
assert.ok(validateCloudResource({ ...resource, version: 0 }).some(x => x.path === "version"));
assert.ok(validateCloudResource({ ...resource, lifecycleState: "not-a-state" }).some(x => x.path === "lifecycleState"));

assert.doesNotThrow(() => assertTransition("requested", "pending"));
assert.throws(() => assertTransition("deleted", "active"));
const transitioned = transitionResource(resource, "pending", "2026-01-01T00:01:00.000Z");
assert.equal(transitioned.version, 2);
assert.equal(transitioned.lifecycleState, "pending");
assert.equal(resource.lifecycleState, "requested", "transition must not mutate input");

const plan = createDryRunPlan({
  tenantId: "ten_1", projectId: "prj_1", regionId: "region-test", kind: "compute.instance",
  requestedCapabilities: ["ipv6"], inventoryObservedAt: "2026-01-01T00:00:00.000Z",
  inventoryResourceKinds: ["compute.instance"], inventoryFeatures: [], priceAvailable: true, quotaAvailable: true
});
assert.equal(plan.mode, "dry_run");
assert.equal(plan.permittedToProceed, false);
assert.ok(plan.blockers.includes("CAPABILITY_UNSUPPORTED:ipv6"));
assert.equal(plan.providerMutationPerformed, false);

const readyPlan = createDryRunPlan({
  tenantId: "ten_1", projectId: "prj_1", regionId: "region-test", kind: "compute.instance",
  requestedCapabilities: [], inventoryObservedAt: "2026-01-01T00:00:00.000Z",
  inventoryResourceKinds: ["compute.instance"], inventoryFeatures: [], priceAvailable: true, quotaAvailable: true
});
assert.equal(readyPlan.permittedToProceed, true);
assert.equal(readyPlan.providerMutationPerformed, false);

const context: ProviderContext = {
  requestId: "req-1", tenantRef: "ten_1", projectRef: "prj_1",
  region: "region-test", credentialRef: "credential-reference-only"
};
async function testInventory(): Promise<void> {\nlet listCalls = 0;
const adapter: ReadOnlyProviderAdapter = {
  id: "adapter-test",
  async discoverCapabilities() { throw new Error("not needed in this test"); },
  async getResource() { throw new Error("not needed in this test"); },
  async healthCheck() { return { healthy: true, checkedAt: "2026-01-01T00:00:00.000Z" }; },
  async listResources(_context, cursor) {
    listCalls += 1;
    if (!cursor) return {
      items: [{ externalId: "external-1", kind: "compute.instance", providerState: "ACTIVE", region: "region-test", observedAt: "2026-01-01T00:00:00.000Z" }],
      nextCursor: "page-2"
    };
    return {
      items: [{ externalId: "external-2", kind: "compute.instance", providerState: "ACTIVE", region: "region-test", observedAt: "2026-01-01T00:00:01.000Z" }]
    };
  }
};
const inventory = await collectInventory(adapter, context, [
  resource,
  { ...resource, id: "ins_other_tenant", tenantId: "ten_other", providerBinding: { adapterId: "adapter-test", providerResourceId: "external-2" } }
]);
assert.equal(inventory.pagesRead, 2);
assert.equal(listCalls, 2);
assert.equal(inventory.observations.length, 2);
assert.equal(inventory.observations[0].classification, "managed");
assert.equal(inventory.observations[0].mappedResourceId, "ins_1");
assert.equal(inventory.observations[1].classification, "unmanaged", "cross-tenant binding must not be accepted");

await assert.rejects(
  collectInventory({ ...adapter, async listResources(_context, cursor) { return { items: [], nextCursor: cursor ?? "same" }; } }, context, [], { maxPages: 3 }),
  /repeated pagination cursor/
);

console.log("IZAKHONO CLOUD resource contract tests: PASS");\n}\n\ntestInventory().catch(error => {\n  console.error(error);\n  process.exitCode = 1;\n});
