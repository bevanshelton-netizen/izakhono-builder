import { strict as assert } from "node:assert";
import { authoriseCreditorExport, type CreditorExportActor, type CreditorExportRequest } from "./creditor-export-policy";

const now = Date.parse("2026-12-17T06:00:00Z");
const actor: CreditorExportActor = { userId: "user-a", organisationId: "tenant-a", role: "creditor_admin", active: true, mfaVerifiedAt: now - 60_000 };
const request: CreditorExportRequest = {
  requestId: "export-001", organisationId: "tenant-a", from: "2026-01-01", to: "2026-12-17",
  format: "csv", fields: ["caseCount", "outstandingByCurrency"], containsAccountLevelData: false,
};
async function main() {
  const allowed = authoriseCreditorExport(actor, request, now);
  assert.equal(allowed.allowed, true);
  if (allowed.allowed) {
    assert.equal(allowed.audit.organisationId, "tenant-a");
    assert.equal(allowed.audit.actorUserId, "user-a");
    assert.equal(allowed.audit.event, "CREDITOR_AGGREGATE_EXPORT_APPROVED");
  }
  assert.deepEqual(authoriseCreditorExport({ ...actor, role: "creditor_viewer" }, request, now), { allowed: false, reason: "ACTOR_NOT_AUTHORISED" });
  assert.deepEqual(authoriseCreditorExport({ ...actor, active: false }, request, now), { allowed: false, reason: "ACTOR_NOT_AUTHORISED" });
  assert.deepEqual(authoriseCreditorExport(actor, { ...request, organisationId: "tenant-b" }, now), { allowed: false, reason: "TENANT_SCOPE_MISMATCH" });
  assert.deepEqual(authoriseCreditorExport({ ...actor, mfaVerifiedAt: now - 6 * 60_000 }, request, now), { allowed: false, reason: "STEP_UP_REQUIRED" });
  assert.deepEqual(authoriseCreditorExport({ ...actor, mfaVerifiedAt: null }, request, now), { allowed: false, reason: "STEP_UP_REQUIRED" });
  assert.deepEqual(authoriseCreditorExport(actor, { ...request, fields: ["debtorName"] }, now), { allowed: false, reason: "UNSAFE_EXPORT_SCOPE" });
  assert.deepEqual(authoriseCreditorExport(actor, { ...request, containsAccountLevelData: true }, now), { allowed: false, reason: "UNSAFE_EXPORT_SCOPE" });
  assert.deepEqual(authoriseCreditorExport(actor, { ...request, to: "2027-01-01" }, now), { allowed: false, reason: "INVALID_EXPORT_REQUEST" });
  assert.deepEqual(authoriseCreditorExport(actor, { ...request, from: "2026-02-30" }, now), { allowed: false, reason: "INVALID_EXPORT_REQUEST" });
  assert.deepEqual(authoriseCreditorExport(actor, { ...request, fields: ["caseCount", "caseCount"] }, now), { allowed: false, reason: "INVALID_EXPORT_REQUEST" });
  assert.deepEqual(authoriseCreditorExport(actor, { ...request, from: "2025-01-01", to: "2026-12-17" }, now), { allowed: false, reason: "INVALID_EXPORT_REQUEST" });
  console.log("creditor-export-policy: 12 assertions passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
