import { authoriseRetentionExpiry, type RetentionActor, type RetentionDocument } from "./document-retention-policy";

export interface RetentionApproval {
  approvalId: string;
  organisationId: string;
  documentId: string;
  actorUserId: string;
  reason: string;
  approvedAt: string;
}
export interface RetentionClaim {
  approval: RetentionApproval;
  objectKey: string;
  claimId: string;
}
export type RetentionExecutionResult =
  | { ok: true; status: "deleted"; approvalId: string }
  | { ok: false; reason: "NOT_APPROVED" | "NOT_DUE" | "LEGAL_HOLD_ACTIVE" | "TENANT_SCOPE_MISMATCH" | "DOCUMENT_NOT_FOUND" | "INVALID_DOCUMENT" | "STORAGE_DELETE_FAILED" | "PERSISTENCE_FAILED" };

export interface RetentionExecutionRepository {
  /** Atomically re-read the document, revalidate scope/hold/date, append approval audit and set approved_pending. Commits before resolving. */
  approveAndPersist(input: {
    actor: RetentionActor;
    documentId: string;
    reason: string;
    now: string;
    approvalId: string;
  }): Promise<{ ok: true; approval: RetentionApproval } | { ok: false; reason: "NOT_DUE" | "LEGAL_HOLD_ACTIVE" | "TENANT_SCOPE_MISMATCH" | "DOCUMENT_NOT_FOUND" | "INVALID_DOCUMENT" | "PERSISTENCE_FAILED" }>;
  /** A second committed transaction locks/re-reads the row, rechecks legal hold and due date, appends deletion-intent audit and claims the row. */
  claimDeletion(input: {
    actor: RetentionActor;
    approval: RetentionApproval;
    now: string;
  }): Promise<{ ok: true; claim: RetentionClaim } | { ok: false; reason: "NOT_APPROVED" | "NOT_DUE" | "LEGAL_HOLD_ACTIVE" | "TENANT_SCOPE_MISMATCH" | "DOCUMENT_NOT_FOUND" | "INVALID_DOCUMENT" | "PERSISTENCE_FAILED" }>;
  /** Persist success/failure in a separate transaction; append-only audit event is mandatory. */
  recordDeletionOutcome(input: {
    actor: RetentionActor;
    claim: RetentionClaim;
    outcome: "deleted" | "failed";
    occurredAt: string;
    detail?: string;
  }): Promise<boolean>;
}
export interface PrivateObjectDeletionPort {
  /** Must be idempotent for claimId and delete only the exact immutable object key. */
  deleteObject(input: { objectKey: string; idempotencyKey: string }): Promise<void>;
}
export interface RetentionExecutionOptions {
  repository: RetentionExecutionRepository;
  storage: PrivateObjectDeletionPort;
  createId(): string;
  now(): Date;
}

/**
 * Orchestrates two committed audit transactions before calling storage.
 * The repository must enforce a DB constraint/trigger preventing legal-hold
 * activation once deletion has been claimed. Storage is never called on a
 * failed audit, failed recheck, or failed claim.
 */
export async function executeDocumentRetentionExpiry(
  options: RetentionExecutionOptions,
  actor: RetentionActor,
  document: RetentionDocument,
  reason: string,
): Promise<RetentionExecutionResult> {
  const now = options.now();
  const decision = authoriseRetentionExpiry(actor, document, now, reason);
  if (!decision.allowed) {
    if (decision.reason === "LEGAL_HOLD_ACTIVE") return { ok: false, reason: "LEGAL_HOLD_ACTIVE" };
    if (decision.reason === "TENANT_SCOPE_MISMATCH") return { ok: false, reason: "TENANT_SCOPE_MISMATCH" };
    if (decision.reason === "RETENTION_NOT_DUE") return { ok: false, reason: "NOT_DUE" };
    return { ok: false, reason: "INVALID_DOCUMENT" };
  }
  const approvalResult = await options.repository.approveAndPersist({
    actor, documentId: document.id, reason: decision.audit.reason,
    now: now.toISOString(), approvalId: options.createId(),
  });
  if (!approvalResult.ok) return approvalResult;
  const claimResult = await options.repository.claimDeletion({
    actor, approval: approvalResult.approval, now: options.now().toISOString(),
  });
  if (!claimResult.ok) return claimResult;
  try {
    await options.storage.deleteObject({
      objectKey: claimResult.claim.objectKey,
      idempotencyKey: claimResult.claim.claimId,
    });
  } catch {
    const recorded = await options.repository.recordDeletionOutcome({
      actor, claim: claimResult.claim, outcome: "failed",
      occurredAt: options.now().toISOString(), detail: "Private storage deletion failed; retry requires the same claim identifier.",
    }).catch(() => false);
    return { ok: false, reason: recorded ? "STORAGE_DELETE_FAILED" : "PERSISTENCE_FAILED" };
  }
  const recorded = await options.repository.recordDeletionOutcome({
    actor, claim: claimResult.claim, outcome: "deleted",
    occurredAt: options.now().toISOString(),
  }).catch(() => false);
  if (!recorded) return { ok: false, reason: "PERSISTENCE_FAILED" };
  return { ok: true, status: "deleted", approvalId: approvalResult.approval.approvalId };
}
