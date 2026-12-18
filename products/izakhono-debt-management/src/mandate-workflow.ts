export type MandateStatus = "draft" | "submitted" | "approved" | "rejected" | "revoked" | "expired";
export type MandateRole = "compliance_officer" | "supervisor" | "collector" | "finance" | "auditor" | "creditor_admin" | "creditor_viewer";

export interface MandateActor {
  userId: string;
  organisationId: string;
  role: MandateRole;
  active: boolean;
  mfaEnrolled: boolean;
}
export interface MandateRecord {
  id: string;
  organisationId: string;
  status: MandateStatus;
  submittedBy: string | null;
  approvedBy: string | null;
  signedDocumentRef: string | null;
  creditorIdentityVerified: boolean;
  scope: string[];
  effectiveFrom: string | null;
  effectiveTo: string | null;
  legalReviewComplete: boolean;
}
export type MandateCommand =
  | { type: "submit"; eventId: string; occurredAt: string }
  | { type: "approve"; eventId: string; occurredAt: string }
  | { type: "reject"; reason: string; eventId: string; occurredAt: string }
  | { type: "revoke"; reason: string; eventId: string; occurredAt: string }
  | { type: "expire"; eventId: string; occurredAt: string };
export type MandateResult =
  | { ok: true; mandate: MandateRecord; audit: { eventId: string; actorUserId: string; organisationId: string; action: string; subjectId: string; occurredAt: string; reason?: string } }
  | { ok: false; reason: "ACTOR_NOT_AUTHORISED" | "TENANT_SCOPE_MISMATCH" | "INVALID_STATE" | "EVIDENCE_INCOMPLETE" | "SEPARATION_OF_DUTIES_REQUIRED" | "AUDIT_REQUIRED" };

/** Pure workflow policy. Persistence, document verification and immutable audit writes belong to the trusted server runtime. */
export function transitionMandate(actor: MandateActor, mandate: MandateRecord, command: MandateCommand): MandateResult {
  if (!actor.active || !actor.mfaEnrolled || !actor.userId || !actor.organisationId) return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
  if (mandate.organisationId !== actor.organisationId) return { ok: false, reason: "TENANT_SCOPE_MISMATCH" };
  if (!command.eventId.trim() || !Number.isFinite(Date.parse(command.occurredAt))) return { ok: false, reason: "AUDIT_REQUIRED" };

  let status: MandateStatus;
  let action: string;
  let reason: string | undefined;
  switch (command.type) {
    case "submit":
      if (actor.role !== "creditor_admin" || mandate.status !== "draft") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!mandate.signedDocumentRef || !mandate.creditorIdentityVerified || mandate.scope.length === 0 ||
          !mandate.effectiveFrom || !mandate.effectiveTo || !mandate.legalReviewComplete ||
          !Number.isFinite(Date.parse(mandate.effectiveFrom)) || !Number.isFinite(Date.parse(mandate.effectiveTo)) ||
          Date.parse(mandate.effectiveTo) < Date.parse(mandate.effectiveFrom)) {
        return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      }
      status = "submitted";
      action = "mandate.submitted";
      break;
    case "approve":
      if (actor.role !== "compliance_officer" || mandate.status !== "submitted") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!mandate.submittedBy || actor.userId === mandate.submittedBy) return { ok: false, reason: "SEPARATION_OF_DUTIES_REQUIRED" };
      if (!mandate.signedDocumentRef || !mandate.creditorIdentityVerified || mandate.scope.length === 0 ||
          !mandate.legalReviewComplete || !mandate.effectiveFrom || !mandate.effectiveTo ||
          Date.parse(mandate.effectiveTo) < Date.parse(mandate.effectiveFrom)) return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      status = "approved";
      action = "mandate.approved";
      break;
    case "reject":
      if (actor.role !== "compliance_officer" || mandate.status !== "submitted") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!command.reason.trim()) return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      status = "rejected";
      action = "mandate.rejected";
      reason = command.reason.trim();
      break;
    case "revoke":
      if (actor.role !== "compliance_officer" || mandate.status !== "approved") return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
      if (!command.reason.trim()) return { ok: false, reason: "EVIDENCE_INCOMPLETE" };
      status = "revoked";
      action = "mandate.revoked";
      reason = command.reason.trim();
      break;
    case "expire":
      if (actor.role !== "compliance_officer" || mandate.status !== "approved" || !mandate.effectiveTo ||
          Date.parse(mandate.effectiveTo) >= Date.parse(command.occurredAt)) return { ok: false, reason: "INVALID_STATE" };
      status = "expired";
      action = "mandate.expired";
      break;
  }

  const updated = { ...mandate, status, ...(command.type === "submit" ? { submittedBy: actor.userId } : {}),
    ...(command.type === "approve" ? { approvedBy: actor.userId } : {}) };
  return {
    ok: true,
    mandate: updated,
    audit: { eventId: command.eventId, actorUserId: actor.userId, organisationId: actor.organisationId,
      action, subjectId: mandate.id, occurredAt: command.occurredAt, ...(reason ? { reason } : {}) },
  };
}
