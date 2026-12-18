import { strict as assert } from "node:assert";
import { buildCreditorDashboard } from "./creditor-dashboard";
import type { CreditorReport } from "./creditor-reporting";

const report: CreditorReport = {
  organisationId: "tenant-a",
  period: { from: "2026-12-01", to: "2026-12-31" },
  caseCount: 3,
  countsByStatus: { open: 2, settled: 1 },
  balancesByCurrency: { ZAR: { outstandingMinor: 12000, paidMinor: 8000 } },
  audit: { eventId: "evt-1", actorUserId: "admin-a", organisationId: "tenant-a", action: "creditor.report_generated", occurredAt: "2026-12-17T00:00:00Z" },
};
const result = buildCreditorDashboard(report);
assert.equal(result.ok, true);
if (result.ok) {
  assert.equal(result.dashboard.metrics.find((m) => m.key === "cases")?.value, 3);
  assert.equal(result.dashboard.metrics.find((m) => m.key === "open_cases")?.value, 2);
  assert.equal(result.dashboard.metrics.find((m) => m.key === "settled_cases")?.value, 1);
  assert.deepEqual(result.dashboard.metrics.find((m) => m.key === "outstanding")?.value, [{ currency: "ZAR", minorUnits: 12000 }]);
  assert.equal(result.dashboard.statusBreakdown.length, 2);
  assert.equal("debtorName" in result.dashboard, false);
}
assert.deepEqual(buildCreditorDashboard({ ...report, audit: { ...report.audit, organisationId: "tenant-b" } }), { ok: false, reason: "INVALID_REPORT" });
assert.deepEqual(buildCreditorDashboard({ ...report, countsByStatus: Object.fromEntries([["open", 2], ["settled", 1], ["__proto__", 1]]) }), { ok: false, reason: "INVALID_REPORT" });
assert.deepEqual(buildCreditorDashboard({ ...report, caseCount: 9 }), { ok: false, reason: "INVALID_REPORT" });
assert.deepEqual(buildCreditorDashboard({ ...report, balancesByCurrency: { ZAR: { outstandingMinor: -1, paidMinor: 0 } } }), { ok: false, reason: "INVALID_REPORT" });
console.log("creditor-dashboard: 10 assertions passed");
