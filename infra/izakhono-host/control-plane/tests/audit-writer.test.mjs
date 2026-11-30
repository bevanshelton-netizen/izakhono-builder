import test from "node:test";
import assert from "node:assert/strict";
import { createAuditWriter } from "../audit-writer.mjs";

const userId = "11111111-1111-4111-8111-111111111111";
const tenantId = "22222222-2222-4222-8222-222222222222";
const projectId = "33333333-3333-4333-8333-333333333333";

function fakePool({ failInsert = false } = {}) {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (failInsert && sql.startsWith("INSERT")) throw new Error("insert-failed");
      if (sql.startsWith("INSERT")) return { rows: [{ id: "7", tenant_id: tenantId, actor_user_id: userId }] };
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); }
  };
  return { calls, pool: { async connect() { calls.push({ sql: "CONNECT" }); return client; } } };
}

const valid = () => ({
  principal: { userId }, tenantId, projectId,
  eventType: "project.read", outcome: "success",
  requestId: "req-123", details: { source: "control-plane" }
});

test("writes audit rows using only the verified principal identity", async () => {
  const { pool, calls } = fakePool();
  const writer = createAuditWriter(pool);
  const row = await writer.record(valid());
  assert.equal(row.actor_user_id, userId);
  assert.deepEqual(calls.map(c => c.sql), [
    "CONNECT", "BEGIN", "SELECT set_config('app.izakhono.user_id', $1, true)",
    calls[3].sql, "COMMIT", "RELEASE"
  ]);
  assert.match(calls[3].sql, /^INSERT INTO izakhono_host\.audit_events/);
  assert.deepEqual(calls[2].params, [userId]);
  assert.deepEqual(calls[3].params.slice(0, 6), [tenantId, projectId, userId, "project.read", "success", "req-123"]);
  assert.equal(JSON.parse(calls[3].params[6]).source, "control-plane");
});

test("rejects missing or malformed verified identity before connecting", async () => {
  const { pool, calls } = fakePool();
  const writer = createAuditWriter(pool);
  await assert.rejects(writer.record({ ...valid(), principal: { userId: "operator" } }), { code: "HOST_IDENTITY_REQUIRED" });
  await assert.rejects(writer.record({ ...valid(), principal: null }), { code: "HOST_IDENTITY_REQUIRED" });
  assert.equal(calls.length, 0);
});

test("validates tenant, project, event, outcome and request metadata before connecting", async () => {
  const { pool, calls } = fakePool();
  const writer = createAuditWriter(pool);
  await assert.rejects(writer.record({ ...valid(), tenantId: "tenant-a" }), { code: "HOST_TENANT_ID_INVALID" });
  await assert.rejects(writer.record({ ...valid(), projectId: "project-a" }), { code: "HOST_PROJECT_ID_INVALID" });
  await assert.rejects(writer.record({ ...valid(), eventType: "Bad Event" }), { code: "HOST_AUDIT_EVENT_TYPE_INVALID" });
  await assert.rejects(writer.record({ ...valid(), outcome: "maybe" }), { code: "HOST_AUDIT_OUTCOME_INVALID" });
  await assert.rejects(writer.record({ ...valid(), requestId: "bad\nrequest" }), { code: "HOST_AUDIT_REQUEST_ID_INVALID" });
  await assert.rejects(writer.record({ ...valid(), details: ["not", "an", "object"] }), { code: "HOST_AUDIT_DETAILS_INVALID" });
  await assert.rejects(writer.record({ ...valid(), details: { payload: "x".repeat(17000) } }), { code: "HOST_AUDIT_DETAILS_TOO_LARGE" });
  assert.equal(calls.length, 0);
});

test("rolls back failed inserts and always releases the connection", async () => {
  const { pool, calls } = fakePool({ failInsert: true });
  const writer = createAuditWriter(pool);
  await assert.rejects(writer.record(valid()), /insert-failed/);
  assert.ok(calls.some(c => c.sql === "ROLLBACK"));
  assert.equal(calls.at(-1).sql, "RELEASE");
});

test("does not accept caller-supplied actor identity as an authority", async () => {
  const { pool, calls } = fakePool();
  const writer = createAuditWriter(pool);
  await writer.record({ ...valid(), actorUserId: "44444444-4444-4444-8444-444444444444" });
  assert.equal(calls[3].params[2], userId);
});
