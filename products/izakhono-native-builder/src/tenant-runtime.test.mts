import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import type { CustomerAuthDB } from "../../../src/customer-auth.js";
import type { D1Database } from "./d1-store.js";
import type { BuilderClock } from "./index.js";
const require = createRequire(import.meta.url);
const { createTenantScopedBuilderRuntime } = require("./tenant-runtime.ts") as typeof import("./tenant-runtime.js");

class MembershipDb implements D1Database, CustomerAuthDB {
  allowedTenant = "tenant-verified";
  customerStatus = "active";
  membershipRole: "owner" | "admin" | "member" | "viewer" = "admin";
  prepare(sql: string) {
    let values: unknown[] = [];
    const self = this;
    return {
      bind(...args: unknown[]) { values = args; return this; },
      async first<T>() {
        if (sql.includes("FROM builder_customer_sessions")) {
          if (String(values[0]).length !== 64 || self.customerStatus !== "active") return null;
          return {
            id: "customer-verified", email: "admin@example.test", display_name: "Admin",
            organization: "Verified Tenant", status: "active", session_id: "session-1",
          } as T;
        }
        if (!sql.includes("FROM builder_tenant_memberships")) return null;
        if (values[0] !== "customer-verified" || values[1] !== self.allowedTenant) return null;
        return { tenant_id: self.allowedTenant, tenant_name: "Verified Tenant", role: self.membershipRole } as T;
      },
      async all<T>() { return { results: [] as T[] }; },
      async run() { return {}; },
    };
  }
}
const db = new MembershipDb();
const sessionToken = "a".repeat(64);
const clock: BuilderClock = {
  now: () => "2026-12-29T10:00:00.000Z",
  id: () => "tenant-runtime-test-job",
};
const runtime = await createTenantScopedBuilderRuntime(db, sessionToken, "tenant-verified", clock);
assert.equal(runtime.tenant.tenant_id, "tenant-verified");
assert.equal(runtime.tenant.role, "admin");
assert.ok(runtime.core, "runtime returns a role-gated Builder facade bound to the verified tenant");
assert.equal(typeof (runtime.core as any).advance, "undefined", "customer runtime must not expose internal worker state advancement");
assert.equal(typeof runtime.core.approveJob, "function", "tenant administrators receive approval capability");

db.membershipRole = "member";
const memberRuntime = await createTenantScopedBuilderRuntime(db, sessionToken, "tenant-verified", clock);
await assert.rejects(
  () => memberRuntime.core.approveJob("job-1"),
  (error: unknown) => error instanceof Error && "code" in error && error.code === "TENANT_ROLE_FORBIDDEN",
  "members cannot approve build jobs",
);

db.membershipRole = "viewer";
const viewerRuntime = await createTenantScopedBuilderRuntime(db, sessionToken, "tenant-verified", clock);
await assert.rejects(
  () => viewerRuntime.core.registerProject({
    id: "viewer-project",
    name: "Viewer Project",
    description: "Should be rejected",
    sourceOfTruth: "izakhono_internal",
    status: "discovered",
    dependencies: [],
  }),
  (error: unknown) => error instanceof Error && "code" in error && error.code === "TENANT_ROLE_FORBIDDEN",
  "viewers cannot create or modify projects",
);
await assert.rejects(
  () => viewerRuntime.core.requestBuild({
    projectId: "project-1",
    instruction: "Build",
    requestedBy: "forged-requester",
    risk: "routine",
  }),
  (error: unknown) => error instanceof Error && "code" in error && error.code === "TENANT_ROLE_FORBIDDEN",
  "viewers cannot request builds",
);

db.membershipRole = "admin";
await assert.rejects(
  () => createTenantScopedBuilderRuntime(db, sessionToken, "tenant-not-member", clock),
  (error: unknown) => error instanceof Error && "code" in error && error.code === "TENANT_ACCESS_DENIED",
);
db.customerStatus = "suspended";
await assert.rejects(
  () => createTenantScopedBuilderRuntime(db, sessionToken, "tenant-verified", clock),
  (error: unknown) => error instanceof Error && "code" in error && error.code === "CUSTOMER_SESSION_REQUIRED",
);
console.log("IZAKHONO Native Builder authenticated tenant runtime: all tests passed.");
