import { strict as assert } from "node:assert";
import { persistWorkflowDecision, type WorkflowEvent, type WorkflowState, type WorkflowTransaction, type WorkflowTransactionRunner } from "./transactional-workflow";

class MemoryRunner implements WorkflowTransactionRunner {
  state: WorkflowState = { id: "case-1", organisationId: "tenant-a", status: "under_review" };
  events: WorkflowEvent[] = [];
  failAppend = false;
  async run<T>(work: (tx: WorkflowTransaction) => Promise<T>): Promise<T> {
    const beforeState = { ...this.state };
    const beforeEvents = [...this.events];
    const tx: WorkflowTransaction = {
      findEvent: async (org, id) => this.events.find((e) => e.organisationId === org && e.eventId === id) ?? null,
      lockState: async (org, id) => this.state.organisationId === org && this.state.id === id ? { ...this.state } : null,
      compareAndSetState: async ({ organisationId, subjectId, expectedStatus, nextStatus }) => {
        if (this.state.organisationId !== organisationId || this.state.id !== subjectId || this.state.status !== expectedStatus) return false;
        this.state = { ...this.state, status: nextStatus };
        return true;
      },
      appendEvent: async (event) => {
        if (this.failAppend) throw new Error("simulated audit storage failure");
        this.events.push(event);
      },
    };
    try { return await work(tx); }
    catch (error) { this.state = beforeState; this.events = beforeEvents; throw error; }
  }
}
const event: WorkflowEvent = {
  eventId: "event-1", organisationId: "tenant-a", subjectId: "case-1", actorUserId: "reviewer-2",
  action: "case.review_approved_for_eligibility_check", fromStatus: "under_review",
  toStatus: "approved_for_eligibility_check", occurredAt: "2026-12-17T04:00:00Z",
};
async function main() {
  const runner = new MemoryRunner();
  const first = await persistWorkflowDecision(runner, { expectedStatus: "under_review", nextStatus: "approved_for_eligibility_check", event });
  assert.equal(first.ok, true);
  assert.equal(first.ok && first.replayed, false);
  assert.equal(runner.state.status, "approved_for_eligibility_check");
  assert.equal(runner.events.length, 1);

  const replayEvent = { ...event, occurredAt: "2026-12-17T04:00:00Z" };
  const replay = await persistWorkflowDecision(runner, { expectedStatus: "under_review", nextStatus: "approved_for_eligibility_check", event: replayEvent });
  assert.equal(replay.ok, true);
  assert.equal(replay.ok && replay.replayed, true);
  assert.equal(runner.events.length, 1);

  const changedEvent = { ...event, action: "case.review_rejected" };
  const conflict = await persistWorkflowDecision(runner, { expectedStatus: "under_review", nextStatus: "approved_for_eligibility_check", event: changedEvent });
  assert.deepEqual(conflict, { ok: false, reason: "IDEMPOTENCY_CONFLICT" });

  const stale = new MemoryRunner();
  stale.state.status = "on_hold";
  const staleResult = await persistWorkflowDecision(stale, { expectedStatus: "under_review", nextStatus: "approved_for_eligibility_check", event });
  assert.deepEqual(staleResult, { ok: false, reason: "STATE_CONFLICT" });
  assert.equal(stale.events.length, 0);

  const wrongTenant = new MemoryRunner();
  const wrongTenantResult = await persistWorkflowDecision(wrongTenant, {
    expectedStatus: "under_review", nextStatus: "approved_for_eligibility_check",
    event: { ...event, organisationId: "tenant-b" },
  });
  assert.deepEqual(wrongTenantResult, { ok: false, reason: "STATE_NOT_FOUND" });
  assert.equal(wrongTenant.events.length, 0);

  const rollback = new MemoryRunner();
  rollback.failAppend = true;
  const rollbackResult = await persistWorkflowDecision(rollback, { expectedStatus: "under_review", nextStatus: "approved_for_eligibility_check", event });
  assert.deepEqual(rollbackResult, { ok: false, reason: "PERSISTENCE_FAILED" });
  assert.equal(rollback.state.status, "under_review");
  assert.equal(rollback.events.length, 0);

  const invalid = await persistWorkflowDecision(new MemoryRunner(), {
    expectedStatus: "under_review", nextStatus: "under_review", event,
  });
  assert.deepEqual(invalid, { ok: false, reason: "INVALID_EVENT" });
  console.log("transactional-workflow: 15 assertions passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
