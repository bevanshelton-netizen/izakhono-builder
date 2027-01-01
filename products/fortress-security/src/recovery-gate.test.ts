import assert from "node:assert/strict";
import { createFortressRecoveryGate } from "./recovery-gate.js";
import type { AuditEvent } from "./audit-log.js";

const events: AuditEvent[] = [];
const requestRecords = new Map<string, { tenantId: string; resource: string; requesterId: string }>();
const approved = new Map<string, { tenantId: string; resource: string; requesterId: string; approverId: string }>();
const gate = createFortressRecoveryGate({
  async append(event) {
    events.push(event);
    if (event.action === "recovery:request" && event.outcome === "ALLOWED" &&
        event.requestId && event.requesterId) {
      requestRecords.set(event.requestId, {
        tenantId: event.tenantId, resource: event.resource, requesterId: event.requesterId,
      });
    }
    if (event.action === "recovery:approve" && event.outcome === "ALLOWED" &&
        event.requestId && event.requesterId && event.approverId) {
      approved.set(event.requestId, {
        tenantId: event.tenantId, resource: event.resource,
        requesterId: event.requesterId, approverId: event.approverId,
      });
    }
  },
  async hasRequestedRecovery(input) {
    const stored = requestRecords.get(input.requestId);
    return !!stored && stored.tenantId === input.tenantId &&
      stored.resource === input.resource && stored.requesterId === input.requesterId;
  },
  async consumeApprovedRequest(input) {
    const stored = approved.get(input.requestId);
    const matches = !!stored && stored.tenantId === input.tenantId &&
      stored.resource === input.resource && stored.requesterId === input.requesterId &&
      stored.approverId === input.approverId;
    if (matches) approved.delete(input.requestId);
    return matches;
  },
});
const owner = { id: "owner-1", tenantId: "tenant-a", role: "OWNER" as const, active: true };
const analyst = { id: "analyst-1", tenantId: "tenant-a", role: "ANALYST" as const, active: true };
const viewer = { id: "viewer-1", tenantId: "tenant-a", role: "VIEWER" as const, active: true };
const requestId = "request-123";
const resource = requestId + "|recovery-point:abc";

const requested = await gate.authorize({
  principal: analyst, tenantId: "tenant-a", action: "request",
  resource, requestId, requesterId: analyst.id, evidenceDigest: "a".repeat(64),
});
assert.equal(requested.authorized, true);
assert.equal(requested.auditEvent.outcome, "ALLOWED");

// A caller cannot invent an approver identity.
await assert.rejects(gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "approve",
  resource, requestId, requesterId: analyst.id, approverId: "other-owner",
}), /authenticated principal/);
assert.equal(events.at(-1)?.outcome, "DENIED");

// No execution is permitted before a matching approval is durably recorded.
await assert.rejects(gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "execute",
  resource: "request-unapproved|recovery-point:abc", requestId: "request-unapproved",
  requesterId: analyst.id, approverId: owner.id,
}), /unused persisted matching approval/);
assert.equal(events.at(-1)?.outcome, "DENIED");

await assert.rejects(gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "approve",
  resource: "nonexistent-resource", requestId: "nonexistent-request", requesterId: analyst.id,
}), /persisted matching recovery request/);

const approvedResult = await gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "approve",
  resource, requestId, requesterId: analyst.id,
});
assert.equal(approvedResult.auditEvent.outcome, "ALLOWED");

await assert.rejects(gate.authorize({
  principal: viewer, tenantId: "tenant-a", action: "execute",
  resource, requestId, requesterId: analyst.id, approverId: owner.id,
}), /lacks recovery:execute/);
assert.equal(events.at(-1)?.outcome, "DENIED");

const executed = await gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "execute",
  resource, requestId, requesterId: analyst.id, approverId: owner.id,
});
assert.equal(executed.auditEvent.outcome, "ALLOWED");

// A consumed approval cannot authorize a second execution.
await assert.rejects(gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "execute",
  resource, requestId, requesterId: analyst.id, approverId: owner.id,
}), /unused persisted matching approval/);



await assert.rejects(gate.authorize({
  principal: owner, tenantId: "tenant-b", action: "read",
  resource,
}), /cross-tenant/);
assert.equal(events.at(-1)?.outcome, "DENIED");

const failingGate = createFortressRecoveryGate({
  async append() { throw new Error("audit unavailable"); },
  async hasRequestedRecovery() { return true; },
  async consumeApprovedRequest() { return true; },
});
await assert.rejects(failingGate.authorize({
  principal: owner, tenantId: "tenant-a", action: "read",
  resource,
}), /audit unavailable/);

await assert.rejects(gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "erase" as never,
  resource,
}), /valid principal, tenantId, action and resource/);
await assert.rejects(gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "read",
  resource: "   ",
}), /valid principal, tenantId, action and resource/);
await assert.rejects(gate.authorize({
  principal: owner, tenantId: "tenant-a", action: "approve",
  resource, requestId: " request-padded ", requesterId: analyst.id,
}), /canonical request ID/);
assert.throws(() => createFortressRecoveryGate({ async append() {}, async hasRequestedRecovery() { return true; } } as never), /consumeApprovedRequest/);
console.log("FORTRESS recovery gate tests: PASS");
