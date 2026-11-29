import assert from "node:assert/strict";
import { D1FortressPasskeyPolicy } from "./fortress-passkey-policy";

const statements: Array<{ sql: string; values: unknown[] }> = [];
const db = {
  prepare(sql: string) {
    return {
      bind(...values: unknown[]) {
        return {
          async first<T = Record<string, unknown>>() {
            const row = values[0] === "owner_primary"
              ? { principal_id: "owner_primary", tenant_id: "izakhono", role: "OWNER", active: 1 }
              : null;
            return row as T | null;
          },
          async run() { statements.push({ sql, values }); return { success: true }; },
        };
      },
    };
  },
};

async function main() {
  const policy = new D1FortressPasskeyPolicy(db);
  assert.equal(await policy.allow({ subjectId: "owner_primary", action: "admin:login" }), true);
  assert.equal(await policy.allow({ subjectId: "owner_primary", action: "passkey:enroll" }), true);
  assert.equal(await policy.allow({ subjectId: "owner_primary", action: "admin:passkey:step-up" }), true);
  assert.equal(await policy.allow({ subjectId: "owner_primary", action: "admin:passkey:revoke" }), true);
  assert.equal(await policy.allow({ subjectId: "", action: "admin:access" }), false);
  await policy.record({
    type: "admin.passkey.authentication",
    subjectId: "owner_primary",
    credentialId: "credential_01",
    at: "2026-11-29T07:00:00.000Z",
    outcome: "success",
  });
  assert.equal(statements.length, 2);
  assert.match(statements[0].sql, /INSERT INTO fortress_security_audit_events/);
  assert.equal(statements[0].values[2], "anonymous");
  assert.equal(statements[0].values[6], "DENIED");
  assert.equal(statements[1].values[2], "owner_primary");
  assert.equal(statements[1].values[5], "credential_01");
  assert.equal(statements[1].values[6], "ALLOWED");
  console.log("IZAKHONO FORTRESS passkey policy/audit adapter tests: PASS");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
