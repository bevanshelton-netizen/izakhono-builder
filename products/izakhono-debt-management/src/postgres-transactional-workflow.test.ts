import { strict as assert } from "node:assert";
import { persistWorkflowDecision, type WorkflowEvent } from "./transactional-workflow";
import {
  createPostgresWorkflowRunner,
  type WorkflowPgConnection,
  type WorkflowPgPool,
} from "./postgres-transactional-workflow";

const tenant = "11111111-1111-4111-8111-111111111111";
const actor = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const subject = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const event: WorkflowEvent = {
  eventId: "evt-1", organisationId: tenant, subjectId: subject, actorUserId: actor,
  action: "case.review_approved_for_eligibility_check",
  fromStatus: "under_review", toStatus: "approved_for_eligibility_check",
  occurredAt: "2026-12-17T04:00:00.000Z",
};

class FakeConnection implements WorkflowPgConnection {
  calls: Array<{ sql: string; values?: readonly unknown[] }> = [];
  released = false;
  failInsert = false;
  async query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]) {
    this.calls.push({ sql, values });
    if (sql.includes("SELECT subject_id::text AS id")) {
      return { rows: [{ id: subject, organisation_id: tenant, status: "under_review" }] as Row[], rowCount: 1 };
    }
    if (sql.includes("FROM workflow_events")) return { rows: [] as Row[], rowCount: 0 };
    if (sql.includes("UPDATE workflow_subject_states")) return { rows: [] as Row[], rowCount: 1 };
    if (sql.includes("INSERT INTO workflow_events")) {
      if (this.failInsert) throw new Error("simulated event insert failure");
      return { rows: [] as Row[], rowCount: 1 };
    }
    return { rows: [] as Row[], rowCount: 0 };
  }
  release() { this.released = true; }
}
class FakePool implements WorkflowPgPool {
  connection = new FakeConnection();
  async connect() { return this.connection; }
}

async function main() {
  const pool = new FakePool();
  const runner = createPostgresWorkflowRunner({
    pool, resolveSession: async () => ({ organisationId: tenant, actorUserId: actor }),
  });
  const result = await persistWorkflowDecision(runner, {
    expectedStatus: event.fromStatus, nextStatus: event.toStatus, event,
  });
  assert.equal(result.ok, true);
  assert.equal(pool.connection.calls[0].sql, "BEGIN");
  assert.ok(pool.connection.calls.some((c) => c.sql.includes("set_config('app.tenant_id'")));
  const lockIndex = pool.connection.calls.findIndex((c) => c.sql.includes("FOR UPDATE"));
  const eventIndex = pool.connection.calls.findIndex((c) => c.sql.includes("FROM workflow_events"));
  const updateIndex = pool.connection.calls.findIndex((c) => c.sql.includes("UPDATE workflow_subject_states"));
  const insertIndex = pool.connection.calls.findIndex((c) => c.sql.includes("INSERT INTO workflow_events"));
  assert.ok(lockIndex > 0 && eventIndex > lockIndex && updateIndex > eventIndex && insertIndex > updateIndex);
  assert.equal(pool.connection.calls.at(-1)?.sql, "COMMIT");
  assert.equal(pool.connection.released, true);

  const deniedPool = new FakePool();
  const deniedRunner = createPostgresWorkflowRunner({
    pool: deniedPool, resolveSession: async () => ({ organisationId: tenant, actorUserId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }),
  });
  const denied = await persistWorkflowDecision(deniedRunner, {
    expectedStatus: event.fromStatus, nextStatus: event.toStatus, event,
  });
  assert.deepEqual(denied, { ok: false, reason: "PERSISTENCE_FAILED" });
  assert.ok(deniedPool.connection.calls.some((c) => c.sql === "ROLLBACK"));
  assert.ok(!deniedPool.connection.calls.some((c) => c.sql.includes("INSERT INTO workflow_events")));

  const failedPool = new FakePool();
  failedPool.connection.failInsert = true;
  const failedRunner = createPostgresWorkflowRunner({
    pool: failedPool, resolveSession: async () => ({ organisationId: tenant, actorUserId: actor }),
  });
  const failed = await persistWorkflowDecision(failedRunner, {
    expectedStatus: event.fromStatus, nextStatus: event.toStatus, event,
  });
  assert.deepEqual(failed, { ok: false, reason: "PERSISTENCE_FAILED" });
  assert.ok(failedPool.connection.calls.some((c) => c.sql === "ROLLBACK"));

  let connected = false;
  const noSessionPool: WorkflowPgPool = {
    async connect() { connected = true; return new FakeConnection(); },
  };
  const noSessionRunner = createPostgresWorkflowRunner({
    pool: noSessionPool, resolveSession: async () => null,
  });
  const noSession = await persistWorkflowDecision(noSessionRunner, {
    expectedStatus: event.fromStatus, nextStatus: event.toStatus, event,
  });
  assert.deepEqual(noSession, { ok: false, reason: "PERSISTENCE_FAILED" });
  assert.equal(connected, false);
  console.log("postgres-transactional-workflow: 16 assertions passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
