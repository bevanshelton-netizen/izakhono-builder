import test from "node:test";
import assert from "node:assert/strict";
import { canAccessTenant, canAccessProject, assertTenantScope, assertProjectScope } from "../tenant-access.mjs";

test("tenant access is explicit and fails closed without scope claims", () => {
  assert.equal(canAccessTenant({ role: "admin" }, "tenant-a"), false);
  assert.equal(canAccessTenant({ tenantIds: ["tenant-a"] }, "tenant-a"), true);
  assert.equal(canAccessTenant({ tenantIds: ["tenant-a"] }, "tenant-b"), false);
  assert.throws(() => assertTenantScope({ tenantIds: ["tenant-a"] }, "tenant-b"), { code: "TENANT_SCOPE_DENIED" });
});

test("project access is bound to authorized tenant and optional project allowlist", () => {
  const principal = { tenantIds: ["tenant-a"], projectIds: ["project-1"] };
  assert.equal(canAccessProject(principal, { id: "project-1", tenantId: "tenant-a" }), true);
  assert.equal(canAccessProject(principal, { id: "project-2", tenantId: "tenant-a" }), false);
  assert.equal(canAccessProject({ tenantIds: ["tenant-a"], projectIds: [] }, { id: "project-2", tenantId: "tenant-a" }), false);
  assert.equal(canAccessProject(principal, { id: "project-1", tenantId: "tenant-b" }), false);
  assert.throws(() => assertProjectScope(principal, { id: "project-1", tenantId: "tenant-b" }), { code: "PROJECT_SCOPE_DENIED" });
});

test("tenant-wide project access requires an explicit tenant claim", () => {
  const principal = { tenantIds: ["tenant-a"] };
  assert.equal(canAccessProject(principal, { id: "project-x", tenantId: "tenant-a" }), true);
  assert.equal(canAccessProject(principal, { id: "project-x", tenantId: "tenant-b" }), false);
});
