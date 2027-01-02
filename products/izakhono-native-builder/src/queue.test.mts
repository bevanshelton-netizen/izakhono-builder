import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import type { QueueDb, QueueDbStatement, QueueJob } from "./queue.js";
const require = createRequire(import.meta.url);
const { createPlatformStackPlan } = require("./platform-stack.ts") as typeof import("./platform-stack.js");
const { NativeBuilderQueue } = require("./queue.ts") as typeof import("./queue.js");

class FakeStatement implements QueueDbStatement {
  private values: unknown[] = [];
  constructor(private readonly sql: string, private readonly db: FakeDb) {}
  bind(...values: unknown[]): QueueDbStatement { this.values = values; return this; }
  async first<T>(): Promise<T | null> {
    return this.sql.startsWith("SELECT id, payload_json") ? this.db.row as unknown as T : null;
  }
  async run(): Promise<{ meta?: { changes?: number } }> {
    this.db.writes.push({ sql: this.sql, values: this.values });
    return this.sql.startsWith("UPDATE native_builder_jobs SET status='running'")
      ? { meta: { changes: 1 } }
      : {};
  }
}
class FakeDb implements QueueDb {
  row: { id: string; payload_json: string } | null;
  writes: Array<{ sql: string; values: unknown[] }> = [];
  constructor(job: QueueJob) { this.row = { id: job.id, payload_json: JSON.stringify(job) }; }
  prepare(sql: string): QueueDbStatement { return new FakeStatement(sql, this); }
}
function jobFor(productionRelease: boolean): QueueJob {
  const plan = createPlatformStackPlan({
    applicationId: "app-queue-test",
    tenantId: "tenant-queue-test",
    kind: "business-system",
    productionRelease,
  });
  return {
    id: productionRelease ? "job-blocked" : "job-preview",
    tenantId: "tenant-queue-test",
    projectId: "app-queue-test",
    instruction: "Build a business application",
    requestedBy: "owner",
    status: "queued",
    requiresApproval: productionRelease,
    approvedBy: productionRelease ? "independent-reviewer" : undefined,
    platformStack: plan,
    events: [],
    createdAt: "2026-12-23T00:00:00.000Z",
    updatedAt: "2026-12-23T00:00:00.000Z",
  };
}

const blockedJob = jobFor(true);
assert.equal(blockedJob.platformStack?.readiness, "blocked");
const blockedDb = new FakeDb(blockedJob);
let blockedProcessorCalls = 0;
const blockedQueue = new NativeBuilderQueue(
  blockedDb,
  async () => { blockedProcessorCalls += 1; return { ok: true, summary: "should not run", checks: [{ name: "build", passed: true, detail: "unexpected" }] }; },
  "test-worker",
  () => "2026-12-23T01:00:00.000Z",
  "tenant-queue-test",
);
const blockedResult = await blockedQueue.processOne();
assert.equal(blockedResult.claimed, true);
if (blockedResult.claimed) {
  assert.equal(blockedResult.status, "failed");
  assert.match(blockedResult.summary, /blocked/);
}
assert.equal(blockedProcessorCalls, 0, "blocked production plans must not reach the processor");
assert.ok(blockedDb.writes.some(write => write.sql.includes("native_builder_execution_evidence")));

const previewJob = jobFor(false);
assert.notEqual(previewJob.platformStack?.readiness, "blocked");
const isolatedDb = new FakeDb(previewJob);
const wrongTenantQueue = new NativeBuilderQueue(
  isolatedDb,
  async () => ({ ok: true, summary: "must not run", checks: [{ name: "build", passed: true, detail: "unexpected" }] }),
  "wrong-tenant-worker",
  () => "2026-12-23T01:00:00.000Z",
  "tenant-other",
);
const isolatedResult = await wrongTenantQueue.processOne();
assert.equal(isolatedResult.claimed, false, "a worker must not claim another tenant's job");
assert.equal(isolatedDb.writes.length, 0, "tenant mismatch must be rejected before any queue mutation");

const previewDb = new FakeDb(previewJob);
let receivedPlan = false;
const previewQueue = new NativeBuilderQueue(
  previewDb,
  async received => {
    receivedPlan = Boolean(received.platformStack?.tenantId === "tenant-queue-test");
    return { ok: true, summary: "Preview build passed.", checks: [{ name: "build", passed: true, detail: "passed" }] };
  },
  "test-worker",
  () => "2026-12-23T01:00:00.000Z",
  "tenant-queue-test",
);
const previewResult = await previewQueue.processOne();
assert.equal(previewResult.claimed, true);
if (previewResult.claimed) assert.equal(previewResult.status, "succeeded");
assert.equal(receivedPlan, true, "the processor must receive the persisted platform plan");

console.log("IZAKHONO Native Builder queue platform gate: all tests passed.");
