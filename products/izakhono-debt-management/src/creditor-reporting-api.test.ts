import { strict as assert } from "node:assert";
import { getCreditorDashboard, type CreditorReportingDependencies, type ReportingSession } from "./creditor-reporting-api";
import type { CreditorReportCase } from "./creditor-reporting";

async function main() {
const session: ReportingSession = {
  userId: "user-a", organisationId: "tenant-a", role: "creditor_admin", active: true, mfaEnrolled: true,
};
const rows: CreditorReportCase[] = [
  { id: "case-1", organisationId: "tenant-a", openedOn: "2026-12-10", status: "open", currency: "ZAR", outstandingMinor: 5000, paidMinor: 1000 },
];
function deps(overrides: Partial<CreditorReportingDependencies> = {}) {
  const calls: string[] = [];
  const base: CreditorReportingDependencies = {
    resolveSession: async () => session,
    queryCases: async (scope) => { calls.push("query"); assert.deepEqual(scope, { organisationId: "tenant-a", from: "2026-12-01", to: "2026-12-31" }); return rows; },
    appendAudit: async (event) => { calls.push("audit"); assert.deepEqual(event, { eventId: "evt-report", actorUserId: "user-a", organisationId: "tenant-a", action: "creditor.report_generated", occurredAt: "2026-12-17T04:00:00Z" }); return true; },
    createEventId: () => "evt-report",
    now: () => "2026-12-17T04:00:00Z",
  };
  return { dependencies: { ...base, ...overrides }, calls };
}

const success = deps();
const result = await getCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, success.dependencies);
assert.equal(result.ok, true);
assert.deepEqual(success.calls, ["query", "audit"]);
if (result.ok) {
  assert.equal(result.dashboard.organisationId, "tenant-a");
  assert.equal(result.dashboard.metrics.find((metric) => metric.key === "cases")?.value, 1);
}

const noSession = deps({ resolveSession: async () => null });
assert.deepEqual(await getCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, noSession.dependencies),
  { ok: false, status: 401, reason: "UNAUTHENTICATED" });
assert.equal(noSession.calls.length, 0);

const wrongRole = deps({ resolveSession: async () => ({ ...session, role: "collector" as never }) });
assert.deepEqual(await getCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, wrongRole.dependencies),
  { ok: false, status: 403, reason: "FORBIDDEN" });
assert.equal(wrongRole.calls.length, 0);

const inactive = deps({ resolveSession: async () => ({ ...session, active: false }) });
assert.deepEqual(await getCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, inactive.dependencies),
  { ok: false, status:  403, reason: "FORBIDDEN" });
assert.equal(inactive.calls.length, 0);

const noMfa = deps({ resolveSession: async () => ({ ...session, mfaEnrolled: false }) });
assert.deepEqual(await getCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, noMfa.dependencies),
  { ok: false, status: 403, reason: "FORBIDDEN" });
assert.equal(noMfa.calls.length, 0);

const invalidPeriod = deps();
assert.deepEqual(await getCreditorDashboard({ from: "2026-02-30", to: "2026-12-31" }, invalidPeriod.dependencies),
  { ok: false, status: 422, reason: "INVALID_PERIOD" });
assert.deepEqual(invalidPeriod.calls, []);

const auditFailure = deps({ appendAudit: async () => false });
assert.deepEqual(await getCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, auditFailure.dependencies),
  { ok: false, status: 500, reason: "AUDIT_UNAVAILABLE" });

const hostileTenant = deps({
  queryCases: async (scope) => {
    assert.equal(scope.organisationId, "tenant-a");
    return [...rows, { ...rows[0], id: "foreign-case", organisationId: "tenant-b", outstandingMinor: 999999 }];
  },
});
const hostileResult = await getCreditorDashboard(
  { from: "2026-12-01", to: "2026-12-31", organisationId: "tenant-b" } as { from: string; to: string },
  hostileTenant.dependencies,
);
assert.equal(hostileResult.ok, true);
if (hostileResult.ok) {
  assert.equal(hostileResult.dashboard.metrics.find((metric) => metric.key === "cases")?.value, 1);
  assert.deepEqual(hostileResult.dashboard.metrics.find((metric) => metric.key === "outstanding")?.value,
    [{ currency: "ZAR", minorUnits: 5000 }]);
}

const auditThrows = deps({ appendAudit: async () => { throw new Error("audit unavailable"); } });
assert.deepEqual(await getCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, auditThrows.dependencies),
  { ok: false, status: 500, reason: "AUDIT_UNAVAILABLE" });

const queryFailure = deps({ queryCases: async () => { throw new Error("db unavailable"); } });
assert.deepEqual(await getCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, queryFailure.dependencies),
  { ok: false, status: 500, reason: "REPORT_FAILED" });
console.log("creditor-reporting-api: 16 assertions passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
