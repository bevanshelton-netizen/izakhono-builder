import { strict as assert } from "node:assert";
import { transitionMandate, type MandateActor, type MandateRecord } from "./mandate-workflow";

const creditor: MandateActor = { userId: "creditor-1", organisationId: "tenant-a", role: "creditor_admin", active: true, mfaEnrolled: true };
const compliance: MandateActor = { userId: "compliance-1", organisationId: "tenant-a", role: "compliance_officer", active: true, mfaEnrolled: true };
const draft: MandateRecord = {
  id: "mandate-1", organisationId: "tenant-a", status: "draft", submittedBy: null, approvedBy: null,
  signedDocumentRef: "vault://signed/mandate-1", creditorIdentityVerified: true, scope: ["education-fees"],
  effectiveFrom: "2027-01-01T00:00:00Z", effectiveTo: "2027-12-31T23:59:59Z", legalReviewComplete: true,
};
const submitted = transitionMandate(creditor, draft, { type: "submit", eventId: "m-1", occurredAt: "2026-12-16T12:00:00Z" });
assert.equal(submitted.ok && submitted.mandate.status, "submitted");
const submittedRecord = { ...draft, status: "submitted" as const, submittedBy: "creditor-1" };
assert.deepEqual(transitionMandate({ ...creditor, role: "collector" }, draft, { type: "submit", eventId: "m-2", occurredAt: "2026-12-16T12:00:00Z" }), { ok: false, reason: "ACTOR_NOT_AUTHORISED" });
assert.deepEqual(transitionMandate({ ...compliance, userId: "creditor-1" }, submittedRecord, { type: "approve", eventId: "m-3", occurredAt: "2026-12-16T12:00:00Z" }), { ok: false, reason: "SEPARATION_OF_DUTIES_REQUIRED" });
assert.equal(transitionMandate(compliance, submittedRecord, { type: "approve", eventId: "m-4", occurredAt: "2026-12-16T12:00:00Z" }).ok, true);
assert.deepEqual(transitionMandate({ ...compliance, organisationId: "tenant-b" }, submittedRecord, { type: "approve", eventId: "m-5", occurredAt: "2026-12-16T12:00:00Z" }), { ok: false, reason: "TENANT_SCOPE_MISMATCH" });
assert.deepEqual(transitionMandate({ ...compliance, mfaEnrolled: false }, submittedRecord, { type: "approve", eventId: "m-6", occurredAt: "2026-12-16T12:00:00Z" }), { ok: false, reason: "ACTOR_NOT_AUTHORISED" });
assert.deepEqual(transitionMandate(compliance, { ...submittedRecord, legalReviewComplete: false }, { type: "approve", eventId: "m-7", occurredAt: "2026-12-16T12:00:00Z" }), { ok: false, reason: "EVIDENCE_INCOMPLETE" });
assert.equal(transitionMandate(compliance, submittedRecord, { type: "reject", reason: "Scope unclear", eventId: "m-8", occurredAt: "2026-12-16T12:00:00Z" }).ok, true);
assert.equal(transitionMandate(compliance, { ...submittedRecord, status: "approved" }, { type: "revoke", reason: "Mandate withdrawn", eventId: "m-9", occurredAt: "2026-12-16T12:00:00Z" }).ok, true);
assert.deepEqual(transitionMandate(compliance, { ...submittedRecord, status: "approved" }, { type: "expire", eventId: "m-10", occurredAt: "2026-12-16T12:00:00Z" }), { ok: false, reason: "INVALID_STATE" });
assert.deepEqual(transitionMandate(creditor, { ...draft, signedDocumentRef: null }, { type: "submit", eventId: "m-11", occurredAt: "2026-12-16T12:00:00Z" }), { ok: false, reason: "EVIDENCE_INCOMPLETE" });
assert.deepEqual(transitionMandate(compliance, submittedRecord, { type: "approve", eventId: "", occurredAt: "bad-date" }), { ok: false, reason: "AUDIT_REQUIRED" });
console.log("mandate-workflow: 12 assertions passed");
