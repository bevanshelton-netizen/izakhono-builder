import { strict as assert } from "node:assert";
import {
  executeDocumentRetentionExpiry, type RetentionExecutionRepository,
  type RetentionClaim, type RetentionApproval,
} from "./document-retention-execution";
import type { RetentionActor, RetentionDocument } from "./document-retention-policy";

const actor: RetentionActor = { userId: "reviewer", organisationId: "tenant-a", role: "compliance_officer", active: true, mfaEnrolled: true };
const doc: RetentionDocument = { id: "doc-a", organisationId: "tenant-a", retentionUntil: "2026-12-01", legalHold: false, quarantined: false, malwareScan: "clean" };
const approval: RetentionApproval = { approvalId: "approval-1", organisationId: "tenant-a", documentId: "doc-a", actorUserId: "reviewer", reason: "Retention elapsed", approvedAt: "2026-12-17T00:00:00.000Z" };
const claim: RetentionClaim = { approval, objectKey: "private/org-a/doc-a", claimId: "claim-1" };

class FakeRepository implements RetentionExecutionRepository {
  events: string[] = [];
  approveResult: Awaited<ReturnType<RetentionExecutionRepository["approveAndPersist"]>> = { ok: true, approval };
  claimResult: Awaited<ReturnType<RetentionExecutionRepository["claimDeletion"]>> = { ok: true, claim };
  outcomeResult = true;
  storageDeleted = false;
  async approveAndPersist() { this.events.push("approval-audit-committed"); return this.approveResult; }
  async claimDeletion() { this.events.push("deletion-intent-audit-committed-after-hold-recheck"); return this.claimResult; }
  async recordDeletionOutcome(input: { outcome: "deleted" | "failed" }) {
    if (input.outcome === "deleted") assert.equal(this.storageDeleted, true, "storage must be deleted before success audit");
    this.events.push("outcome-audit-"+input.outcome);
    return this.outcomeResult;
  }
}
async function main() {
  const repository = new FakeRepository();
  const calls: string[] = [];
  const result = await executeDocumentRetentionExpiry({
    repository,
    storage: { async deleteObject(input) { assert.equal(input.objectKey, claim.objectKey); calls.push("storage-delete"); repository.storageDeleted = true; repository.events.push("storage-delete"); } },
    createId: () => "approval-1",
    now: () => new Date("2026-12-17T00:00:00.000Z"),
  }, actor, doc, "Retention elapsed");
  assert.deepEqual(result, { ok: true, status: "deleted", approvalId: "approval-1" });
  assert.deepEqual(repository.events, [
    "approval-audit-committed",
    "deletion-intent-audit-committed-after-hold-recheck",
    "storage-delete",
    "outcome-audit-deleted",
  ]);
  assert.equal(repository.events[0], "approval-audit-committed");
  assert.equal(calls.length, 1);

  const held = new FakeRepository();
  held.claimResult = { ok: false, reason: "LEGAL_HOLD_ACTIVE" };
  let deleted = false;
  const heldResult = await executeDocumentRetentionExpiry({
    repository: held, storage: { async deleteObject() { deleted = true; } },
    createId: () => "approval-2", now: () => new Date("2026-12-17T00:00:00Z"),
  }, actor, doc, "Retention elapsed");
  assert.deepEqual(heldResult, { ok: false, reason: "LEGAL_HOLD_ACTIVE" });
  assert.equal(deleted, false);

  const auditFailure = new FakeRepository();
  auditFailure.approveResult = { ok: false, reason: "PERSISTENCE_FAILED" };
  const auditResult = await executeDocumentRetentionExpiry({
    repository: auditFailure, storage: { async deleteObject() { deleted = true; } },
    createId: () => "approval-3", now: () => new Date("2026-12-17T00:00:00Z"),
  }, actor, doc, "Retention elapsed");
  assert.deepEqual(auditResult, { ok: false, reason: "PERSISTENCE_FAILED" });
  assert.equal(deleted, false);

  const storageFailure = new FakeRepository();
  const failedResult = await executeDocumentRetentionExpiry({
    repository: storageFailure, storage: { async deleteObject() { throw new Error("offline"); } },
    createId: () => "approval-4", now: () => new Date("2026-12-17T00:00:00Z"),
  }, actor, doc, "Retention elapsed");
  assert.deepEqual(failedResult, { ok: false, reason: "STORAGE_DELETE_FAILED" });
  assert.ok(storageFailure.events.includes("outcome-audit-failed"));

  const outcomeFailure = new FakeRepository();
  outcomeFailure.outcomeResult = false;
  const outcome = await executeDocumentRetentionExpiry({
    repository: outcomeFailure, storage: { async deleteObject() {} },
    createId: () => "approval-5", now: () => new Date("2026-12-17T00:00:00Z"),
  }, actor, doc, "Retention elapsed");
  assert.deepEqual(outcome, { ok: false, reason: "PERSISTENCE_FAILED" });
  console.log("document-retention-execution: 14 assertions passed");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
