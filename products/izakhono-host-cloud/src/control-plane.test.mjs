import test from "node:test";
import assert from "node:assert/strict";
import { HostCloudControlPlane, HostCloudError } from "./control-plane.mjs";

const scope = { tenantId: "tenant-a", projectId: "project-a" };
const createInput = (overrides = {}) => ({
  ...scope,
  name: "node01-runtime",
  sizeId: "mock-small",
  regionId: "mock-region-1",
  imageId: "ubuntu-24.04",
  idempotencyKey: "request-001",
  costApproval: { approved: true, amount: 7.3, currency: "USD", billingPeriod: "monthly" },
  ...overrides
});

test("catalogue and preview are available without provisioning", () => {
  const cloud = new HostCloudControlPlane();
  assert.equal(cloud.catalogue().regions.length, 1);
  assert.equal(cloud.previewInstance({ ...scope, sizeId: "mock-small" }).billable, false);
  assert.deepEqual(cloud.listInstances(scope), []);
});

test("instance creation requires exact explicit cost approval", () => {
  const cloud = new HostCloudControlPlane();
  assert.throws(() => cloud.createInstance(createInput({ costApproval: undefined })),
    (error) => error instanceof HostCloudError && error.code === "cost_approval_required");
  assert.throws(() => cloud.createInstance(createInput({
    costApproval: { approved: true, amount: 99, currency: "USD", billingPeriod: "monthly" }
  })), (error) => error.code === "cost_approval_required");
});

test("creation is idempotent and provider locator is not exposed", () => {
  const cloud = new HostCloudControlPlane();
  const first = cloud.createInstance(createInput());
  const second = cloud.createInstance(createInput());
  assert.equal(first.id, second.id);
  assert.equal(first.providerId, undefined);
  assert.equal(cloud.listInstances(scope).length, 1);
});

test("tenant and project boundaries hide resources", () => {
  const cloud = new HostCloudControlPlane();
  const resource = cloud.createInstance(createInput());
  assert.deepEqual(cloud.listInstances({ tenantId: "tenant-b", projectId: "project-b" }), []);
  assert.throws(() => cloud.powerInstance({
    tenantId: "tenant-b", projectId: "project-b", resourceId: resource.id, action: "power-off"
  }), (error) => error.code === "resource_not_found");
});

test("power actions and destructive confirmation are enforced", () => {
  const cloud = new HostCloudControlPlane();
  const resource = cloud.createInstance(createInput());
  assert.equal(cloud.powerInstance({ ...scope, resourceId: resource.id, action: "power-off" }).state, "stopped");
  assert.throws(() => cloud.deleteInstance({ ...scope, resourceId: resource.id }),
    (error) => error.code === "confirmation_required");
  assert.equal(cloud.deleteInstance({ ...scope, resourceId: resource.id, confirm: true }).state, "deleted");
  assert.equal(cloud.auditEvents(scope).length, 3);
});
