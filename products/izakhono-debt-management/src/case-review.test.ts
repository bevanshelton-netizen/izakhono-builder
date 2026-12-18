import { strict as assert } from "node:assert";
import { transitionCaseReview, type CaseReviewActor, type CaseReviewRecord } from "./case-review";

const creditor: CaseReviewActor = { userId: "creditor-admin", organisationId: "tenant-a", role: "creditor_admin", active: true, mfaEnrolled: true };
const reviewer: CaseReviewActor = { userId: "reviewer", organisationId: "tenant-a", role: "compliance_officer", active: true, mfaEnrolled: true };
const staged: CaseReviewRecord = {
  id: "case-a1", organisationId: "tenant-a", status: "staged", submittedBy: null, reviewedBy: null,
  accountEvidenceComplete: true, creditorMandateApproved: true, balanceReconciled: true,
  prescriptionReviewedClear: true, debtorIdentityVerified: true,
};
const submitted = transitionCaseReview(creditor, staged, { type: "submit", eventId: "r1", occurredAt: "2026-12-17T00:00:00Z" });
assert.equal(submitted.ok && submitted.record.status, "under_review");
const review = { ...staged, status: "under_review" as const, submittedBy: creditor.userId };
assert.deepEqual(transitionCaseReview(creditor, review, { type: "approve", eventId: "r2", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "ACTOR_NOT_AUTHORISED" });
assert.deepEqual(transitionCaseReview({ ...reviewer, userId: creditor.userId }, review, { type: "approve", eventId: "r3", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "SEPARATION_OF_DUTIES_REQUIRED" });
assert.deepEqual(transitionCaseReview(reviewer, { ...review, balanceReconciled: false }, { type: "approve", eventId: "r4", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "EVIDENCE_INCOMPLETE" });
const approved = transitionCaseReview(reviewer, review, { type: "approve", eventId: "r5", occurredAt: "2026-12-17T00:00:00Z" });
assert.equal(approved.ok && approved.record.status, "approved_for_eligibility_check");
assert.equal(approved.ok && approved.audit.action, "case.review_approved_for_eligibility_check");
assert.deepEqual(transitionCaseReview({ ...reviewer, organisationId: "tenant-b" }, review, { type: "approve", eventId: "r6", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "TENANT_SCOPE_MISMATCH" });
assert.equal(transitionCaseReview(reviewer, review, { type: "hold", reason: "Identity query", eventId: "r7", occurredAt: "2026-12-17T00:00:00Z" }).ok, true);
assert.equal(transitionCaseReview(reviewer, { ...review, status: "on_hold" }, { type: "release_hold", eventId: "r8", occurredAt: "2026-12-17T00:00:00Z" }).ok, true);
assert.deepEqual(transitionCaseReview({ ...reviewer, mfaEnrolled: false }, review, { type: "approve", eventId: "r9", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "ACTOR_NOT_AUTHORISED" });
assert.deepEqual(transitionCaseReview(reviewer, review, { type: "reject", reason: "  ", eventId: "r10", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "EVIDENCE_INCOMPLETE" });
assert.deepEqual(transitionCaseReview(reviewer, review, { type: "approve", eventId: "", occurredAt: "bad" }), { ok: false, reason: "AUDIT_REQUIRED" });
console.log("case-review: 11 assertions passed");
