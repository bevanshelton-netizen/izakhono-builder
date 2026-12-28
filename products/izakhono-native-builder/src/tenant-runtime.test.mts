import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import type { CustomerAuthDB, CustomerIdentity } from "../../../src/customer-auth.js";
import type { D1Database } from "./d1-store.js";
import type { BuilderClock } from "./index.js";
const require = createRequire(import.meta.url);
const { createTenantScopedBuilderRuntime } = require("./tenant-runtime.ts") as typeof import("./tenant-runtime.js");

class MembershipDb implements D1Database, CustomerAuthDB {
  allowedTenant = "tenant-verified";
  prepare(sql: string) {
    let values: unknown[] = [];
    const self = this;
    return {
      bind(...args: unknown[]) { values = args; return this; },
      async first<T>() {
        if (!sql.includes("FROM builder_tenant_memberships")) return null;
        if (values[0] !== "customer-verified" || values[1] !== self.allowedTenant) return null;
        return { tenant_id: self.allowedTenant, tenant_name: "Verified Tenant", role: "admin" } as T;
      },
      async all<T>() { return { results: [] as T[] }; },
      async run() { return {}; },
    };
  }
}
const db = new MembershipDb();
const identity: CustomerIdentity = {
  id: "customer-verified", email: "admin@example.test", display_name: "Admin",
  organization: "Verified Tenant", status: "active",
};
const clock: BuilderClock = {
  now: () => "2026-12-29T10:00:00.000Z",
  id: () => "tenant-runtime-test-job",
};
const runtime = await createTenantScopedBuilderRuntime(db, identity, "tenant-verified", clock);
assert.equal(runtime.tenant.tenant_id, "tenant-verified");
assert.equal(runtime.tenant.role, "admin");
assert.ok(runtime.core, "runtime returns a Native Builder core bound to the verified tenant");
await assert.rejects(
  () => createTenantScopedBuilderRuntime(db, identity, "tenant-not-member", clock),
  (error: unknown) => error instanceof Error && "code" in error && error.code === "TENANT_ACCESS_DENIED",
);
await assert.rejects(
  () => createTenantScopedBuilderRuntime(db, { ...identity, status: "suspended" }, "tenant-verified", clock),
  (error: unknown) => error instanceof Error && "code" in error && error.code === "TENANT_ACCESS_DENIED",
);
console.log("IZAKHONO Native Builder authenticated tenant runtime: all tests passed.");
