export type CaseReviewStatus = "staged" | "under_review" | "approved_for_eligibility_check" | "rejected" | "on_hold";
export type CaseReviewRole = "creditor_admin" | "compliance_officer" | "supervisor";
export interface CaseReviewActor {
  userId: string;
  organisationId: string;
  role: CaseReviewRole;
  active: boolean;
  mfaEnrolled: boolean;
}
export interface CaseReviewRecord {
  id: string;
  organisationId: string;
  status: CaseReviewStatus;
  submittedBy: string | null;
  reviewedBy: string | null;
  accountEvidenceComplete: boolean;
  creditorMandateApproved: boolean;
  balanceReconciled: boolean;
  prescriptionReviewedClear: boolean;
  debtorIdentityVerified: boolean;
}
export type CaseReviewCommand =
  | { type: "submit"; eventId: string; occurredAt: string }
  | { type: "approve"; eventId: string; occurredAt: string }
  | { type: "reject" | "hold"; reason: string; eventId: string; occurredAt: string }
  | { type: "release_hold"; eventId: string; occurredAt: string };
export type CaseReviewResult =
  | { ok: true; record: CaseReviewRecord; audit: { eventId: string; actorUserId: string; organisationId: string; action: string; occurredAt: string; reason?: string } }
  | { ok: false; reason: "ACTOR_NOT_AUTHORISED" | "TENANT_SCOPE_MISMATCH" | "INVALID_STATE" | "EVIDENCE_INCOMPLETE" | "SEPARATION_OF_DUTIES_REQUIRED" | "AUDIT_REQUIRED" };

/**
 * Review queue policy only. Approval permits a separate collection-eligibility
 * check; it never authorises debtor contact, demands, ledger posting or payment.
 */
export function transitionCaseReview(actor: CaseReviewActor, record: CaseReviewRecord, command: CaseReviewCommand): CaseReviewResult {
  if (!actor.active || !actor.mfaEnrolled || !actor.userId) return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
  if (actor.organisationId !== record.organisationId) return { ok: false, reason: "TENANT_SCOPE_MISMATCH" };
  if (!command.eventId.trim() || !Number.isFinite(Date.parse(command.occurredAt))) return { ok: false, reason: "AUDIT_REQUIRED" };
  let status: CaseReviewStatus;
  let action: string;
  let reason: string | undefined;
  switch (command.type) {
    case "submit":
      if (actor.role !== "creditor_admin" || record.status !== "staged") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      status = "under_review";
      action = "case.review_submitted";
      break;
    case "approve":
      if (!["compliance_officer", "supervisor"].includes(actor.role) || record.status !== "under_review") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!record.submittedBy || record.submittedBy === actor.userId) return { ok: false, reason: "SEPARATION_OF_DUTIES_REQUIRED" };
      if (!record.accountEvidenceComplete || !record.creditorMandateApproved || !record.balanceReconciled || !record.prescriptionReviewedClear || !record.debtorIdentityVerified) return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      status = "approved_for_eligibility_check";
      action = "case.review_approved_for_eligibility_check";
      break;
    case "reject":
    case "hold":
      if (!["compliance_officer", "supervisor"].includes(actor.role) || record.status !== "under_review") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!command.reason.trim()) return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      status = command.type === "reject" ? "rejected" : "on_hold";
      action = command.type === "reject" ? "case.review_rejected" : "case.review_held";
      reason = command.reason.trim();
      break;
    case "release_hold":
      if (!["compliance_officer", "supervisor"].includes(actor.role) || record.status !== "on_hold") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!record.submittedBy || record.submittedBy === actor.userId) return { ok: false, reason: "SEPARATION_OF_DUTIES_REQUIRED" };
      status = "under_review";
      action = "case.review_reopened";
      break;
  }
  return {
    ok: true,
    record: { ...record, status, ...(command.type === "submit" ? { submittedBy: actor.userId } : {}), ...(command.type === "approve" ? { reviewedBy: actor.userId } : {}) },
    audit: { eventId: command.eventId, actorUserId: actor.userId, organisationId: record.organisationId, action, occurredAt: command.occurredAt, ...(reason ? { reason } : {}) },
  };
}
