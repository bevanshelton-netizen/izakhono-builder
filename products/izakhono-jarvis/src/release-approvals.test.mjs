import test from "node:test";
import assert from "node:assert/strict";
import { createJarvisReleaseApprovalService } from "./release-approvals.mjs";

const now = Date.now();
const binding = {
  tenant_id: "tenant-a", platform_id: "platform-a",
  release_id: "release-a", release_digest: "sha256:" + "a".repeat(64),
  execution_host_id: "host-a",
  host_evidence_ref: "host-evidence-a", host_evidence_digest: "a".repeat(64),
  edge_evidence_ref: "edge-evidence-a", edge_evidence_digest: "b".repeat(64)
};
const principal = {
  authenticated: true, active: true, role: "OWNER",
  tenantId: "tenant-a", platformId: "platform-a", principalId: "owner-1"
};
const request = () => new Request("https://builder.example/api/jarvis/release-approvals", { method: "POST" });

function fixture({ identity = principal, changes = [1, 1, 1], rows = [] } = {}) {
  const calls = [];
  const authCalls = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          const call = { sql, values };
          calls.push(call);
          return {
            sql, values,
            async all() { return { results: rows }; },
            async first() { return { tenant_id: "tenant-a", platform_id: "platform-a", status: "proposed", expires_at: new Date(now + 60_000).toISOString() }; },
            async run() { return { meta: { changes: 1 } }; }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ batch: statements.map(x => ({ sql: x.sql, values: x.values })) });
      return changes.map(value => ({ meta: { changes: value } }));
    }
  };
  const service = createJarvisReleaseApprovalService({
    db,
    ownerAuthority: { authenticate: async (_req, scope) => { authCalls.push(scope); return identity; } },
    now: () => now
  });
  return { service, calls, authCalls };
}

test("creates a release approval only for an authenticated owner in the exact tenant/platform scope", async () => {
  const f = fixture();
  const response = await f.service.create(request(), {
    ...binding, expires_at: new Date(now + 60_000).toISOString()
  });
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.status, "proposed");
  assert.equal(result.execution, "not-performed");
  assert.deepEqual(f.authCalls[0], { tenantId: "tenant-a", platformId: "platform-a", action: "jarvis.release_approval.create" });
  const batch = f.calls.find(call => call.batch)?.batch;
  assert.equal(batch.length, 2);
  assert.match(batch[0].sql, /INSERT INTO jarvis_release_approvals/);
  assert.match(batch[1].sql, /INSERT INTO jarvis_release_approval_events/);
});

test("rejects a non-owner and cross-tenant/platform approval proposal", async () => {
  const denied = fixture({ identity: { ...principal, role: "MEMBER" } });
  assert.equal((await denied.service.create(request(), { ...binding, expires_at: new Date(now + 60_000).toISOString() })).status, 401);
  const mismatch = fixture({ identity: { ...principal, tenantId: "tenant-b" } });
  assert.equal((await mismatch.service.create(request(), { ...binding, expires_at: new Date(now + 60_000).toISOString() })).status, 401);
});

test("rejects malformed evidence digests and overlong or expired approvals", async () => {
  const f = fixture();
  assert.equal((await f.service.create(request(), { ...binding, host_evidence_digest: "not-a-digest", expires_at: new Date(now + 60_000).toISOString() })).status, 400);
  assert.equal((await f.service.create(request(), { ...binding, expires_at: new Date(now - 1).toISOString() })).status, 400);
  assert.equal((await f.service.create(request(), { ...binding, expires_at: new Date(now + 25 * 60 * 60 * 1000).toISOString() })).status, 400);
});

test("records an approval decision and audit event in one D1 batch", async () => {
  const f = fixture();
  const response = await f.service.decide(request(), "rap_123", {
    decision: "approved", reason: "Reviewed exact immutable release and evidence digests."
  });
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.decision, "approved");
  assert.equal(result.approver_id, "owner-1");
  assert.deepEqual(f.authCalls[0], { tenantId: "tenant-a", platformId: "platform-a", action: "jarvis.release_approval.decide" });
  const batch = f.calls.find(call => call.batch)?.batch;
  assert.equal(batch.length, 3);
  assert.match(batch[0].sql, /INSERT INTO jarvis_release_approval_decisions/);
  assert.match(batch[1].sql, /UPDATE jarvis_release_approvals/);
  assert.match(batch[2].sql, /INSERT INTO jarvis_release_approval_events/);
});

test("rejects a repeated or stale decision when the atomic insert does not win", async () => {
  const f = fixture({ changes: [0, 0, 0] });
  const response = await f.service.decide(request(), "rap_123", {
    decision: "approved", reason: "Reviewed."
  });
  assert.equal(response.status, 409);
});

test("verifies exactly one unexpired approval bound to every release and evidence field", async () => {
  const row = {
    id: "rap_123", ...binding, approver_id: "owner-1",
    expires_at: new Date(now + 60_000).toISOString(),
    verified_decision_id: "rad_123", decision: "approved"
  };
  const f = fixture({ rows: [row] });
  const result = await f.service.verify(binding);
  assert.equal(result.approved, true);
  assert.equal(result.approval_id, "rap_123");
  assert.equal(result.decision_id, "rad_123");
  assert.equal(result.approver_id, "owner-1");
  assert.equal(f.calls[0].values.length, 10);
  assert.ok(f.calls[0].sql.includes("host_evidence_digest=?"));
  assert.ok(f.calls[0].sql.includes("edge_evidence_digest=?"));
  assert.ok(f.calls[0].sql.includes("d.id=a.decision_id"));
  assert.ok(f.calls[0].sql.includes("d.approver_id=a.approver_id"));
});

test("fails closed for missing or ambiguous approval records", async () => {
  const missing = fixture({ rows: [] });
  await assert.rejects(() => missing.service.verify(binding), /not found or expired/);
  const ambiguous = fixture({ rows: [{ id: "rap_1" }, { id: "rap_2" }] });
  await assert.rejects(() => ambiguous.service.verify(binding), /ambiguous/);
});
