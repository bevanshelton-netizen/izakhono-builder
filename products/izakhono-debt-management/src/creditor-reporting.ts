export type CreditorReportRole = "creditor_admin" | "creditor_viewer" | "auditor";
export interface CreditorReportActor {
  userId: string;
  organisationId: string;
  role: CreditorReportRole;
  active: boolean;
  mfaEnrolled: boolean;
}
export interface CreditorReportCase {
  id: string;
  organisationId: string;
  openedOn: string;
  status: string;
  currency: string;
  outstandingMinor: number;
  paidMinor: number;
}
export interface CreditorReportRequest {
  from: string;
  to: string;
  eventId: string;
  occurredAt: string;
}
export interface CreditorReport {
  organisationId: string;
  period: { from: string; to: string };
  caseCount: number;
  countsByStatus: Record<string, number>;
  balancesByCurrency: Record<string, { outstandingMinor: number; paidMinor: number }>;
  audit: { eventId: string; actorUserId: string; organisationId: string; action: "creditor.report_generated"; occurredAt: string };
}
export type CreditorReportResult =
  | { ok: true; report: CreditorReport }
  | { ok: false; reason: "ACTOR_NOT_AUTHORISED" | "TENANT_SCOPE_MISMATCH" | "INVALID_PERIOD" | "INVALID_REPORT_DATA" | "AUDIT_REQUIRED" };

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Aggregate-only creditor reporting policy. Callers must pass rows obtained
 * through server-enforced tenant-scoped queries. This function independently
 * filters by tenant and emits no debtor identity/contact/document fields.
 */
export function buildCreditorReport(
  actor: CreditorReportActor,
  rows: readonly CreditorReportCase[],
  request: CreditorReportRequest,
): CreditorReportResult {
  if (!actor.active || !actor.mfaEnrolled || !actor.userId ||
      !["creditor_admin", "creditor_viewer", "auditor"].includes(actor.role)) {
    return { ok: false, reason: "ACTOR_NOT_AUTHORISED" };
  }
  if (!actor.organisationId.trim()) return { ok: false, reason: "TENANT_SCOPE_MISMATCH" };
  if (!isIsoDate(request.from) || !isIsoDate(request.to) || request.from > request.to) {
    return { ok: false, reason: "INVALID_PERIOD" };
  }
  if (!request.eventId.trim() || !Number.isFinite(Date.parse(request.occurredAt))) {
    return { ok: false, reason: "AUDIT_REQUIRED" };
  }

  const scoped = rows.filter((row) => row.organisationId === actor.organisationId &&
    row.openedOn >= request.from && row.openedOn <= request.to);
  for (const row of scoped) {
    if (!row.id || !isIsoDate(row.openedOn) || !/^[A-Z]{3}$/.test(row.currency) ||
        !/^[a-z][a-z0-9_]{0,47}$/.test(row.status) || !Number.isSafeInteger(row.outstandingMinor) ||
        row.outstandingMinor < 0 || !Number.isSafeInteger(row.paidMinor) || row.paidMinor < 0) {
      return { ok: false, reason: "INVALID_REPORT_DATA" };
    }
  }

  const counts = new Map<string, number>();
  const balancesByCurrency: Record<string, { outstandingMinor: number; paidMinor: number }> = {};
  for (const row of scoped) {
    counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
    const balance = balancesByCurrency[row.currency] ?? { outstandingMinor: 0, paidMinor: 0 };
    balance.outstandingMinor += row.outstandingMinor;
    balance.paidMinor += row.paidMinor;
    if (!Number.isSafeInteger(balance.outstandingMinor) || !Number.isSafeInteger(balance.paidMinor)) {
      return { ok: false, reason: "INVALID_REPORT_DATA" };
    }
    balancesByCurrency[row.currency] = balance;
  }

  return {
    ok: true,
    report: {
      organisationId: actor.organisationId,
      period: { from: request.from, to: request.to },
      caseCount: scoped.length,
      countsByStatus: Object.fromEntries(counts),
      balancesByCurrency,
      audit: {
        eventId: request.eventId,
        actorUserId: actor.userId,
        organisationId: actor.organisationId,
        action: "creditor.report_generated",
        occurredAt: request.occurredAt,
      },
    },
  };
}
