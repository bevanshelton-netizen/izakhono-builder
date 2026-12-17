import { strict as assert } from "node:assert";
import { createPostgresAuthStore, type AuthPgConnection, type AuthPgPool } from "./postgres-auth-store";
const tenant = "11111111-1111-4111-8111-111111111111";
const actor = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const sessionId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const familyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const replacementId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const base = {
  id: sessionId, tokenHash: "a".repeat(64), familyId, sessionVersion: 1,
  issuedAt: "2026-12-17T05:00:00.000Z", lastSeenAt: "2026-12-17T05:00:00.000Z",
  idleExpiresAt: "2026-12-17T05:10:00.000Z", absoluteExpiresAt: "2026-12-17T06:00:00.000Z",
  mfaVerifiedAt: "2026-12-17T05:00:00.000Z",
};
class FakeConnection implements AuthPgConnection {
  calls: Array<{ sql: string; values?: readonly unknown[] }> = [];
  released = false; rowCount = 1; failInsert = false;
  async query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]) {
    this.calls.push({ sql, values });
    if (sql.includes("SELECT id, family_id")) return { rows: [{ family_id: familyId, session_version: 1 }] as Row[], rowCount: 1 };
    if (sql.includes("INSERT INTO auth_sessions") && this.failInsert) throw new Error("insert failed");
    return { rows: [] as Row[], rowCount: this.rowCount };
  }
  release() { this.released = true; }
}
class FakePool implements AuthPgPool {
  connection = new FakeConnection();
  async connect() { return this.connection; }
}
async function main() {
  const pool = new FakePool();
  const store = createPostgresAuthStore({ pool, resolveSession: async () => ({ organisationId: tenant, actorUserId: actor }) });
  assert.deepEqual(await store.consumeTotpStep({ factorId: sessionId, timeStep: 123456 }), { ok: true });
  const totp = pool.connection.calls.find(x => x.sql.includes("UPDATE mfa_factors"));
  assert.ok(totp?.sql.includes("last_accepted_step < $4"));
  assert.ok(totp?.sql.includes("confirmed_at IS NOT NULL"));
  assert.deepEqual(await store.consumeRecoveryCode("b".repeat(64)), { ok: true });
  assert.ok(pool.connection.calls.some(x => x.sql.includes("consumed_at IS NULL")));
  assert.deepEqual(await store.createSession(base), { ok: true });
  assert.ok(pool.connection.calls.some(x => x.sql.includes("INSERT INTO auth_security_events")));
  assert.deepEqual(await store.rotateSession({ oldSessionId: sessionId,
    replacement: { ...base, id: replacementId, tokenHash: "f".repeat(64) } }), { ok: true });
  assert.ok(pool.connection.calls.some(x => x.sql.includes("replaced_by_session_id")));
  const lockIndex = pool.connection.calls.findIndex(x => x.sql.includes("FOR UPDATE"));
  const insertIndex = pool.connection.calls.findIndex((x, i) => i > lockIndex && x.sql.includes("INSERT INTO auth_sessions"));
  const revokeIndex = pool.connection.calls.findIndex(x => x.sql.includes("UPDATE auth_sessions"));
  assert.ok(lockIndex >= 0 && insertIndex > lockIndex && revokeIndex > insertIndex);
  assert.ok(pool.connection.calls.some(x => x.sql === "COMMIT"));
  assert.equal(pool.connection.released, true);

  const failedPool = new FakePool(); failedPool.connection.failInsert = true;
  const failedStore = createPostgresAuthStore({ pool: failedPool,
    resolveSession: async () => ({ organisationId: tenant, actorUserId: actor }) });
  assert.deepEqual(await failedStore.rotateSession({ oldSessionId: sessionId,
    replacement: { ...base, id: replacementId, tokenHash: "f".repeat(64) } }),
    { ok: false, reason: "PERSISTENCE_FAILED" });
  assert.ok(failedPool.connection.calls.some(x => x.sql === "ROLLBACK"));

  const noSessionPool = new FakePool();
  const noSessionStore = createPostgresAuthStore({ pool: noSessionPool, resolveSession: async () => null });
  assert.deepEqual(await noSessionStore.consumeTotpStep({ factorId: sessionId, timeStep: 1 }),
    { ok: false, reason: "PERSISTENCE_FAILED" });
  assert.equal(noSessionPool.connection.calls.length, 0);
  assert.deepEqual(await store.createSession({ ...base, tokenHash: "bad" }),
    { ok: false, reason: "INVALID_INPUT" });
  console.log("postgres-auth-store: 18 assertions passed");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
