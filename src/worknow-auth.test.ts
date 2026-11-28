import assert from "node:assert/strict";
import { resolveWorknowActor, resolveWorknowCandidate } from "./worknow-auth";

class AuthDB {
  membership: { role: string } | null = { role: "candidate" };
  prepare(sql: string) {
    let values: unknown[] = [];
    const self = this;
    return {
      bind(...args: unknown[]) { values = args; return this; },
      async first<T>() {
        if (sql.includes("FROM builder_customer_sessions")) {
          return { id: "customer-1", email: "candidate@example.test", display_name: "Candidate", organization: "", status: "active", session_id: "session-1" } as T;
        }
        if (sql.includes("FROM worknow_customer_tenant_memberships")) {
          assert.deepEqual(values, ["customer-1", "tenant-1"]);
          return self.membership as T;
        }
        return null;
      },
      async run() { return {}; },
    };
  }
}

async function main() {
  const db = new AuthDB();
  const candidate = await resolveWorknowCandidate(db as any, "a".repeat(64), new Date("2026-11-28T00:00:00Z"));
  assert.deepEqual(candidate, { subjectId: "customer-1", role: "candidate" });
  const actor = await resolveWorknowActor(db as any, "a".repeat(64), "tenant-1", new Date("2026-11-28T00:00:00Z"));
  assert.deepEqual(actor, { subjectId: "customer-1", tenantId: "tenant-1", role: "candidate" });
  assert.equal(await resolveWorknowActor(db as any, "", "tenant-1"), null);
  assert.equal(await resolveWorknowActor(db as any, "a".repeat(64), ""), null);
  db.membership = null;
  assert.equal(await resolveWorknowActor(db as any, "a".repeat(64), "tenant-1"), null);
  db.membership = { role: "superadmin" };
  assert.equal(await resolveWorknowActor(db as any, "a".repeat(64), "tenant-1"), null);
  console.log("WORKNOW customer identity and tenant membership tests passed");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
