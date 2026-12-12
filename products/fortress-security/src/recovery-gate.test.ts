import assert from "node:assert/strict";
import { createFortressRecoveryGate } from "./recovery-gate.js";
import type { AuditEvent } from "./audit-log.js";

const events: AuditEvent[] = [];
const gate = createFortressRecoveryGate({ async append(event) { events.push(event); } });
const owner = { id: "owner-1", tenantId: "tenant-a", role: "OWNER" as const, active: true };
const analyst = { id: "analyst-1", tenantId: "tenant-a", role: "ANALYST" as const, active: true };
const viewer = { id: "viewer-1", tenantId: "tenant-a", role: "VIEWER" as const, active: true };

const requested = await gate.authorize({
  principal: analyst, tenantId: "tenant-a", action: "request",
  resource: "recovery-point:abc", evidenceDigest: "a".repeat(64),
});
assert.equal(requested.authorized, true);
assert.equal(requested.auditEvent.outcome, "ALLOWED");

await assert.rejects(
  gate.authorize({
    principal: analyst, tenantId: "tenant-a", action: "approve",
    resource: "recovery-point:abc", requesterId: analyst.id,
  }),
  /distinct reviewer/,
);
assert.equal(events.at(-1)?.outcome, "DENIED");

const approved = await gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "approve",
  resource: "recovery-point:abc", requesterId: analyst.id,
});
assert.equal(approved.auditEvent.outcome, "ALLOWED");

const executed = await gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "execute",
  resource: "recovery-point:abc", requesterId: analyst.id, approverId: owner.id,
});
assert.equal(executed.auditEvent.outcome, "ALLOWED");

await assert.rejects(
  gate.authorize({
    principal: viewer, tenantId: "tenant-a", action: "execute",
    resource: "recovery-point:abc", requesterId: analyst.id, approverId: owner.id,
  }),
  /lacks recovery:execute/,
);
assert.equal(events.at(-1)?.outcome, "DENIED");

await assert.rejects(
  gate.authorize({
    principal: owner, tenantId: "tenant-b", action: "read",
    resource: "recovery-point:abc",
  }),
  /cross-tenant/,
);
assert.equal(events.at(-1)?.outcome, "DENIED");

const failingGate = createFortressRecoveryGate({ async append() { throw new Error("audit unavailable"); } });
await assert.rejects(
  failingGate.authorize({
    principal: owner, tenantId: "tenant-a", action: "read",
    resource: "recovery-point:abc",
  }),
  /audit unavailable/,
);

console.log("FORTRESS recovery gate tests: PASS");
