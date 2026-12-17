import { buildCreditorReport, type CreditorReportCase, type CreditorReportRole } from "./creditor-reporting";
import { buildCreditorDashboard, type CreditorDashboardView } from "./creditor-dashboard";

export interface ReportingSession {
  userId: string;
  organisationId: string;
  role: CreditorReportRole;
  active: boolean;
  mfaEnrolled: boolean;
}
export interface ReportingAuditEvent {
  eventId: string;
  actorUserId: string;
  organisationId: string;
  action: "creditor.report_generated";
  occurredAt: string;
}
export interface CreditorReportingDependencies {
  resolveSession(): Promise<ReportingSession | null>;
  queryCases(input: { organisationId: string; from: string; to: string }): Promise<readonly CreditorReportCase[]>;
  appendAudit(event: ReportingAuditEvent): Promise<boolean>;
  createEventId(): string;
  now(): string;
}
export type CreditorDashboardApiResult =
  | { ok: true; dashboard: CreditorDashboardView }
  | { ok: false; status: 401 | 403 | 422 | 500; reason: "UNAUTHENTICATED" | "FORBIDDEN" | "INVALID_PERIOD" | "REPORT_FAILED" | "AUDIT_UNAVAILABLE" };

/**
 * Server-handler orchestration contract. The browser supplies only a date range:
 * tenant, actor and role are always resolved from the authenticated session.
 * The repository must implement parameterised tenant-scoped SQL and RLS.
 */
function isValidIsoDate(value: string): boolean {\n  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;\n  const parsed = new Date(value + "T00:00:00.000Z");\n  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;\n}\n\nexport async function getCreditorDashboard(
  input: { from: string; to: string },
  deps: CreditorReportingDependencies,
): Promise<CreditorDashboardApiResult> {
  let session: ReportingSession | null;
  try {
    session = await deps.resolveSession();
  } catch {
    return { ok: false, status: 500, reason: "REPORT_FAILED" };
  }
  if (!session) return { ok: false, status: 401, reason: "UNAUTHENTICATED" };
  if (!session.active || !session.mfaEnrolled || !session.userId.trim() ||
      !session.organisationId.trim() ||
      !["creditor_admin", "creditor_viewer", "auditor"].includes(session.role)) {
    return { ok: false, status: 403, reason: "FORBIDDEN" };
  }

  if (!isValidIsoDate(input.from) || !isValidIsoDate(input.to) || input.from > input.to) {\n    return { ok: false, status: 422, reason: "INVALID_PERIOD" };\n  }\n\n  const eventId = deps.createEventId();
  const occurredAt = deps.now();
  let rows: readonly CreditorReportCase[];
  try {
    rows = await deps.queryCases({
      organisationId: session.organisationId,
      from: input.from,
      to: input.to,
    });
  } catch {
    return { ok: false, status: 500, reason: "REPORT_FAILED" };
  }

  const built = buildCreditorReport(session, rows, { ...input, eventId, occurredAt });
  if (!built.ok) {
    return built.reason === "INVALID_PERIOD"
      ? { ok: false, status: 422, reason: "INVALID_PERIOD" }
      : { ok: false, status: 500, reason: "REPORT_FAILED" };
  }

  try {
    const persisted = await deps.appendAudit({
      eventId,
      actorUserId: session.userId,
      organisationId: session.organisationId,
      action: "creditor.report_generated",
      occurredAt,
    });
    if (!persisted) return { ok: false, status: 500, reason: "AUDIT_UNAVAILABLE" };
  } catch {
    return { ok: false, status: 500, reason: "AUDIT_UNAVAILABLE" };
  }

  const dashboard = buildCreditorDashboard(built.report);
  return dashboard.ok
    ? { ok: true, dashboard: dashboard.dashboard }
    : { ok: false, status: 500, reason: "REPORT_FAILED" };
}
