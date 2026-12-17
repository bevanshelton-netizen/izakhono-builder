export type DebtSessionRole = "compliance_officer" | "supervisor" | "collector" | "finance" | "auditor" | "creditor_admin" | "creditor_viewer";

export interface VerifiedDebtSession {
  actorId: string;
  tenantId: string;
  role: DebtSessionRole;
  accountStatus: "active" | "invited" | "suspended" | "closed";
  issuedAt: number;
  expiresAt: number;
  mfaVerifiedAt: number | null;
  sessionVersion: number;
  currentSessionVersion: number;
  revoked: boolean;
}

export type SessionDecision =
  | { allowed: true; actor: { userId: string; organisationId: string; role: DebtSessionRole; active: true; mfaEnrolled: true } }
  | { allowed: false; reason: "SESSION_INVALID" | "SESSION_EXPIRED" | "ACCOUNT_NOT_ACTIVE" | "MFA_REQUIRED" | "MFA_STALE" | "SESSION_REVOKED" | "SESSION_VERSION_MISMATCH" | "STEP_UP_REQUIRED" };

const ALLOWED_ROLES = new Set<DebtSessionRole>(["compliance_officer", "supervisor", "collector", "finance", "auditor", "creditor_admin", "creditor_viewer"]);

/** Post-verification policy only. A trusted adapter must verify the cryptographic session,
 * load current account/session state from durable storage, and pass verified claims here.
 * This function does not verify credentials, TOTP or JWTs. */
export function assessVerifiedDebtSession(session: VerifiedDebtSession | null, now: number,
  options: { requireFreshMfa?: boolean; requireStepUp?: boolean } = {}): SessionDecision {
  if (!session || !session.actorId.trim() || !session.tenantId.trim() ||
      !Number.isFinite(now) || !Number.isFinite(session.issuedAt) ||
      !Number.isFinite(session.expiresAt) || session.expiresAt <= session.issuedAt ||
      !ALLOWED_ROLES.has(session.role) ||
      session.issuedAt > now + 60_000) return { allowed: false, reason: "SESSION_INVALID" };
  if (session.revoked) return { allowed: false, reason: "SESSION_REVOKED" };
  if (!Number.isSafeInteger(session.sessionVersion) || session.sessionVersion <= 0 ||
      !Number.isSafeInteger(session.currentSessionVersion) || session.currentSessionVersion <= 0 ||
      session.sessionVersion !== session.currentSessionVersion) return { allowed: false, reason: "SESSION_VERSION_MISMATCH" };
  if (session.expiresAt <= now) return { allowed: false, reason: "SESSION_EXPIRED" };
  if (session.accountStatus !== "active") return { allowed: false, reason: "ACCOUNT_NOT_ACTIVE" };
  if (session.mfaVerifiedAt === null || !Number.isFinite(session.mfaVerifiedAt)) return { allowed: false, reason: "MFA_REQUIRED" };
  if (session.mfaVerifiedAt > now + 60_000) return { allowed: false, reason: "SESSION_INVALID" };
  const mfaAge = now - session.mfaVerifiedAt;
  if (options.requireStepUp && mfaAge > 5 * 60_000) return { allowed: false, reason: "STEP_UP_REQUIRED" };
  if (options.requireFreshMfa && mfaAge > 12 * 60 * 60_000) return { allowed: false, reason: "MFA_STALE" };
  return { allowed: true, actor: { userId: session.actorId, organisationId: session.tenantId, role: session.role, active: true, mfaEnrolled: true } };
}
