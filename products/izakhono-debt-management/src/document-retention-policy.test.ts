import { strict as assert } from "node:assert";
import { authoriseRetentionExpiry, type RetentionActor, type RetentionDocument } from "./document-retention-policy";
const actor: RetentionActor = { userId: "reviewer", organisationId: "tenant-a", role: "compliance_officer", active: true, mfaEnrolled: true };
const doc: RetentionDocument = { id: "doc-a", organisationId: "tenant-a", retentionUntil: "2026-12-01", legalHold: false, quarantined: false, malwareScan: "clean" };
const now = new Date("2026-12-17T00:00:00Z");
async function main() {
  const approved = authoriseRetentionExpiry(actor, doc, now, "Retention period elapsed; reviewed under policy.");
  assert.equal(approved.allowed, true);
  assert.deepEqual(authoriseRetentionExpiry(actor, { ...doc, legalHold: true }, now, "review"), { allowed: false, reason: "LEGAL_HOLD_ACTIVE" });
  assert.deepEqual(authoriseRetentionExpiry(actor, { ...doc, retentionUntil: "2027-01-01" }, now, "review"), { allowed: false, reason: "RETENTION_NOT_DUE" });
  assert.deepEqual(authoriseRetentionExpiry({ ...actor, organisationId: "tenant-b" }, doc, now, "review"), { allowed: false, reason: "TENANT_SCOPE_MISMATCH" });
  assert.deepEqual(authoriseRetentionExpiry({ ...actor, role: "supervisor" }, doc, now, "review"), { allowed: false, reason: "ACTOR_NOT_AUTHORISED" });
  assert.deepEqual(authoriseRetentionExpiry(actor, { ...doc, retentionUntil: "2026-02-30" }, now, "review"), { allowed: false, reason: "INVALID_RETENTION_RECORD" });
  assert.deepEqual(authoriseRetentionExpiry(actor, doc, now, " "), { allowed: false, reason: "INVALID_RETENTION_RECORD" });
  console.log("document-retention-policy: 7 assertions passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
