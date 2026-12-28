import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import type { D1Database, D1PreparedStatement } from "./d1-store.js";
import type { BuilderProject, BuildJob } from "./index.js";
const require = createRequire(import.meta.url);
const { D1BuilderStore } = require("./d1-store.ts") as typeof import("./d1-store.js");

class FakeStatement implements D1PreparedStatement {
  private values: unknown[] = [];
  constructor(private readonly sql: string, private readonly db: FakeDb) {}
  bind(...values: unknown[]): D1PreparedStatement { this.values = values; return this; }
  async first<T>(): Promise<T | null> {
    const table = this.sql.includes("native_builder_projects") ? this.db.projects : this.db.jobs;
    const value = table.get(String(this.values[0]));
    return value ? ({ payload_json: value } as T) : null;
  }
  async all<T>(): Promise<{ results?: T[] }> { return { results: [] }; }
  async run(): Promise<unknown> {
    const table = this.sql.includes("native_builder_projects") ? this.db.projects : this.db.jobs;
    table.set(String(this.values[0]), String(this.values[this.values.length - 1]));
    return { meta: { changes: 1 } };
  }
}
class FakeDb implements D1Database {
  projects = new Map<string, string>();
  jobs = new Map<string, string>();
  prepare(sql: string): D1PreparedStatement { return new FakeStatement(sql, this); }
}
const db = new FakeDb();
const tenantA = new D1BuilderStore(db, "tenant-a");
const tenantB = new D1BuilderStore(db, "tenant-b");

const project = (tenantId: string): BuilderProject => ({
  tenantId, id: "same-project-id", name: "Tenant Project", description: "Isolation test",
  sourceOfTruth: "izakhono_internal", status: "editable", dependencies: [],
  createdAt: "2026-12-29T00:00:00.000Z", updatedAt: "2026-12-29T00:00:00.000Z",
});
await tenantA.saveProject(project("tenant-a"));
await tenantB.saveProject(project("tenant-b"));
await tenantB.saveProject({ ...project("tenant-b"), id: "tenant-b-only" });
assert.equal(await tenantA.getProject("tenant-b-only"), null, "tenant A must not read a project that exists only in tenant B");
assert.equal((await tenantA.getProject("same-project-id"))?.tenantId, "tenant-a");
assert.equal((await tenantB.getProject("same-project-id"))?.tenantId, "tenant-b");
assert.notEqual(db.projects.size, 1, "same logical project ID must occupy separate tenant keys");

const job = (tenantId: string): BuildJob => ({
  tenantId, id: "same-job-id", projectId: "same-project-id", instruction: "Isolation test",
  requestedBy: "owner", status: "queued", requiresApproval: false, events: [],
  createdAt: "2026-12-29T00:00:00.000Z", updatedAt: "2026-12-29T00:00:00.000Z",
});
await tenantA.saveJob(job("tenant-a"));
await tenantB.saveJob(job("tenant-b"));
await tenantB.saveJob({ ...job("tenant-b"), id: "tenant-b-only-job" });
assert.equal(await tenantA.getJob("tenant-b-only-job"), null, "tenant A must not read a job that exists only in tenant B");
assert.equal((await tenantA.getJob("same-job-id"))?.tenantId, "tenant-a");
assert.equal((await tenantB.getJob("same-job-id"))?.tenantId, "tenant-b");
await assert.rejects(() => tenantA.saveProject(project("tenant-b")), /does not match D1 store scope/);
await assert.rejects(() => tenantA.saveJob(job("tenant-b")), /does not match D1 store scope/);

const ownerStore = new D1BuilderStore(db, "izakhono-owner");
assert.equal(await ownerStore.getProject("same-project-id"), null, "owner scope must not see tenant rows by logical ID");
const legacyCustomerJob = {
  ...job("izakhono-owner"),
  id: "legacy-customer-job",
  tenantId: undefined,
  platformStack: { tenantId: "tenant-a" } as unknown as BuildJob["platformStack"],
};
db.jobs.set("legacy-customer-job", JSON.stringify(legacyCustomerJob));
assert.equal(await ownerStore.getJob("legacy-customer-job"), null, "owner scope must not read a legacy job carrying a customer tenant plan");
await assert.rejects(() => ownerStore.saveJob(legacyCustomerJob), /does not match D1 store scope/);
db.projects.set("legacy-owner-project", JSON.stringify({ ...project("izakhono-owner"), id: "legacy-owner-project", tenantId: undefined }));
assert.equal((await ownerStore.getProject("legacy-owner-project"))?.tenantId, "izakhono-owner");
assert.ok(db.projects.has("tenant:izakhono-owner:project:legacy-owner-project"), "owner legacy records migrate into the new namespace");
assert.equal(await tenantA.getProject("legacy-owner-project"), null, "customer tenants cannot read legacy owner records");
console.log("IZAKHONO Native Builder tenant-scoped durable store: all tests passed.");
