import assert from "node:assert/strict";
import { assertTransition, transitionResource, validateInstanceSpec } from "./resource-contract";
import { createDryRunPlan } from "./inventory";

const validSpec = {
  imageId: "img-approved",
  flavorId: "small-v1",
  vcpus: 2,
  memoryMiB: 2048,
  rootDiskGiB: 20,
  networkIds: ["net-private"],
  billingMode: "hourly"
};
assert.deepEqual(validateInstanceSpec(validSpec), []);
assert.ok(validateInstanceSpec({ ...validSpec, vcpus: 0 }).some(x => x.path === "spec.vcpus"));
assert.ok(validateInstanceSpec({ ...validSpec, networkIds: "net-private" }).some(x => x.path === "spec.networkIds"));

assert.doesNotThrow(() => assertTransition("requested", "pending"));
assert.throws(() => assertTransition("deleted", "active"));
const resource = {
  id: "ins_1", tenantId: "ten_1", projectId: "prj_1", kind: "compute.instance" as const,
  name: "test", regionId: "region-test", desiredState: "present" as const,
  lifecycleState: "requested" as const, spec: validSpec,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", version: 1
};
const transitioned = transitionResource(resource, "pending", "2026-01-01T00:01:00.000Z");
assert.equal(transitioned.version, 2);
assert.equal(transitioned.lifecycleState, "pending");
assert.equal(resource.lifecycleState, "requested", "transition must not mutate input");

const plan = createDryRunPlan({
  tenantId: "ten_1", projectId: "prj_1", regionId: "region-test", kind: "compute.instance",
  requestedCapabilities: ["ipv6"], inventoryObservedAt: "2026-01-01T00:00:00.000Z",
  inventoryCapabilities: ["compute.instance"], priceAvailable: true, quotaAvailable: true
});
assert.equal(plan.mode, "dry_run");
assert.equal(plan.permittedToProceed, false);
assert.ok(plan.blockers.includes("CAPABILITY_UNSUPPORTED:ipv6"));
assert.equal(plan.providerMutationPerformed, false);

const readyPlan = createDryRunPlan({
  tenantId: "ten_1", projectId: "prj_1", regionId: "region-test", kind: "compute.instance",
  requestedCapabilities: [], inventoryObservedAt: "2026-01-01T00:00:00.000Z",
  inventoryCapabilities: ["compute.instance"], priceAvailable: true, quotaAvailable: true
});
assert.equal(readyPlan.permittedToProceed, true);
assert.equal(readyPlan.providerMutationPerformed, false);

console.log("IZAKHONO CLOUD resource contract tests: PASS");
