import { authorize, type FortressPrincipal } from "./access-control.js";
import { createAuditEvent, type AuditEvent } from "./audit-log.js";

export type RecoveryAction = "read" | "request" | "approve" | "execute";

export interface RecoveryAuditStore {
  append(event: AuditEvent): Promise<void>;
  /**
   * Must return true only for a durably recorded approval matching every supplied
   * field. Implementations must not infer approval from caller-supplied metadata.
   */
  hasApprovedRequest(input: {
    requestId: string;
    tenantId: string;
    resource: string;
    requesterId: string;
    approverId: string;
  }): Promise<boolean>;
}

export interface RecoveryAuthorizationInput {
  principal: FortressPrincipal;
  tenantId: string;
  action: RecoveryAction;
  resource: string;
  requestId?: string;
  evidenceDigest?: string;
  requesterId?: string;
  approverId?: string;
}

const PERMISSIONS: Record<RecoveryAction, string> = {
  read: "recovery:read",
  request: "recovery:request",
  approve: "recovery:approve",
  execute: "recovery:execute",
};

export function createFortressRecoveryGate(auditStore: RecoveryAuditStore) {
  if (!auditStore || typeof auditStore.append !== "function" ||
      typeof auditStore.hasApprovedRequest !== "function") {
    throw new TypeError("FORTRESS recovery audit store must implement append() and hasApprovedRequest()");
  }

  return Object.freeze({
    async authorize(input: RecoveryAuthorizationInput): Promise<{ authorized: true; auditEvent: AuditEvent }> {
      if (!input || !input.principal || !input.tenantId || !input.resource) {
        throw new TypeError("principal, tenantId and resource are required");
      }
      let failure: Error | undefined;
      try {
        if (input.action === "approve" || input.action === "execute") {
          if (!input.requestId || !input.requestId.trim() || !input.requesterId || !input.requesterId.trim()) {
            throw new Error("FORTRESS recovery approval requires a request ID and requester identity");
          }
          if (input.requesterId === input.principal.id) {
            throw new Error("FORTRESS recovery approval requires a distinct reviewer");
          }
        }
        if (input.action === "approve" && input.approverId !== undefined && input.approverId !== input.principal.id) {
          throw new Error("FORTRESS approval identity must match the authenticated principal");
        }
        if (input.action === "execute") {
          if (!input.approverId || input.approverId !== input.principal.id) {
            throw new Error("FORTRESS recovery execution must be performed by the authenticated approver");
          }
          const approved = await auditStore.hasApprovedRequest({
            requestId: input.requestId!,
            tenantId: input.tenantId,
            resource: input.resource,
            requesterId: input.requesterId!,
            approverId: input.approverId,
          });
          if (!approved) {
            throw new Error("FORTRESS recovery execution requires a persisted matching approval");
          }
        }
        authorize(input.principal, input.tenantId, PERMISSIONS[input.action]);
      } catch (error) {
        failure = error instanceof Error ? error : new Error(String(error));
      }

      const auditEvent = createAuditEvent({
        principalId: input.principal.id,
        tenantId: input.tenantId,
        action: "recovery:" + input.action,
        resource: input.resource,
        outcome: failure ? "DENIED" : "ALLOWED",
        ...(failure ? { reason: failure.message } : {}),
        ...(input.evidenceDigest ? { evidenceDigest: input.evidenceDigest } : {}),
      });
      // Fail closed: a permission is never granted if its audit event cannot be persisted.
      await auditStore.append(auditEvent);
      if (failure) throw failure;
      return { authorized: true, auditEvent };
    },
  });
}
