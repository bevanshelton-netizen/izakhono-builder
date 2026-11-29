import { authorize, type FortressPrincipal } from "../../fortress-security/src/access-control";
import type { FortressPasskeyPolicy } from "./admin-passkeys";

export interface FortressAuditDatabase {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      run(): Promise<unknown>;
    };
  };
}

/**
 * IZAKHONO identity delegates privileged access decisions to FORTRESS's
 * access-control policy and persists its audit events in the FORTRESS ledger.
 * Any policy exception or audit write failure is fail-closed by the caller.
 */
export class D1FortressPasskeyPolicy implements FortressPasskeyPolicy {
  constructor(
    private readonly db: FortressAuditDatabase,
    private readonly tenantId = "izakhono",
  ) {}

  async allow(input: {
    subjectId: string;
    action: "passkey:enroll" | "admin:login" | "admin:access" | "admin:passkey:step-up" | "admin:passkey:revoke";
    credentialId?: string;
  }): Promise<boolean> {
    const principal: FortressPrincipal = {
      id: input.subjectId,
      tenantId: this.tenantId,
      role: "OWNER",
      active: true,
    };
    const permission = input.action === "passkey:enroll"
      ? "admin:passkey:enroll"
      : input.action === "admin:login"
        ? "admin:passkey:login"
        : input.action === "admin:access"
          ? "admin:session:access"
          : input.action === "admin:passkey:step-up"
            ? "admin:passkey:step-up"
            : "admin:passkey:revoke";
    try {
      authorize(principal, this.tenantId, permission);
      return true;
    } catch {
      await this.record({
        type: "fortress.admin.authorization." + input.action,
        subjectId: input.subjectId,
        credentialId: input.credentialId,
        at: new Date().toISOString(),
        outcome: "failure",
        reason: "policy_denied",
      });
      return false;
    }
  }

  async record(event: {
    type: string;
    subjectId?: string;
    credentialId?: string;
    at: string;
    outcome: "success" | "failure";
    reason?: string;
  }): Promise<void> {
    const occurredAt = event.at;
    const action = event.type.slice(0, 120);
    const resource = (event.credentialId || "administrator").slice(0, 180);
    const outcome = event.outcome === "success" ? "ALLOWED" : "DENIED";
    const canonical = JSON.stringify({
      tenantId: this.tenantId,
      principalId: event.subjectId || "anonymous",
      action,
      resource,
      outcome,
      occurredAt,
      reason: event.reason || null,
    });
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical)));
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
    await this.db.prepare(
      "INSERT INTO fortress_security_audit_events(id,occurred_at,principal_id,tenant_id,action,resource,outcome,reason,evidence_digest) VALUES(?,?,?,?,?,?,?,?,?)",
    ).bind(
      id,
      occurredAt,
      event.subjectId || "anonymous",
      this.tenantId,
      action,
      resource,
      outcome,
      (event.reason || "").slice(0, 240),
      Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join(""),
    ).run();
  }
}
