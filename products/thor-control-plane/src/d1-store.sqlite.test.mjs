import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { D1ThorStore } from "./d1-store.mjs";

const migrations = [
  new URL("../migrations/0001_thor_tasks.sql", import.meta.url),
  new URL("../migrations/0002_worker_envelopes.sql", import.meta.url),
];

function createSqliteD1(clock) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const migration of migrations) {
    sqlite.exec(readFileSync(fileURLToPath(migration), "utf8"));
  }

  let batchTail = Promise.resolve();
  const db = {
    prepare(sql) {
      let values = [];
      return {
        sql,
        bind(...nextValues) { values = nextValues; return this; },
        async first() { return sqlite.prepare(sql).get(...values) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...values) }; },
        async run() {
          const result = sqlite.prepare(sql).run(...values);
          return { meta: { changes: Number(result.changes) } };
        },
      };
    },
    batch(statements) {
      const runBatch = batchTail.then(async () => {
        sqlite.exec("BEGIN IMMEDIATE");
        try {
          const results = [];
          for (const statement of statements) results.push(await statement.run());
          sqlite.exec("COMMIT");
          return results;
        } catch (error) {
          sqlite.exec("ROLLBACK");
          throw error;
        }
      });
      batchTail = runBatch.catch(() => {});
      return runBatch;
    },
  };

  return {
    store: new D1ThorStore(db, clock),
    query(sql, ...values) { return sqlite.prepare(sql).all(...values); },
    close() { sqlite.close(); },
  };
}

function task(id, { dependsOn = [], maxAttempts = 3, priority = 100 } = {}, now) {
  const stamp = new Date(now).toISOString();
  return {
    id,
    projectId: "thor-integration",
    title: id,
    instruction: "Integration test task",
    workerEnvelope: { taskId: id, projectId: "thor-integration" },
    dependsOn,
    priority,
    maxAttempts,
    createdAt: stamp,
  };
}

test("D1 adapter SQLite integration: concurrent claim has one winner and one audit event", async () => {
  let now = Date.parse("2026-12-07T10:00:00.000Z");
  const db = createSqliteD1(() => now);
  try {
    await db.store.createTask(task("one", {}, now));
    const results = await Promise.all([
      db.store.claimNext("worker-a", 5_000, { requireWorkerEnvelope: true }),
      db.store.claimNext("worker-b", 5_000, { requireWorkerEnvelope: true }),
    ]);
    assert.equal(results.filter(Boolean).length, 1);
    const winner = results.find(Boolean);
    assert.ok(["worker-a", "worker-b"].includes(winner.workerId));
    assert.equal(db.query("SELECT COUNT(*) AS count FROM thor_task_events WHERE task_id = 'one' AND event_type = 'claimed'")[0].count, 1);
    assert.equal(db.query("SELECT attempts FROM thor_tasks WHERE id = 'one'")[0].attempts, 1);
  } finally {
    db.close();
  }
});

test("D1 adapter SQLite integration: dependencies gate claims until prerequisites succeed", async () => {
  let now = Date.parse("2026-12-07T10:00:00.000Z");
  const db = createSqliteD1(() => now);
  try {
    await db.store.createTask(task("parent", {}, now));
    await db.store.createTask(task("child", { dependsOn: ["parent"], priority: 1 }, now));
    const first = await db.store.claimNext("worker-a", 5_000, { requireWorkerEnvelope: true });
    assert.equal(first.id, "parent");
    assert.equal(await db.store.claimNext("worker-b", 5_000, { requireWorkerEnvelope: true }), null);
    await db.store.finish("parent", "worker-a", { artifactDigest: "sha256:parent" });
    const child = await db.store.claimNext("worker-b", 5_000, { requireWorkerEnvelope: true });
    assert.equal(child.id, "child");
  } finally {
    db.close();
  }
});

test("D1 adapter SQLite integration: expired lease is recovered and stale worker is rejected", async () => {
  let now = Date.parse("2026-12-07T10:00:00.000Z");
  const db = createSqliteD1(() => now);
  try {
    await db.store.createTask(task("lease", { maxAttempts: 2 }, now));
    const first = await db.store.claimNext("worker-old", 1_000, { requireWorkerEnvelope: true });
    assert.equal(first.attempts, 1);
    now += 1_001;
    const second = await db.store.claimNext("worker-new", 5_000, { requireWorkerEnvelope: true });
    assert.equal(second.attempts, 2);
    assert.equal(second.workerId, "worker-new");
    assert.equal(await db.store.heartbeat("lease", "worker-old", 5_000), false);
    await assert.rejects(
      () => db.store.finish("lease", "worker-old", { artifactDigest: "sha256:stale" }),
      error => error.code === "LEASE_NOT_OWNED",
    );
    assert.equal(await db.store.heartbeat("lease", "worker-new", 5_000), true);
    await db.store.finish("lease", "worker-new", { artifactDigest: "sha256:valid" });
    assert.equal((await db.store.getTask("lease")).state, "succeeded");
  } finally {
    db.close();
  }
});

test("D1 adapter SQLite integration: exhausted leases fail once and queued tasks can be cancelled", async () => {
  let now = Date.parse("2026-12-07T10:00:00.000Z");
  const db = createSqliteD1(() => now);
  try {
    await db.store.createTask(task("exhausted", { maxAttempts: 1, priority: 1 }, now));
    await db.store.claimNext("worker-a", 1_000, { requireWorkerEnvelope: true });
    now += 1_001;
    assert.equal(await db.store.claimNext("worker-b", 1_000, { requireWorkerEnvelope: true }), null);
    assert.equal((await db.store.getTask("exhausted")).state, "failed");
    assert.equal(db.query("SELECT COUNT(*) AS count FROM thor_task_events WHERE task_id = 'exhausted' AND event_type = 'failed'")[0].count, 1);
    await db.store.createTask(task("cancel-me", {}, now));
    assert.equal((await db.store.cancel("cancel-me")).state, "cancelled");
    assert.equal(db.query("SELECT COUNT(*) AS count FROM thor_task_events WHERE task_id = 'cancel-me' AND event_type = 'cancelled'")[0].count, 1);
  } finally {
    db.close();
  }
});
