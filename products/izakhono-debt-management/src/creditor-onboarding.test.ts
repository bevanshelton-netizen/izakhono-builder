import { strict as assert } from "node:assert";
import { transitionCreditorOnboarding, type CreditorOnboardingActor, type CreditorOnboardingRecord } from "./creditor-onboarding";

const applicant: CreditorOnboardingActor = { userId: "client-admin", role: "creditor_admin", active: true, mfaEnrolled: true };
const reviewer: CreditorOnboardingActor = { userId: "reviewer", role: "compliance_officer", active: true, mfaEnrolled: true };
const pending: CreditorOnboardingRecord = {
  organisationId: "tenant-1", status: "pending", submittedBy: null,
  companyIdentityVerified: true, representativeAuthorityVerified: true, creditorBankDetailsVerified: true,
  privacyAndOperatorTermsAccepted: true, registrationRequirementsReviewed: true,
  applicableRegistrationEvidenceVerified: true, legalReviewComplete: true,
};
const submitted = transitionCreditorOnboarding(applicant, pending, { type: "submit", eventId: "c-1", occurredAt: "2026-12-17T00:00:00Z" });
assert.equal(submitted.ok && submitted.record.status, "under_review");
const underReview = { ...pending, status: "under_review" as const, submittedBy: "client-admin" };
assert.deepEqual(transitionCreditorOnboarding(applicant, pending, { type: "submit", eventId: "c-2", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "ACTOR_NOT_AUTHORISED" });
assert.deepEqual(transitionCreditorOnboarding({ ...reviewer, userId: "client-admin" }, underReview, { type: "approve_setup", eventId: "c-3", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "SEPARATION_OF_DUTIES_REQUIRED" });
assert.equal(transitionCreditorOnboarding(reviewer, underReview, { type: "approve_setup", eventId: "c-4", occurredAt: "2026-12-17T00:00:00Z" }).ok, true);
const setup = { ...underReview, status: "approved_for_setup" as const, approvedBy: "reviewer" };
assert.deepEqual(transitionCreditorOnboarding(reviewer, setup, { type: "activate", eventId: "c-5", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "SEPARATION_OF_DUTIES_REQUIRED" });
assert.deepEqual(transitionCreditorOnboarding({ ...reviewer, userId: "reviewer-2" }, { ...setup, legalReviewComplete: false }, { type: "activate", eventId: "c-6", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "EVIDENCE_INCOMPLETE" });
assert.equal(transitionCreditorOnboarding({ ...reviewer, userId: "reviewer-2" }, setup, { type: "activate", eventId: "c-7", occurredAt: "2026-12-17T00:00:00Z" }).ok, true);
assert.equal(transitionCreditorOnboarding(reviewer, { ...setup, status: "active" }, { type: "suspend", reason: "Review required", eventId: "c-8", occurredAt: "2026-12-17T00:00:00Z" }).ok, true);
assert.deepEqual(transitionCreditorOnboarding({ ...reviewer, mfaEnrolled: false }, pending, { type: "submit", eventId: "c-9", occurredAt: "2026-12-17T00:00:00Z" }), { ok: false, reason: "ACTOR_NOT_AUTHORISED" });
assert.deepEqual(transitionCreditorOnboarding(applicant, pending, { type: "submit", eventId: "", occurredAt: "bad" }), { ok: false, reason: "AUDIT_REQUIRED" });
console.log("creditor-onboarding: 10 assertions passed");
