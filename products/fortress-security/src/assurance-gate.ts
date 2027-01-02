import { authorize, type FortressPrincipal } from "./access-control.js";
import { createAuditEvent, type AuditEvent } from "./audit-log.js";

export type AssuranceAction = "read" | "manage" | "risk_accept" | "guardian_signal";
export interface AssuranceAuditStore { append(event: AuditEvent): Promise<void>; }
export interface AssuranceAuthorizationInput {
  principal: FortressPrincipal;
  tenantId: string;
  cycleId: string;
  action: AssuranceAction;
  evidenceDigest?: string;
  riskAcceptedBy?: string;
}
const PERMISSIONS: Record<AssuranceAction,string> = {
  read: "assurance:read",
  manage: "assurance:manage",
  risk_accept: "assurance:risk-accept",
  guardian_signal: "assurance:signal",
};

/** Authorization and audit boundary for assurance operations. The caller must persist
 * the resulting state through PostgresAssuranceStore only after this gate succeeds. */
export function createFortressAssuranceGate(auditStore: AssuranceAuditStore) {
  if (!auditStore || typeof auditStore.append !== "function") throw new TypeError("FORTRESS assurance audit store must implement append()");
  return Object.freeze({
    async authorize(input: AssuranceAuthorizationInput): Promise<{ authorized: true; auditEvent: AuditEvent }> {
      if (!input?.principal || !input.tenantId?.trim() || !input.cycleId?.trim()) {
        throw new TypeError("principal, tenantId and cycleId are required");
      }
      let failure: Error | undefined;
      try {
        authorize(input.principal,input.tenantId,PERMISSIONS[input.action]);
        if (input.evidenceDigest && !/^[a-f0-9]{64}$/i.test(input.evidenceDigest)) {
          throw new Error("FORTRESS evidence digest must be a SHA-256 hexadecimal value.");
        }
        if (input.action === "risk_accept") {
          if (input.principal.role !== "OWNER" || !input.riskAcceptedBy || input.riskAcceptedBy !== input.principal.id) {
            throw new Error("FORTRESS risk acceptance requires the authenticated OWNER to approve as themselves.");
          }
        }
      } catch(error) { failure = error instanceof Error ? error : new Error(String(error)); }
      const event=createAuditEvent({
        principalId:input.principal.id,tenantId:input.tenantId,
        action:"assurance:"+input.action,resource:input.cycleId,
        outcome:failure?"DENIED":"ALLOWED",
        ...(failure?{reason:failure.message}:{}),
        ...(input.evidenceDigest?{evidenceDigest:input.evidenceDigest}:{})
      });
      await auditStore.append(event);
      if(failure) throw failure;
      return {authorized:true,auditEvent:event};
    }
  });
}
