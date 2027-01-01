import { authorize, type FortressPrincipal } from "./access-control.js";
import { createAuditEvent, type AuditEvent } from "./audit-log.js";

export type RecoveryAction = "read" | "request" | "approve" | "execute";

export interface RecoveryAuditStore {
  append(event: AuditEvent): Promise<void>;
  /** Atomically consume one durably recorded allowed approval matching every field; false means absent or already used. */
  consumeApprovedRequest(input: {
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

function isRecoveryAction(value: unknown): value is RecoveryAction {
  return typeof value === "string" && Object.hasOwn(PERMISSIONS, value);
}

export function createFortressRecoveryGate(auditStore: RecoveryAuditStore) {
  if (!auditStore || typeof auditStore.append !== "function" ||
      typeof auditStore.consumeApprovedRequest !== "function") {
    throw new TypeError("FORTRESS recovery audit store must implement append() and consumeApprovedRequest()");
  }

  return Object.freeze({
    async authorize(input: RecoveryAuthorizationInput): Promise<{ authorized: true; auditEvent: AuditEvent }> {
      if (!input || typeof input !== "object" || !input.principal ||
          typeof input.tenantId !== "string" || !input.tenantId.trim() || input.tenantId !== input.tenantId.trim() ||
          typeof input.resource !== "string" || !input.resource.trim() || input.resource !== input.resource.trim() ||
          !isRecoveryAction(input.action)) {
        throw new TypeError("valid principal, tenantId, action and resource are required");
      }
      let failure: Error | undefined;
      try {
        // Check authenticated role and tenant scope before attempting to consume an approval.
        authorize(input.principal, input.tenantId, PERMISSIONS[input.action]);
        if (input.action === "approve" || input.action === "execute") {
          if (!input.requestId?.trim() || input.requestId !== input.requestId.trim() ||
              !input.requesterId?.trim() || input.requesterId !== input.requesterId.trim()) {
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
          const approved = await auditStore.consumeApprovedRequest({
            requestId: input.requestId!,
            tenantId: input.tenantId,
            resource: input.resource,
            requesterId: input.requesterId!,
            approverId: input.approverId,
          });
          if (!approved) throw new Error("FORTRESS recovery execution requires an unused persisted matching approval");
        }
      } catch (error) {
        failure = error instanceof Error ? error : new Error(String(error));
      }

      const auditEvent = createAuditEvent({
        principalId: typeof input.principal?.id === "string" && input.principal.id.trim() ? input.principal.id : "unknown",
        tenantId: input.tenantId,
        action: "recovery:" + input.action,
        resource: input.resource,
        outcome: failure ? "DENIED" : "ALLOWED",
        ...(failure ? { reason: failure.message } : {}),
        ...(input.evidenceDigest ? { evidenceDigest: input.evidenceDigest } : {}),
        ...(input.requestId && input.requestId === input.requestId.trim() ? { requestId: input.requestId } : {}),
        ...(input.requesterId && input.requesterId === input.requesterId.trim() ? { requesterId: input.requesterId } : {}),
        ...(input.action === "approve" && !failure ? { approverId: input.principal.id } : {}),
        ...(input.action === "execute" && input.approverId && input.approverId === input.approverId.trim() ? { approverId: input.approverId } : {}),
      });
      // Fail closed: a permission is never granted if its audit event cannot be persisted.
      await auditStore.append(auditEvent);
      if (failure) throw failure;
      return { authorized: true, auditEvent };
    },
  });
}
