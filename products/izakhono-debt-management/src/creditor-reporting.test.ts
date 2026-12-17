import { strict as assert } from "node:assert";
import { buildCreditorReport, type CreditorReportActor, type CreditorReportCase } from "./creditor-reporting";

const admin: CreditorReportActor = { userId: "admin-a", organisationId: "tenant-a", role: "creditor_admin", active: true, mfaEnrolled: true };
const rows: CreditorReportCase[] = [
  { id: "a1", organisationId: "tenant-a", openedOn: "2026-12-01", status: "open", currency: "ZAR", outstandingMinor: 12500, paidMinor: 2500 },
  { id: "a2", organisationId: "tenant-a", openedOn: "2026-12-15", status: "settled", currency: "ZAR", outstandingMinor: 0, paidMinor: 9000 },
  { id: "b1", organisationId: "tenant-b", openedOn: "2026-12-10", status: "open", currency: "ZAR", outstandingMinor: 999999, paidMinor: 0 },
  { id: "a3", organisationId: "tenant-a", openedOn: "2026-11-30", status: "open", currency: "ZAR", outstandingMinor: 700, paidMinor: 0 },
];
const request = { from: "2026-12-01", to: "2026-12-31", eventId: "report-1", occurredAt: "2026-12-17T00:00:00Z" };
const result = buildCreditorReport(admin, rows, request);
assert.equal(result.ok, true);
if (result.ok) {
  assert.equal(result.report.caseCount, 2);
  assert.deepEqual(result.report.countsByStatus, { open: 1, settled: 1 });
  assert.deepEqual(result.report.balancesByCurrency, { ZAR: { outstandingMinor: 12500, paidMinor: 11500 } });
  assert.equal(result.report.organisationId, "tenant-a");
  assert.equal(result.report.audit.actorUserId, "admin-a");
  assert.equal(result.report.audit.action, "creditor.report_generated");
  assert.equal("debtorName" in result.report, false);
}
assert.deepEqual(buildCreditorReport({ ...admin, organisationId: " " }, rows, request), { ok: false, reason: "TENANT_SCOPE_MISMATCH" });
assert.deepEqual(buildCreditorReport({ ...admin, role: "collector" as never }, rows, request), { ok: false, reason: "ACTOR_NOT_AUTHORISED" });
assert.deepEqual(buildCreditorReport({ ...admin, mfaEnrolled: false }, rows, request), { ok: false, reason: "ACTOR_NOT_AUTHORISED" });
assert.deepEqual(buildCreditorReport(admin, rows, { ...request, from: "2026-02-30" }), { ok: false, reason: "INVALID_PERIOD" });
assert.deepEqual(buildCreditorReport(admin, rows, { ...request, from: "2026-12-31", to: "2026-12-01" }), { ok: false, reason: "INVALID_PERIOD" });
assert.deepEqual(buildCreditorReport(admin, rows, { ...request, eventId: "" }), { ok: false, reason: "AUDIT_REQUIRED" });
assert.deepEqual(buildCreditorReport(admin, [{ ...rows[0], outstandingMinor: -1 }], request), { ok: false, reason: "INVALID_REPORT_DATA" });
assert.deepEqual(buildCreditorReport(admin, [{ ...rows[0], status: "__proto__" }], request), { ok: false, reason: "INVALID_REPORT_DATA" });\nconst viewer = buildCreditorReport({ ...admin, role: "creditor_viewer" }, rows, request);
assert.equal(viewer.ok, true);
const auditor = buildCreditorReport({ ...admin, role: "auditor" }, rows, request);
assert.equal(auditor.ok, true);
console.log("creditor-reporting: 13 assertions passed");
