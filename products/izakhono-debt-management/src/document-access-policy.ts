export type DocumentRole = "compliance_officer" | "supervisor" | "collector" | "finance" | "auditor" | "creditor_admin" | "creditor_viewer";
export interface DocumentActor {
  userId: string;
  organisationId: string;
  role: DocumentRole;
  active: boolean;
  mfaEnrolled: boolean;
}
export interface DocumentMetadata {
  id: string;
  organisationId: string;
  subjectId: string;
  objectKey: string;
  sha256: string;
  contentType: string;
  sizeBytes: number;
  classification: "confidential" | "restricted";
  quarantined: boolean;
  malwareScan: "pending" | "clean" | "infected" | "error";
  retentionUntil: string | null;
  legalHold: boolean;
}
export type DocumentAccessResult =
  | { ok: true; documentId: string; organisationId: string; objectKey: string }
  | { ok: false; reason: "ACTOR_NOT_AUTHORISED" | "TENANT_SCOPE_MISMATCH" | "DOCUMENT_UNAVAILABLE" | "RETENTION_HOLD" };

/** Returns an opaque storage locator only after server-side access checks; never returns a public URL. */
export function authoriseDocumentRead(actor: DocumentActor, document: DocumentMetadata): DocumentAccessResult {
  if (!actor.active || !actor.mfaEnrolled || !actor.userId.trim() || !actor.organisationId.trim()) {
    return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
  }
  if (actor.organisationId !== document.organisationId) return { ok: false, reason: "TENANT_SCOPE_MISMATCH" };
  if (!["compliance_officer", "supervisor", "collector", "finance", "auditor", "creditor_admin", "creditor_viewer"].includes(actor.role)) {
    return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
  }
  if (document.quarantined || document.malwareScan !== "clean" ||
      !document.id.trim() || !document.subjectId.trim() || !document.objectKey.trim() ||
      !/^[a-f0-9]{64}$/i.test(document.sha256) ||
      !Number.isSafeInteger(document.sizeBytes) || document.sizeBytes <= 0 ||
      !["application/pdf", "image/jpeg", "image/png"].includes(document.contentType)) {
    return { ok: false, reason: "DOCUMENT_UNAVAILABLE" };
  }
  if (document.legalHold) return { ok: false, reason: "RETENTION_HOLD" };
  if (document.retentionUntil) {
    const until = Date.parse(document.retentionUntil);
    if (!Number.isFinite(until)) return { ok: false, reason: "DOCUMENT_UNAVAILABLE" };
    if (until > Date.now()) return { ok: false, reason: "RETENTION_HOLD" };
  }
  return { ok: true, documentId: document.id, organisationId: document.organisationId, objectKey: document.objectKey };
}
