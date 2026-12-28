import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import type { BuilderClock } from "./index.ts";
const require = createRequire(import.meta.url);
const { NativeBuilderCore, MemoryBuilderStore } = require("./index.ts") as typeof import("./index.ts");

const store = new MemoryBuilderStore();
let sequence = 0;
const clock: BuilderClock = {
  now: () => "2026-11-04T08:00:00.000Z",
  id: () => `test_${++sequence}`,
};
const core = new NativeBuilderCore(store, clock);

await core.registerProject({
  id: "demo-app",
  name: "Demo App",
  description: "Builder core test project",
  sourceOfTruth: "izakhono_internal",
  status: "editable",
  dependencies: [],
});

const routine = await core.requestBuild({
  projectId: "demo-app",
  instruction: "Add a contact page",
  requestedBy: "owner",
  risk: "routine",
});
assert.equal(routine.status, "queued");
assert.equal(routine.requiresApproval, false);
assert.equal(routine.platformStack, undefined, "legacy build requests remain compatible");
await core.advance(routine.id, "planning", "Plan created.");
await core.advance(routine.id, "running", "Worker started.");
await core.advance(routine.id, "testing", "Tests started.");
await core.advance(routine.id, "packaging", "Release packaged.");
await core.advance(routine.id, "succeeded", "Local validation succeeded.");

const tenantStore = new MemoryBuilderStore("tenant-demo");
const tenantCore = new NativeBuilderCore(tenantStore, clock);
await tenantCore.registerProject({
  id: "demo-app", name: "Demo App", description: "Tenant scoped test project",
  sourceOfTruth: "izakhono_internal", status: "editable", dependencies: [],
});
const planned = await tenantCore.requestBuild({
  projectId: "demo-app",
  instruction: "Build a customer portal with checkout",
  requestedBy: "owner",
  risk: "routine",
  tenantId: "tenant-demo",
  applicationKind: "commerce",
  requestedFeatures: ["payments"],
  applicationName: "Demo Customer Store",
  applicationBrief: "A customer storefront with checkout and order tracking.",
});
assert.ok(planned.applicationBlueprint, "new scoped builds receive an application blueprint");
assert.equal(planned.applicationBlueprint?.name, "Demo Customer Store");
assert.ok(planned.applicationBlueprint?.pages.some(item => item.route === "/cart"));
assert.ok(planned.applicationBlueprint?.entities.every(item => item.tenantScoped));
assert.ok(planned.platformStack, "new scoped builds receive a platform plan");
assert.equal(planned.platformStack?.tenantId, "tenant-demo");
assert.equal(planned.tenantId, "tenant-demo", "job scope is inherited from its owning project");
const scopedRoutine = await tenantCore.requestBuild({
  projectId: "demo-app", instruction: "Update a tenant-owned page", requestedBy: "tenant-admin", risk: "routine",
});
assert.equal(scopedRoutine.tenantId, "tenant-demo", "ordinary jobs inherit trusted store scope without trusting request tenant fields");
assert.equal(scopedRoutine.platformStack, undefined);
await assert.rejects(
  () => core.requestBuild({
    projectId: "demo-app", instruction: "Cross-tenant access attempt", requestedBy: "intruder", risk: "routine", tenantId: "tenant-demo", applicationKind: "commerce",
  }),
  (error: unknown) => error instanceof Error && "code" in error && error.code === "TENANT_SCOPE_MISMATCH",
);
assert.equal(planned.platformStack?.securityDefaults.tenantIsolation, true);
assert.ok(!planned.platformStack?.executionOrder.includes("payments"), "payments stay disabled without a trusted gateway adapter");
assert.ok(planned.platformStack?.blockers.some(item => item.includes("no approved gateway")));
assert.equal(planned.requiresApproval, false, "unconfigured payment capability is not activated");

const paymentStore = new MemoryBuilderStore("tenant-payments");
const configuredPaymentCore = new NativeBuilderCore(paymentStore, clock, {
  isPaymentGatewayConfigured: async tenantId => tenantId === "tenant-payments",
});
await configuredPaymentCore.registerProject({
  id: "demo-app", name: "Payments Demo", description: "Payment tenant project",
  sourceOfTruth: "izakhono_internal", status: "editable", dependencies: [],
});
const paymentEnabled = await configuredPaymentCore.requestBuild({
  projectId: "demo-app",
  instruction: "Add approved checkout",
  requestedBy: "owner",
  risk: "routine",
  tenantId: "tenant-payments",
  applicationKind: "commerce",
  requestedFeatures: ["payments"],
});
assert.ok(paymentEnabled.platformStack?.executionOrder.includes("payments"));
assert.ok(paymentEnabled.applicationBlueprint?.platformFeatures.includes("payments"));
assert.equal(paymentEnabled.requiresApproval, true, "payment capability requires explicit approval");

await assert.rejects(
  () => core.requestBuild({
    projectId: "demo-app", instruction: "Incomplete platform scope", requestedBy: "owner", risk: "routine", tenantId: "tenant-only",
  }),
  (error: unknown) => error instanceof Error && error.message.includes("must be supplied together"),
);

const sensitive = await core.requestBuild({
  projectId: "demo-app",
  instruction: "Change payment settlement destination",
  requestedBy: "owner",
  risk: "financial",
  productionRelease: true,
});
assert.equal(sensitive.requiresApproval, true);
await core.advance(sensitive.id, "planning", "Plan created.");
await core.advance(sensitive.id, "awaiting_approval", "Owner approval required.");
await assert.rejects(
  () => core.approveJob(sensitive.id, "owner"),
  /distinct authorised approver/,
);
await assert.rejects(
  () => core.advance(sensitive.id, "running", "Attempt to bypass approval."),
  /not permitted|Approval is required/,
);
const approved = await core.approveJob(sensitive.id, "independent-admin");
assert.equal(approved.status, "running");
assert.equal(approved.approvedBy, "independent-admin");

console.log("IZAKHONO Native Builder Core: all tests passed.");
