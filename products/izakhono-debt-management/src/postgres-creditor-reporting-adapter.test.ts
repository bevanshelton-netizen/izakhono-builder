import { strict as assert } from "node:assert";
import {
  createPostgresCreditorReportingRuntime,
  type PgConnection,
  type PgPool,
  type PgQueryResult,
} from "./postgres-creditor-reporting-adapter";
import { runCreditorDashboard } from "./creditor-reporting-runtime";

const tenant = "11111111-1111-4111-8111-111111111111";
const actor = "22222222-2222-4222-8222-222222222222";

class FakeConnection implements PgConnection {
  statements: Array<{ sql: string; values: readonly unknown[] }> = [];
  released = false;
  failAudit = false;
  missingBalance = false;

  async query<Row = Record<string, unknown>>(
    sql: string,
    values: readonly unknown[] = [],
  ): Promise<PgQueryResult<Row>> {
    this.statements.push({ sql, values });
    if (sql.includes("FROM cases AS c")) {
      const row = {
        id: "33333333-3333-4333-8333-333333333333",
        organisation_id: tenant,
        opened_on: "2026-12-10",
        status: "open",
        currency: "ZAR",
        outstanding_minor: this.missingBalance ? null : "12500",
        paid_minor: "2500",
      };
      return { rows: [row as Row], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO audit_events")) {
      return {
        rows: this.failAudit ? [] : [{ id: "44444444-4444-4444-8444-444444444444" } as Row],
        rowCount: this.failAudit ? 0 : 1,
      };
    }
    return { rows: [], rowCount: 0 };
  }

  release() { this.released = true; }
}

class FakePool implements PgPool {
  connections: FakeConnection[] = [];
  async connect() {
    const connection = new FakeConnection();
    this.connections.push(connection);
    return connection;
  }
}

async function main() {
  const pool = new FakePool();
  const runtime = createPostgresCreditorReportingRuntime({
    pool,
    resolveSession: async () => ({
      userId: actor,
      organisationId: tenant,
      role: "creditor_admin",
      active: true,
      mfaEnrolled: true,
    }),
    createEventId: () => "report-event-1",
    now: () => "2026-12-17T05:00:00Z",
  });

  const result = await runCreditorDashboard(
    { from: "2026-12-01", to: "2026-12-31", organisationId: "attacker-tenant" } as { from: string; to: string },
    runtime,
  );
  assert.equal(result.ok, true);
  const connection = pool.connections[0];
  assert.deepEqual(connection.statements.map((x) => x.sql === "BEGIN" ? "BEGIN" :
    x.sql === "COMMIT" ? "COMMIT" :
    x.sql === "ROLLBACK" ? "ROLLBACK" :
    x.sql.includes("set_config") ? "SET_LOCAL_CONTEXT" :
    x.sql.includes("FROM cases AS c") ? "TENANT_REPORT_QUERY" :
    x.sql.includes("INSERT INTO audit_events") ? "AUDIT_INSERT" : "OTHER"),
    ["BEGIN", "SET_LOCAL_CONTEXT", "TENANT_REPORT_QUERY", "AUDIT_INSERT", "COMMIT"]);
  assert.deepEqual(connection.statements[1].values, [tenant, actor]);
  const reportQuery = connection.statements.find((x) => x.sql.includes("FROM cases AS c"));
  assert.deepEqual(reportQuery?.values, [tenant, "2026-12-01", "2026-12-31"]);
  assert.match(reportQuery!.sql, /c\.organisation_id = \$1::uuid/);
  assert.match(reportQuery!.sql, /le\.created_at >= \$2::date/);
  assert.match(reportQuery!.sql, /le\.created_at < \(\$3::date \+ INTERVAL '1 day'\)/);
  assert.equal(connection.released, true);
  if (result.ok) {
    assert.equal(result.dashboard.organisationId, tenant);
    assert.equal(result.dashboard.metrics.find((x) => x.key === "cases")?.value, 1);
  }

  const failedAuditPool = new FakePool();
  const failedConnection = await failedAuditPool.connect();
  failedConnection.failAudit = true;
  const failedRuntime = createPostgresCreditorReportingRuntime({
    pool: { connect: async () => failedConnection },
    resolveSession: async () => ({
      userId: actor, organisationId: tenant, role: "creditor_admin", active: true, mfaEnrolled: true,
    }),
    createEventId: () => "report-event-2",
    now: () => "2026-12-17T05:00:00Z",
  });
  const failed = await runCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, failedRuntime);
  assert.deepEqual(failed, { ok: false, status: 500, reason: "AUDIT_UNAVAILABLE" });
  assert.equal(failedConnection.statements.some((x) => x.sql === "COMMIT"), false);
  assert.equal(failedConnection.statements.some((x) => x.sql === "ROLLBACK"), true);
  assert.equal(failedConnection.released, true);

  const unknownBalancePool = new FakePool();
  const unknownBalanceConnection = await unknownBalancePool.connect();
  unknownBalanceConnection.missingBalance = true;
  const unknownBalanceRuntime = createPostgresCreditorReportingRuntime({
    pool: { connect: async () => unknownBalanceConnection },
    resolveSession: async () => ({
      userId: actor, organisationId: tenant, role: "creditor_admin", active: true, mfaEnrolled: true,
    }),
    createEventId: () => "report-event-3",
    now: () => "2026-12-17T05:00:00Z",
  });
  const unknownBalance = await runCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, unknownBalanceRuntime);
  assert.deepEqual(unknownBalance, { ok: false, status: 500, reason: "REPORT_FAILED" });
  assert.equal(unknownBalanceConnection.statements.some((x) => x.sql.includes("INSERT INTO audit_events")), false);
  assert.equal(unknownBalanceConnection.statements.some((x) => x.sql === "ROLLBACK"), true);

  const invalidPool = new FakePool();
  const invalidRuntime = createPostgresCreditorReportingRuntime({
    pool: invalidPool,
    resolveSession: async () => ({
      userId: "not-a-uuid", organisationId: tenant, role: "creditor_admin", active: true, mfaEnrolled: true,
    }),
    createEventId: () => "unused",
    now: () => "2026-12-17T05:00:00Z",
  });
  const invalid = await runCreditorDashboard({ from: "2026-12-01", to: "2026-12-31" }, invalidRuntime);
  assert.deepEqual(invalid, { ok: false, status: 500, reason: "REPORT_FAILED" });
  assert.equal(invalidPool.connections.length, 0);

  console.log("postgres-creditor-reporting-adapter: 21 assertions passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
