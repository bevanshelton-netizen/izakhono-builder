export type CreditorExportRole = "creditor_admin" | "creditor_viewer" | "auditor" | "compliance_officer" | "supervisor" | "collector" | "finance";

export interface CreditorExportActor {
  userId: string;
  organisationId: string;
  role: CreditorExportRole;
  active: boolean;
  mfaVerifiedAt: number | null;
}

export interface CreditorExportRequest {
  requestId: string;
  organisationId: string;
  from: string;
  to: string;
  format: "csv" | "pdf";
  fields: readonly string[];
  containsAccountLevelData: boolean;
}

export type CreditorExportDecision =
  | { allowed: true; audit: { event: "CREDITOR_AGGREGATE_EXPORT_APPROVED"; requestId: string; organisationId: string; actorUserId: string; from: string; to: string; format: "csv" | "pdf"; fields: readonly string[] } }
  | { allowed: false; reason: "ACTOR_NOT_AUTHORISED" | "TENANT_SCOPE_MISMATCH" | "STEP_UP_REQUIRED" | "INVALID_EXPORT_REQUEST" | "UNSAFE_EXPORT_SCOPE" };

const AGGREGATE_FIELDS = new Set([
  "caseCount", "openCaseCount", "settledCaseCount", "countsByStatus",
  "outstandingByCurrency", "paymentsByCurrency", "currency",
]);
const DAY = 24 * 60 * 60 * 1000;

function validDate(value: string): boolean {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Authorises only short-lived, aggregate-only exports. It never generates or stores a file. */
export function authoriseCreditorExport(
  actor: CreditorExportActor,
  request: CreditorExportRequest,
  now: number,
): CreditorExportDecision {
  if (!actor.active || !actor.userId.trim() || !actor.organisationId.trim() ||
      !["creditor_admin", "auditor"].includes(actor.role)) {
    return { allowed: false, reason: "ACTOR_NOT_AUTHORISED" };
  }
  if (actor.organisationId !== request.organisationId) {
    return { allowed: false, reason: "TENANT_SCOPE_MISMATCH" };
  }
  if (!Number.isFinite(now) || actor.mfaVerifiedAt === null ||
      !Number.isFinite(actor.mfaVerifiedAt) || actor.mfaVerifiedAt > now + 60_000 ||
      now - actor.mfaVerifiedAt > 5 * 60_000) {
    return { allowed: false, reason: "STEP_UP_REQUIRED" };
  }
  if (!request.requestId.trim() || !validDate(request.from) || !validDate(request.to) ||
      request.to < request.from || !["csv", "pdf"].includes(request.format) ||
      request.fields.length === 0 || new Set(request.fields).size !== request.fields.length) {
    return { allowed: false, reason: "INVALID_EXPORT_REQUEST" };
  }
  // A report must never include dates that have not happened yet.
  if (Date.parse(request.to + "T00:00:00Z") > now) {
    return { allowed: false, reason: "INVALID_EXPORT_REQUEST" };
  }
  const days = (Date.parse(request.to + "T00:00:00Z") - Date.parse(request.from + "T00:00:00Z")) / DAY;
  if (days > 366) return { allowed: false, reason: "INVALID_EXPORT_REQUEST" };
  if (request.containsAccountLevelData || request.fields.some((field) => !AGGREGATE_FIELDS.has(field))) {
    return { allowed: false, reason: "UNSAFE_EXPORT_SCOPE" };
  }
  return {
    allowed: true,
    audit: {
      event: "CREDITOR_AGGREGATE_EXPORT_APPROVED",
      requestId: request.requestId,
      organisationId: actor.organisationId,
      actorUserId: actor.userId,
      from: request.from,
      to: request.to,
      format: request.format,
      fields: [...request.fields],
    },
  };
}
