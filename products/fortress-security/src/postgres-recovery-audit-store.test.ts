import assert from "node:assert/strict";
import {
  createPostgresFortressRecoveryGate,
  createPostgresRecoveryAuditStore,
  type FortressPgConnection,
  type FortressPgPool,
} from "./postgres-recovery-audit-store.js";
import { createAuditEvent, type AuditEvent } from "./audit-log.js";

class FakeConnection implements FortressPgConnection {
  calls: Array<{ sql: string; values?: readonly unknown[] }> = [];
  released = false;
  consumed = false;
  requested = true;
  failInsert = false;

  async query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]) {
    this.calls.push({ sql, values });
    if (sql.includes("INSERT INTO fortress_recovery_audit_events") && this.failInsert) {
      throw new Error("simulated durable-store failure");
    }
    if (sql.includes("SELECT EXISTS")) {
      return { rows: [{ requested: this.requested }] as Row[], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO fortress_recovery_approval_consumptions")) {
      if (this.consumed) return { rows: [] as Row[], rowCount: 0 };
      this.consumed = true;
      return { rows: [{ approval_event_id: "0123456789abcdef01234567" }] as Row[], rowCount: 1 };
    }
    return { rows: [] as Row[], rowCount: 1 };
  }

  release() { this.released = true; }
}
class FakePool implements FortressPgPool {
  connection = new FakeConnection();
  async connect() { return this.connection; }
}

const event: AuditEvent = createAuditEvent({
  principalId: "approver-01",
  tenantId: "tenant-a",
  action: "recovery:approve",
  resource: "backup:production",
  outcome: "ALLOWED",
  requestId: "request-01",
  requesterId: "requester-01",
  approverId: "approver-01",
});

async function main() {
  const pool = new FakePool();
  const store = createPostgresRecoveryAuditStore(pool);
  assert.equal(typeof createPostgresFortressRecoveryGate(pool).authorize, "function");

  await store.append(event);
  const insert = pool.connection.calls.find(call => call.sql.includes("INSERT INTO fortress_recovery_audit_events"));
  assert.ok(insert);
  assert.deepEqual(insert.values, [
    event.id, event.occurredAt, event.principalId, event.tenantId, event.action,
    event.resource, event.outcome, null, null, event.requestId, event.requesterId, event.approverId,
  ]);
  assert.ok(pool.connection.calls.some(call => call.sql === "BEGIN"));
  assert.ok(pool.connection.calls.some(call =>
    call.sql.includes("set_config('app.fortress_tenant_id', $1, true)") &&
    call.values?.[0] === event.tenantId));
  assert.ok(pool.connection.calls.some(call => call.sql === "COMMIT"));
  assert.equal(pool.connection.released, true);

  const lookup = {
    requestId: event.requestId!,
    tenantId: event.tenantId,
    resource: event.resource,
    requesterId: event.requesterId!,
    approverId: event.approverId!,
  };
  const requestLookup = {
    requestId: event.requestId!, tenantId: event.tenantId,
    resource: event.resource, requesterId: event.requesterId!,
  };
  assert.equal(await store.hasRequestedRecovery(requestLookup), true);
  const requestCall = pool.connection.calls.find(call =>
    call.sql.includes("SELECT EXISTS") && call.sql.includes("recovery:request"));
  assert.ok(requestCall?.sql.includes("principal_id = $4"));
  assert.ok(requestCall?.sql.includes("outcome = 'ALLOWED'"));
  assert.deepEqual(requestCall?.values, [
    requestLookup.tenantId, requestLookup.requestId, requestLookup.resource, requestLookup.requesterId,
  ]);
  pool.connection.requested = false;
  assert.equal(await store.hasRequestedRecovery(requestLookup), false);
  pool.connection.requested = true;

  assert.equal(await store.consumeApprovedRequest(lookup), true);
  const lookupCall = pool.connection.calls.find(call => call.sql.includes("INSERT INTO fortress_recovery_approval_consumptions"));
  assert.ok(lookupCall?.sql.includes("action = 'recovery:approve'"));
  assert.ok(lookupCall?.sql.includes("outcome = 'ALLOWED'"));
  assert.ok(lookupCall?.sql.includes("ON CONFLICT"));
  assert.ok(lookupCall?.sql.includes("RETURNING approval_event_id"));
  assert.deepEqual(lookupCall?.values, [
    lookup.tenantId, lookup.requestId, lookup.resource, lookup.requesterId, lookup.approverId,
  ]);
  assert.equal(await store.consumeApprovedRequest(lookup), false, "approval cannot be consumed twice");

  const failedPool = new FakePool();
  failedPool.connection.failInsert = true;
  const failedStore = createPostgresRecoveryAuditStore(failedPool);
  await assert.rejects(() => failedStore.append(event), /simulated durable-store failure/);
  assert.ok(failedPool.connection.calls.some(call => call.sql === "ROLLBACK"));
  assert.equal(failedPool.connection.released, true);

  const invalidPool = new FakePool();
  const invalidStore = createPostgresRecoveryAuditStore(invalidPool);
  await assert.rejects(() => invalidStore.append({ ...event, resource: "tampered-resource" }), /integrity check failed/);
  await assert.rejects(() => invalidStore.append({ ...event, approverId: "someone-else" }));
  await assert.rejects(() => invalidStore.hasRequestedRecovery({ ...requestLookup, tenantId: " " }));
  await assert.rejects(() => invalidStore.consumeApprovedRequest({ ...lookup, tenantId: " " }));
  assert.equal(invalidPool.connection.calls.length, 0);

  console.log("FORTRESS PostgreSQL recovery audit adapter: PASS");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
