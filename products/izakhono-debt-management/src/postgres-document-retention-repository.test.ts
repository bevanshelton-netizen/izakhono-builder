import { strict as assert } from "node:assert";
import { executeDocumentRetentionExpiry } from "./document-retention-execution";
import {
  createPostgresDocumentRetentionRepository,
  type RetentionPgConnection, type RetentionPgPool, type RetentionPgResult,
} from "./postgres-document-retention-repository";
import type { RetentionActor } from "./document-retention-policy";

const tenant = "11111111-1111-4111-8111-111111111111";
const user = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const documentId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const actor: RetentionActor = { userId: user, organisationId: tenant, role: "compliance_officer", active: true, mfaEnrolled: true };

class FakeConnection implements RetentionPgConnection {
  calls: Array<{ sql: string; values?: readonly unknown[] }> = [];
  events: string[] = [];
  releases = 0;
  locks = 0;
  holdOnClaim = false;
  row = {
    id: documentId, organisation_id: tenant, object_key: "private/tenant/doc",
    retention_until: "2026-12-01", legal_hold: false, deletion_state: "active",
    retention_approval_id: null as string | null, deletion_claim_id: null as string | null,
    malware_scan_status: "clean",
  };
  async query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<RetentionPgResult<Row>> {
    this.calls.push({ sql, values });
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK" || sql.includes("set_config")) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes("SELECT id::text, organisation_id::text")) {
      this.locks++;
      const snapshot = { ...this.row, legal_hold: this.holdOnClaim && this.locks >= 2 ? true : this.row.legal_hold };
      return { rows: [snapshot as Row], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO document_retention_events")) {
      const eventType = sql.match(/retention\.[a-z_]+/)?.[0] ?? String(values?.[3] ?? "unknown");
      this.events.push(eventType);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET deletion_state='approved_pending'")) {
      this.row.deletion_state = "approved_pending";
      this.row.retention_approval_id = String(values?.[2]);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET deletion_state='deleting'")) {
      this.row.deletion_state = "deleting";
      this.row.deletion_claim_id = String(values?.[2]);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET deletion_state=$3")) {
      this.row.deletion_state = String(values?.[2]);
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }
  release() { this.releases++; }
}
class FakePool implements RetentionPgPool {
  connection = new FakeConnection();
  async connect() { return this.connection; }
}
async function main() {
  const pool = new FakePool();
  let ids = 0;
  const repository = createPostgresDocumentRetentionRepository({
    pool, resolveSession: async () => actor, createId: () => "claim-1",
  });
  const storageOrder: string[] = [];
  const result = await executeDocumentRetentionExpiry({
    repository,
    storage: { async deleteObject(input) {
      assert.equal(input.objectKey, "private/tenant/doc");
      assert.equal(input.idempotencyKey, "claim-1");
      storageOrder.push("storage");
    } },
    createId: () => "id-1",
    now: () => new Date("2026-12-17T00:00:00.000Z"),
  }, actor, {
    id: documentId, organisationId: tenant, retentionUntil: "2026-12-01",
    legalHold: false, quarantined: false, malwareScan: "clean",
  }, "Retention period elapsed");
  assert.deepEqual(result, { ok: true, status: "deleted", approvalId: "id-1" });
  assert.deepEqual(pool.connection.events, [
    "retention.approved", "retention.deletion_claimed", "retention.storage_deleted",
  ]);
  assert.deepEqual(storageOrder, ["storage"]);
  const approvalInsert = pool.connection.calls.findIndex(c => c.sql.includes("retention.approved"));
  const approvalUpdate = pool.connection.calls.findIndex(c => c.sql.includes("SET deletion_state='approved_pending'"));
  const claimInsert = pool.connection.calls.findIndex(c => c.sql.includes("retention.deletion_claimed"));
  const claimUpdate = pool.connection.calls.findIndex(c => c.sql.includes("SET deletion_state='deleting'"));
  const deleteOutcome = pool.connection.calls.findIndex(c => c.values?.[3] === "retention.storage_deleted");
  assert.ok(approvalInsert < approvalUpdate && approvalUpdate < claimInsert && claimInsert < claimUpdate);
  assert.ok(claimUpdate < deleteOutcome);
  assert.equal(pool.connection.row.deletion_state, "deleted");

  const heldPool = new FakePool();
  heldPool.connection.holdOnClaim = true;
  const heldRepo = createPostgresDocumentRetentionRepository({
    pool: heldPool, resolveSession: async () => actor, createId: () => "held-id",
  });
  let deleted = false;
  const heldResult = await executeDocumentRetentionExpiry({
    repository: heldRepo, storage: { async deleteObject() { deleted = true; } },
    createId: () => "held-approval", now: () => new Date("2026-12-17T00:00:00Z"),
  }, actor, {
    id: documentId, organisationId: tenant, retentionUntil: "2026-12-01",
    legalHold: false, quarantined: false, malwareScan: "clean",
  }, "Retention elapsed");
  assert.deepEqual(heldResult, { ok: false, reason: "LEGAL_HOLD_ACTIVE" });
  assert.equal(deleted, false);

  const deniedPool = new FakePool();
  const deniedRepo = createPostgresDocumentRetentionRepository({
    pool: deniedPool, resolveSession: async () => null,
  });
  const denied = await deniedRepo.approveAndPersist({
    actor, documentId, reason: "reviewed", now: "2026-12-17T00:00:00Z", approvalId: "denied",
  });
  assert.deepEqual(denied, { ok: false, reason: "PERSISTENCE_FAILED" });
  assert.equal(deniedPool.connection.calls.length, 0);
  console.log("postgres-document-retention-repository: 10 assertions passed");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
