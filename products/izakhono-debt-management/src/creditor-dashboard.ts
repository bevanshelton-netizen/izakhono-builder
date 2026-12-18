import type { CreditorReport } from "./creditor-reporting";

export interface CreditorDashboardMetric {
  key: "cases" | "open_cases" | "settled_cases" | "outstanding" | "recovered";
  label: string;
  value: number | Array<{ currency: string; minorUnits: number }>;
}
export interface CreditorDashboardView {
  organisationId: string;
  period: { from: string; to: string };
  metrics: CreditorDashboardMetric[];
  statusBreakdown: Array<{ status: string; count: number }>;
  generatedAt: string;
}
export type CreditorDashboardResult =
  | { ok: true; dashboard: CreditorDashboardView }
  | { ok: false; reason: "INVALID_REPORT" };

/**
 * Maps an already-authorised aggregate report to a presentation-safe view.
 * This is a view-model contract only; it does not authenticate, query, or persist.
 */
export function buildCreditorDashboard(report: CreditorReport): CreditorDashboardResult {
  if (!report.organisationId.trim() || !report.audit.eventId.trim() ||
      report.audit.organisationId !== report.organisationId ||
      report.audit.action !== "creditor.report_generated" ||
      !Number.isFinite(Date.parse(report.audit.occurredAt)) ||
      !Number.isSafeInteger(report.caseCount) || report.caseCount < 0 ||
      report.period.from > report.period.to) {
    return { ok: false, reason: "INVALID_REPORT" };
  }
  const statuses = Object.entries(report.countsByStatus)
    .filter(([status, count]) => /^[a-z][a-z0-9_]{0,47}$/.test(status) &&
      Number.isSafeInteger(count) && count >= 0)
    .sort(([a], [b]) => a.localeCompare(b));
  if (statuses.length !== Object.keys(report.countsByStatus).length ||
      statuses.reduce((sum, [, count]) => sum + count, 0) !== report.caseCount) {
    return { ok: false, reason: "INVALID_REPORT" };
  }
  const currencies = Object.entries(report.balancesByCurrency)
    .filter(([currency, value]) => /^[A-Z]{3}$/.test(currency) &&
      Number.isSafeInteger(value.outstandingMinor) && value.outstandingMinor >= 0 &&
      Number.isSafeInteger(value.paidMinor) && value.paidMinor >= 0)
    .sort(([a], [b]) => a.localeCompare(b));
  if (currencies.length !== Object.keys(report.balancesByCurrency).length) {
    return { ok: false, reason: "INVALID_REPORT" };
  }
  const sumStatus = (wanted: string) => statuses.find(([status]) => status === wanted)?.[1] ?? 0;
  return {
    ok: true,
    dashboard: {
      organisationId: report.organisationId,
      period: { ...report.period },
      metrics: [
        { key: "cases", label: "Cases in period", value: report.caseCount },
        { key: "open_cases", label: "Open cases", value: sumStatus("open") },
        { key: "settled_cases", label: "Settled cases", value: sumStatus("settled") },
        { key: "outstanding", label: "Outstanding balance", value: currencies.map(([currency, v]) => ({ currency, minorUnits: v.outstandingMinor })) },
        { key: "recovered", label: "Payments recorded", value: currencies.map(([currency, v]) => ({ currency, minorUnits: v.paidMinor })) },
      ],
      statusBreakdown: statuses.map(([status, count]) => ({ status, count })),
      generatedAt: report.audit.occurredAt,
    },
  };
}
