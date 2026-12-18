import { strict as assert } from "node:assert";
import { runCreditorDashboard, type CreditorReportingRuntime } from "./creditor-reporting-runtime";
import type { CreditorReportCase } from "./creditor-reporting";

async function main() {
  const session = {
    userId: "server-user",
    organisationId: "tenant-server",
    role: "creditor_admin" as const,
    active: true,
    mfaEnrolled: true,
  };
  const rows: CreditorReportCase[] = [{
    id: "case-1", organisationId: "tenant-server", openedOn: "2026-12-10",
    status: "open", currency: "ZAR", outstandingMinor: 2500, paidMinor: 0,
  }];
  const calls: string[] = [];
  const runtime: CreditorReportingRuntime = {
    resolveSession: async () => { calls.push("session"); return session; },
    withTenantTransaction: async (scope, work) => {
      calls.push("begin");
      assert.deepEqual(scope, { organisationId: "tenant-server", actorUserId: "server-user" });
      const result = await work({
        queryCases: async (period) => {
          calls.push("query");
          assert.deepEqual(period, { from: "2026-12-01", to: "2026-12-31" });
          return rows;
        },
        appendAudit: async (event) => {
          calls.push("audit");
          assert.equal(event.organisationId, "tenant-server");
          assert.equal(event.actorUserId, "server-user");
          return true;
        },
      });
      calls.push("commit");
      return result;
    },
    createEventId: () => "runtime-event",
    now: () => "2026-12-17T04:00:00Z",
  };

  const result = await runCreditorDashboard(
    { from: "2026-12-01", to: "2026-12-31", organisationId: "attacker-tenant" } as { from: string; to: string },
    runtime,
  );
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ["session", "begin", "query", "audit", "commit"]);

  const anonymousCalls: string[] = [];
  const anonymous: CreditorReportingRuntime = {
    ...runtime,
    resolveSession: async () => null,
    withTenantTransaction: async () => { anonymousCalls.push("transaction"); throw new Error("must not run"); },
  };
  const denied = await runCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, anonymous);
  assert.deepEqual(denied, { ok: false, status: 401, reason: "UNAUTHENTICATED" });
  assert.deepEqual(anonymousCalls, []);

  const transactionFailure: CreditorReportingRuntime = {
    ...runtime,
    withTenantTransaction: async () => { throw new Error("database unavailable"); },
  };
  assert.deepEqual(
    await runCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, transactionFailure),
    { ok: false, status: 500, reason: "REPORT_FAILED" },
  );

  console.log("creditor-reporting-runtime: 12 assertions passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
