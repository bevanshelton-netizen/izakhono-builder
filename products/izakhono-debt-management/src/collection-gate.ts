export type AccountReview = "pending" | "documents_required" | "under_review" | "approved" | "disputed" | "on_hold" | "closed" | "rejected";
export type RegistrationStatus = "unverified" | "verified" | "suspended";
export type PrescriptionStatus = "not_reviewed" | "review_required" | "reviewed_clear" | "uncertain" | "prescribed_or_barred";
export interface CollectionAssessment {
  organisationStatus: "pending" | "active" | "suspended" | "closed";
  registrationStatus: RegistrationStatus;
  mandateStatus: "pending" | "under_review" | "approved" | "expired" | "revoked" | "rejected";
  mandateInScope: boolean;
  evidenceComplete: boolean;
  balanceReconciled: boolean;
  prescriptionStatus: PrescriptionStatus;
  disputeOpen: boolean;
  wrongParty: boolean;
  deceasedEstate: boolean;
  insolvencyFlag: boolean;
  vulnerabilityReviewRequired: boolean;
  contactHold: boolean;
  actorAuthorised: boolean;
  auditReady: boolean;
}
export interface GateDecision {
  allowed: boolean;
  reasons: string[];
  decision: "blocked" | "eligible_for_human_authorisation";
}
export function assessCollectionEligibility(input: CollectionAssessment): GateDecision {
  const reasons: string[] = [];
  if (input.organisationStatus !== "active") reasons.push("CREDITOR_ORGANISATION_NOT_ACTIVE");
  if (input.registrationStatus !== "verified") reasons.push("REGISTRATION_NOT_VERIFIED");
  if (input.mandateStatus !== "approved" || !input.mandateInScope) reasons.push("VALID_MANDATE_REQUIRED");
  if (!input.evidenceComplete) reasons.push("ACCOUNT_EVIDENCE_INCOMPLETE");
  if (!input.balanceReconciled) reasons.push("BALANCE_NOT_RECONCILED");
  if (input.prescriptionStatus !== "reviewed_clear") reasons.push("PRESCRIPTION_REVIEW_NOT_CLEARED_BY_AUTHORISED_REVIEWER");
  if (input.disputeOpen) reasons.push("UNRESOLVED_DISPUTE");
  if (input.wrongParty) reasons.push("WRONG_PARTY_FLAG");
  if (input.deceasedEstate) reasons.push("DECEASED_ESTATE_REVIEW_REQUIRED");
  if (input.insolvencyFlag) reasons.push("INSOLVENCY_REVIEW_REQUIRED");
  if (input.vulnerabilityReviewRequired) reasons.push("VULNERABILITY_REVIEW_REQUIRED");
  if (input.contactHold) reasons.push("CONTACT_HOLD_ACTIVE");
  if (!input.actorAuthorised) reasons.push("ACTOR_NOT_AUTHORISED");
  if (!input.auditReady) reasons.push("AUDIT_TRAIL_UNAVAILABLE");
  return {
    allowed: reasons.length === 0,
    reasons,
    decision: reasons.length === 0 ? "eligible_for_human_authorisation" : "blocked"
  };
}
export function canResumeAfterDispute(input: { disputeResolved: boolean; reviewerAuthorised: boolean; prescriptionStatus: PrescriptionStatus }): boolean {
  return input.disputeResolved && input.reviewerAuthorised && input.prescriptionStatus === "reviewed_clear";
}
