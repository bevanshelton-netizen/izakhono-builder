import test from "node:test";
import assert from "node:assert/strict";
import { createTenantRepository } from "../tenant-repository.mjs";
const userId = "11111111-1111-4111-8111-111111111111";
const tenantId = "22222222-2222-4222-8222-222222222222";
function fakePool({ fail = false } = {}) {
  const calls = [];
  const client = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (fail && sql.startsWith("SELECT t.id")) throw new Error("database-failure");
      if (sql.startsWith("SELECT t.id")) return { rows: [{ id: tenantId }] };
      if (sql.startsWith("SELECT p.id")) return { rows: [{ id: "project-1", tenant_id: tenantId }] };
      return { rows: [] };
    },
    release() { calls.push({ sql: "RELEASE" }); }
  };
  return { calls, pool: { async connect() { calls.push({ sql: "CONNECT" }); return client; } } };
}
test("requires a verified UUID before connecting", async () => {
  const { pool, calls } = fakePool(); const repo = createTenantRepository(pool);
  await assert.rejects(repo.listTenants("operator"), { code: "HOST_IDENTITY_REQUIRED" });
  assert.equal(calls.length, 0);
});
test("sets transaction-local identity for tenant reads", async () => {
  const { pool, calls } = fakePool(); const repo = createTenantRepository(pool);
  const rows = await repo.listTenants(userId); assert.equal(rows[0].id, tenantId);
  assert.deepEqual(calls.map(c => c.sql), ["CONNECT", "BEGIN", "SELECT set_config('app.izakhono.user_id', $1, true)", calls[3].sql, "COMMIT", "RELEASE"]);
  assert.deepEqual(calls[2].params, [userId]);
});
test("validates tenant ID and binds both identities for project reads", async () => {
  const { pool, calls } = fakePool(); const repo = createTenantRepository(pool);
  await assert.rejects(repo.listProjects(userId, "tenant-a"), { code: "HOST_TENANT_ID_INVALID" });
  assert.equal(calls.length, 0);
  const rows = await repo.listProjects(userId, tenantId); assert.equal(rows[0].tenant_id, tenantId);
  assert.deepEqual(calls[2].params, [userId]); assert.deepEqual(calls[3].params, [userId, tenantId]);
});
test("rolls back on query failure and releases client", async () => {
  const { pool, calls } = fakePool({ fail: true }); const repo = createTenantRepository(pool);
  await assert.rejects(repo.listTenants(userId), /database-failure/);
  assert.ok(calls.some(c => c.sql === "ROLLBACK")); assert.ok(calls.some(c => c.sql === "RELEASE"));
});