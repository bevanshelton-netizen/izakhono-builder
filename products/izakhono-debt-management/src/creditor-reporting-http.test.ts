import { strict as assert } from "node:assert";
import { createCreditorReportingHttpHandler } from "./creditor-reporting-http";
import type { CreditorReportingRuntime } from "./creditor-reporting-runtime";

const tenant = "tenant-from-session";
const actor = "actor-from-session";

function runtime(overrides: Partial<CreditorReportingRuntime> = {}) {
  const calls: string[] = [];
  const base: CreditorReportingRuntime = {
    resolveSession: async () => ({
      userId: actor, organisationId: tenant, role: "creditor_admin", active: true, mfaEnrolled: true,
    }),
    withTenantTransaction: async (scope, work) => {
      calls.push("transaction");
      assert.deepEqual(scope, { organisationId: tenant, actorUserId: actor });
      try {
        const result = await work({
          queryCases: async (period) => {
            calls.push("query");
            assert.deepEqual(period, { from: "2026-12-01", to: "2026-12-31" });
            return [{
              id: "case-1", organisationId: tenant, openedOn: "2026-12-10",
              status: "open", currency: "ZAR", outstandingMinor: 10000, paidMinor: 500,
            }];
          },
          appendAudit: async (event) => {
            calls.push("audit");
            assert.equal(event.organisationId, tenant);
            assert.equal(event.actorUserId, actor);
            return true;
          },
        });
        calls.push("commit");
        return result;
      } catch (error) {
        calls.push("rollback");
        throw error;
      }
    },
    createEventId: () => "http-event",
    now: () => "2026-12-17T05:00:00Z",
  };
  return { value: { ...base, ...overrides }, calls };
}

async function main() {
  const setup = runtime();
  const handler = createCreditorReportingHttpHandler(setup.value);
  const response = await handler(new Request(
    "https://debt.example.test/api/creditors/reports?from=2026-12-01&to=2026-12-31&organisationId=attacker&actor=attacker",
  ));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  const body = await response.json() as { ok: boolean; dashboard?: { organisationId: string } };
  assert.equal(body.ok, true);
  assert.equal(body.dashboard?.organisationId, tenant);
  assert.deepEqual(setup.calls, ["transaction", "query", "audit", "commit"]);

  const method = runtime();
  const methodResponse = await createCreditorReportingHttpHandler(method.value)(
    new Request("https://debt.example.test/api/creditors/reports", { method: "POST" }),
  );
  assert.equal(methodResponse.status, 405);
  assert.equal(methodResponse.headers.get("allow"), "GET");
  assert.deepEqual(method.calls, []);

  const invalid = runtime();
  const invalidResponse = await createCreditorReportingHttpHandler(invalid.value)(
    new Request("https://debt.example.test/api/creditors/reports?from=bad&to=2026-12-31"),
  );
  assert.equal(invalidResponse.status, 422);
  assert.deepEqual(invalid.calls, ["transaction", "rollback"]);

  const anonymous = runtime({ resolveSession: async () => null });
  const anonymousResponse = await createCreditorReportingHttpHandler(anonymous.value)(
    new Request("https://debt.example.test/api/creditors/reports?from=2026-12-01&to=2026-12-31"),
  );
  assert.equal(anonymousResponse.status, 401);
  assert.deepEqual(anonymous.calls, []);

  console.log("creditor-reporting-http: 12 assertions passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
