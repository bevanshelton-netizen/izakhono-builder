export interface RetentionActor {
  userId: string;
  organisationId: string;
  role: "compliance_officer" | "supervisor" | "collector" | "finance" | "auditor" | "creditor_admin" | "creditor_viewer";
  active: boolean;
  mfaEnrolled: boolean;
}
export interface RetentionDocument {
  id: string;
  organisationId: string;
  retentionUntil: string | null;
  legalHold: boolean;
  quarantined: boolean;
  malwareScan: "pending" | "clean" | "infected" | "error";
}
export type RetentionDecision =
  | { allowed: true; audit: { event: "DOCUMENT_RETENTION_EXPIRY_APPROVED"; organisationId: string; documentId: string; actorUserId: string; reason: string; approvedAt: string } }
  | { allowed: false; reason: "ACTOR_NOT_AUTHORISED" | "TENANT_SCOPE_MISMATCH" | "LEGAL_HOLD_ACTIVE" | "RETENTION_NOT_DUE" | "INVALID_RETENTION_RECORD" };

/** Authorises a reviewable deletion candidate only; it never deletes storage or database records. */
export function authoriseRetentionExpiry(
  actor: RetentionActor,
  document: RetentionDocument,
  now: Date,
  reason: string,
): RetentionDecision {
  if (!actor.active || !actor.mfaEnrolled || actor.role !== "compliance_officer" ||
      !actor.userId.trim() || !actor.organisationId.trim()) {
    return { allowed: false, reason: "ACTOR_NOT_AUTHORISED" };
  }
  if (actor.organisationId !== document.organisationId) return { allowed: false, reason: "TENANT_SCOPE_MISMATCH" };
  if (document.legalHold) return { allowed: false, reason: "LEGAL_HOLD_ACTIVE" };
  if (!document.id.trim() || !reason.trim() || !Number.isFinite(now.getTime()) ||
      document.retentionUntil === null || !/^\d{4}-\d{2}-\d{2}$/.test(document.retentionUntil)) {
    return { allowed: false, reason: "INVALID_RETENTION_RECORD" };
  }
  const due = new Date(document.retentionUntil + "T00:00:00.000Z");
  if (!Number.isFinite(due.getTime()) || due.toISOString().slice(0, 10) !== document.retentionUntil) {
    return { allowed: false, reason: "INVALID_RETENTION_RECORD" };
  }
  if (now.getTime() < due.getTime()) return { allowed: false, reason: "RETENTION_NOT_DUE" };
  return {
    allowed: true,
    audit: {
      event: "DOCUMENT_RETENTION_EXPIRY_APPROVED",
      organisationId: actor.organisationId,
      documentId: document.id,
      actorUserId: actor.userId,
      reason: reason.trim(),
      approvedAt: now.toISOString(),
    },
  };
}
