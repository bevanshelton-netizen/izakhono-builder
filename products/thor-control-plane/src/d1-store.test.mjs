import assert from "node:assert/strict";
import { D1ThorStore } from "./d1-store.mjs";

// A tiny SQL adapter contract test validates row mapping and guarded updates.
// Full SQL/concurrency behaviour must also be exercised against a real D1 test DB.
const calls = [];
const batches = [];
const row = {
  id: "task-1", project_id: "kora", title: "Build", instruction: "Build it",
  worker_envelope_json: JSON.stringify({ taskId: "task-1", projectId: "kora" }), depends_on_json: "[]", priority: 100, state: "queued", attempts: 0,
  max_attempts: 2, worker_id: null, lease_until: null, result_json: null,
  last_error: null, created_at: "2026-11-12T12:00:00.000Z", updated_at: "2026-11-12T12:00:00.000Z",
};
const db = {
  async batch(statements) {
    batches.push(statements.map(statement => statement.sql));
    const results = [];
    for (const statement of statements) results.push(await statement.run());
    return results;
  },
  prepare(sql) {
    const statement = {
      sql,
      values: [],
      bind(...values) { this.values = values; return this; },
      async first() {
        calls.push({ sql, values: this.values, method: "first" });
        if (sql.includes("SELECT t.id")) return { id: "task-1" };
        if (sql.includes("SELECT *")) return { ...row, state: "running", worker_id: "worker-1", attempts: 1, lease_until: "2026-11-12T12:00:05.000Z" };
        return null;
      },
      async run() {
        calls.push({ sql, values: this.values, method: "run" });
        return { meta: { changes: 1 } };
      },
      async all() { return { results: [] }; },
    };
    return statement;
  },
};
assert.throws(() => new D1ThorStore({ prepare() {} }), error => error.code === "DB_REQUIRED");
const store = new D1ThorStore(db, () => Date.parse("2026-11-12T12:00:00.000Z"));
await assert.rejects(() => store.claimNext("", 5_000), error => error.code === "INVALID_WORKER");
await assert.rejects(() => store.claimNext("worker-1", 999), error => error.code === "INVALID_LEASE");
await assert.rejects(() => store.claimNext("worker-1", 5_000, null), error => error.code === "INVALID_OPTIONS");
await assert.rejects(() => store.heartbeat("task-1", "worker-1", 0), error => error.code === "INVALID_LEASE");
await assert.rejects(() => store.heartbeat("", "worker-1", 5_000), error => error.code === "INVALID_TASK");
await assert.rejects(() => store.claimNext("   ", 5_000), error => error.code === "INVALID_WORKER");
await assert.rejects(() => store.claimNext("worker-1", Number.NaN), error => error.code === "INVALID_LEASE");
await assert.rejects(() => store.claimNext("worker-1", 1_000.5), error => error.code === "INVALID_LEASE");
await assert.rejects(() => store.claimNext("worker-1", 5_000, []), error => error.code === "INVALID_OPTIONS");
assert.equal(calls.length, 0, "invalid requests must not issue SQL statements");
assert.equal(batches.length, 0, "invalid requests must not start D1 batches");
const envelope = { taskId: "task-1", projectId: "kora" };
await store.createTask({
  id: "task-1", projectId: "kora", title: "Build", instruction: "Build it",
  workerEnvelope: envelope, dependsOn: [], priority: 100, maxAttempts: 2,
  createdAt: "2026-11-12T12:00:00.000Z",
});
const taskInsert = calls.find(call => call.sql.includes("INSERT INTO thor_tasks"));
assert.ok(taskInsert);
assert.match(taskInsert.sql, /worker_envelope_json/);
assert.equal(taskInsert.values[4], JSON.stringify(envelope));
assert.equal(batches[0].length, 2);
assert.match(batches[0][1], /WHERE changes\(\) = 1/);

const claimed = await store.claimNext("worker-1", 5_000, { requireWorkerEnvelope: true });
assert.equal(claimed.id, "task-1");
assert.equal(claimed.workerId, "worker-1");
assert.equal(claimed.workerEnvelope.taskId, "task-1");
const guardedUpdate = calls.find(call => call.sql.includes("UPDATE thor_tasks") && call.sql.includes("state = 'running'"));
assert.ok(guardedUpdate);
assert.match(guardedUpdate.sql, /NOT EXISTS/);
assert.match(guardedUpdate.sql, /worker_envelope_json IS NOT NULL/);
const claimBatch = batches.find(batch => batch.some(sql => sql.includes("UPDATE thor_tasks") && sql.includes("state = 'running'")));
assert.ok(claimBatch);
assert.equal(claimBatch.length, 2);
assert.ok(claimBatch[1].includes("WHERE changes() = 1"));
console.log("THOR D1 adapter contract: all tests passed.");


// A stale worker may still pass the preliminary read in fail(), but the
// conditional UPDATE must reject it if its lease expires before the batch.
// The audit INSERT must be gated by changes() and therefore record no event.
const staleCalls = [];
const staleRow = {
  ...row,
  state: "running",
  worker_id: "worker-stale",
  attempts: 1,
  lease_until: "2026-11-12T12:00:01.000Z",
};
const staleDb = {
  async batch(statements) {
    staleCalls.push({ type: "batch", sql: statements.map(statement => statement.sql) });
    return [{ meta: { changes: 0 } }, { meta: { changes: 0 } }];
  },
  prepare(sql) {
    return {
      sql,
      bind(...values) { this.values = values; return this; },
      async first() {
        staleCalls.push({ type: "first", sql, values: this.values });
        return sql.includes("SELECT *") ? staleRow : null;
      },
      async all() { return { results: [] }; },
      async run() { return { meta: { changes: 0 } }; },
    };
  },
};
const staleStore = new D1ThorStore(staleDb, () => Date.parse("2026-11-12T12:00:02.000Z"));
await assert.rejects(
  () => staleStore.fail("task-1", "worker-stale", new Error("late failure")),
  error => error.code === "LEASE_NOT_OWNED",
);
const staleBatch = staleCalls.find(call => call.type === "batch");
assert.ok(staleBatch);
assert.match(staleBatch.sql[0], /lease_until > \?3/);
assert.match(staleBatch.sql[1], /WHERE changes\(\) = 1/);
assert.equal(staleCalls.filter(call => call.type === "batch").length, 1);


// Rejected D1 transitions must not emit audit events. Exercise both a stale
// completion and a cancellation of a task that is no longer queued.
const rejectedTransitions = [];
const rejectedDb = {
  async batch(statements) {
    rejectedTransitions.push(statements.map(statement => statement.sql));
    return [{ meta: { changes: 0 } }, { meta: { changes: 0 } }];
  },
  prepare(sql) {
    return {
      sql,
      bind(...values) { this.values = values; return this; },
      async first() { return null; },
      async all() { return { results: [] }; },
      async run() { return { meta: { changes: 0 } }; },
    };
  },
};
const rejectedStore = new D1ThorStore(rejectedDb, () => Date.parse("2026-11-12T12:00:02.000Z"));
await assert.rejects(
  () => rejectedStore.finish("task-1", "worker-stale", { artifactDigest: "sha256:test" }),
  error => error.code === "LEASE_NOT_OWNED",
);
await assert.rejects(
  () => rejectedStore.cancel("task-1"),
  error => error.code === "INVALID_CANCEL",
);
assert.equal(rejectedTransitions.length, 2);
for (const transition of rejectedTransitions) {
  assert.equal(transition.length, 2);
  assert.match(transition[1], /WHERE changes\\(\\) = 1/);
}
console.log("THOR D1 rejected-transition audit guards: all tests passed.");
