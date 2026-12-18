export type DebtRole =
  | "compliance_officer"
  | "supervisor"
  | "collector"
  | "finance"
  | "auditor"
  | "creditor_admin"
  | "creditor_viewer";

export type DebtAction =
  | "creditor.read"
  | "creditor.manage"
  | "mandate.read"
  | "mandate.submit"
  | "mandate.approve"
  | "account.read"
  | "account.import"
  | "account.review"
  | "case.assign"
  | "case.review"
  | "case.contact_request"
  | "payment.import"
  | "payment.reconcile"
  | "report.export"
  | "compliance.override"
  | "audit.read";

const grants: Record<DebtRole, readonly DebtAction[]> = {
  compliance_officer: ["creditor.read", "mandate.read", "mandate.approve", "account.read", "account.review", "case.review", "report.export", "compliance.override", "audit.read"],
  supervisor: ["creditor.read", "mandate.read", "account.read", "account.review", "case.assign", "case.review", "case.contact_request", "payment.import", "payment.reconcile", "report.export", "audit.read"],
  collector: ["mandate.read", "account.read", "case.review", "case.contact_request"],
  finance: ["creditor.read", "account.read", "payment.import", "payment.reconcile", "report.export"],
  auditor: ["creditor.read", "mandate.read", "account.read", "report.export", "audit.read"],
  creditor_admin: ["creditor.read", "creditor.manage", "mandate.read", "mandate.submit", "account.read", "account.import", "report.export"],
  creditor_viewer: ["creditor.read", "mandate.read", "account.read"],
};

export interface AccessRequest {
  authenticated: boolean;
  userStatus: "active" | "invited" | "suspended" | "closed";
  mfaEnrolled: boolean;
  role: DebtRole;
  userOrganisationId: string | null;
  resourceOrganisationId: string;
  action: DebtAction;
}

export type AccessDecision =
  | { allowed: true }
  | { allowed: false; reason: "AUTHENTICATION_REQUIRED" | "USER_NOT_ACTIVE" | "MFA_REQUIRED" | "TENANT_SCOPE_MISMATCH" | "ROLE_NOT_PERMITTED" };

export function assessAccess(request: AccessRequest): AccessDecision {
  if (!request.authenticated) return { allowed: false, reason: "AUTHENTICATION_REQUIRED" };
  if (request.userStatus !== "active") return { allowed: false, reason: "USER_NOT_ACTIVE" };
  if (!request.mfaEnrolled) return { allowed: false, reason: "MFA_REQUIRED" };
  if (!request.userOrganisationId || request.userOrganisationId !== request.resourceOrganisationId) {
    return { allowed: false, reason: "TENANT_SCOPE_MISMATCH" };
  }
  if (!grants[request.role].includes(request.action)) return { allowed: false, reason: "ROLE_NOT_PERMITTED" };
  return { allowed: true };
}
