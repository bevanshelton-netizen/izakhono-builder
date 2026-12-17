export type CreditorOnboardingStatus = "pending" | "under_review" | "approved_for_setup" | "active" | "rejected" | "suspended";
export interface CreditorOnboardingActor {
  userId: string;
  role: "compliance_officer" | "supervisor" | "creditor_admin";
  active: boolean;
  mfaEnrolled: boolean;
}
export interface CreditorOnboardingRecord {
  organisationId: string;
  status: CreditorOnboardingStatus;
  submittedBy: string | null;
  approvedBy?: string | null;
  companyIdentityVerified: boolean;
  representativeAuthorityVerified: boolean;
  creditorBankDetailsVerified: boolean;
  privacyAndOperatorTermsAccepted: boolean;
  registrationRequirementsReviewed: boolean;
  applicableRegistrationEvidenceVerified: boolean;
  legalReviewComplete: boolean;
}
export type CreditorOnboardingCommand =
  | { type: "submit"; eventId: string; occurredAt: string }
  | { type: "approve_setup"; eventId: string; occurredAt: string }
  | { type: "activate"; eventId: string; occurredAt: string }
  | { type: "reject"; reason: string; eventId: string; occurredAt: string }
  | { type: "suspend"; reason: string; eventId: string; occurredAt: string };
export type CreditorOnboardingResult =
  | { ok: true; record: CreditorOnboardingRecord; audit: { eventId: string; actorUserId: string; organisationId: string; action: string; occurredAt: string; reason?: string } }
  | { ok: false; reason: "ACTOR_NOT_AUTHORISED" | "INVALID_STATE" | "EVIDENCE_INCOMPLETE" | "SEPARATION_OF_DUTIES_REQUIRED" | "AUDIT_REQUIRED" };

/** Pure workflow policy. Activation is blocked until legal review and all applicable registration evidence is verified. */
export function transitionCreditorOnboarding(actor: CreditorOnboardingActor, record: CreditorOnboardingRecord, command: CreditorOnboardingCommand): CreditorOnboardingResult {
  if (!actor.active || !actor.mfaEnrolled || !actor.userId) return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
  if (!command.eventId.trim() || !Number.isFinite(Date.parse(command.occurredAt))) return { ok: false, reason: "AUDIT_REQUIRED" };
  let status: CreditorOnboardingStatus;
  let action: string;
  let reason: string | undefined;
  switch (command.type) {
    case "submit":
      if (actor.role !== "creditor_admin" || record.status !== "pending") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!record.companyIdentityVerified || !record.representativeAuthorityVerified || !record.privacyAndOperatorTermsAccepted) return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      status = "under_review";
      action = "creditor.onboarding_submitted";
      break;
    case "approve_setup":
      if (actor.role !== "compliance_officer" || record.status !== "under_review") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!record.submittedBy || record.submittedBy === actor.userId) return { ok: false, reason: "SEPARATION_OF_DUTIES_REQUIRED" };
      if (!record.companyIdentityVerified || !record.representativeAuthorityVerified || !record.creditorBankDetailsVerified || !record.privacyAndOperatorTermsAccepted) return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      status = "approved_for_setup";
      action = "creditor.onboarding_approved_for_setup";
      break;
    case "activate":
      if (actor.role !== "compliance_officer" || record.status !== "approved_for_setup") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!record.submittedBy || record.submittedBy === actor.userId || !record.approvedBy || record.approvedBy === actor.userId) return { ok: false, reason: "SEPARATION_OF_DUTIES_REQUIRED" };
      if (!record.registrationRequirementsReviewed || !record.applicableRegistrationEvidenceVerified || !record.legalReviewComplete) return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      status = "active";
      action = "creditor.activated";
      break;
    case "reject":
      if (actor.role !== "compliance_officer" || !["under_review", "approved_for_setup"].includes(record.status)) return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!command.reason.trim()) return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      status = "rejected";
      action = "creditor.rejected";
      reason = command.reason.trim();
      break;
    case "suspend":
      if (actor.role !== "compliance_officer" || record.status !== "active") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!command.reason.trim()) return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      status = "suspended";
      action = "creditor.suspended";
      reason = command.reason.trim();
      break;
  }
  return {
    ok: true,
    record: { ...record, status, ...(command.type === "submit" ? { submittedBy: actor.userId } : {}), ...(command.type === "approve_setup" ? { approvedBy: actor.userId } : {}) },
    audit: { eventId: command.eventId, actorUserId: actor.userId, organisationId: record.organisationId, action, occurredAt: command.occurredAt, ...(reason ? { reason } : {}) },
  };
}
