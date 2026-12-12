import test from "node:test";
import assert from "node:assert/strict";
import { FaisReadyNotificationReconciler } from "./faisready-notification-reconciler.mjs";

function fixture(status) {
  const state = { sent: [], failed: [], resolved: [], updated: [], pending: [] };
  const store = {
    async listOpenOwnerExceptions() {
      return [
        { entitlement_id: "ent-1", payment_reference: "FR-1", exception_type: "learner_access_email_delivery_unknown", detail: { messageId: "mail-1" } },
        { entitlement_id: "ent-2", payment_reference: "FR-2", exception_type: "learner_access_email_recovery_delivery_unknown", detail: { messageId: "mail-2" } },
        { entitlement_id: "ent-3", payment_reference: "FR-3", exception_type: "learner_access_email_delivery_unknown", detail: {} },
      ];
    },
    async markNotificationSent(...args) { state.sent.push(args); },
    async markNotificationFailed(...args) { state.failed.push(args); },
    async resolveOwnerException(...args) { state.resolved.push(args); },
    async enqueueOwnerException(input) { state.updated.push(input); },
  };
  const notifier = { async getDeliveryStatus(id) { return status[id] || "queued"; } };
  return { reconciler: new FaisReadyNotificationReconciler({
    store, notifier, clock: () => new Date("2026-12-11T07:00:00.000Z"),
  }), state };
}

test("reconciler marks late SMTP acceptance as sent and resolves the exception", async () => {
  const { reconciler, state } = fixture({ "mail-1": "accepted" });
  const result = await reconciler.runOnce();
  assert.equal(result.accepted, 1);
  assert.equal(state.sent[0][0], "ent-1");
  assert.equal(state.sent[0][2], "mail-1");
  assert.equal(state.resolved.length, 1);
});

test("reconciler marks a definitively failed late delivery failed without rotating the code", async () => {
  const { reconciler, state } = fixture({ "mail-2": "bounced" });
  const result = await reconciler.runOnce();
  assert.equal(result.failed, 1);
  assert.equal(state.failed[0][0], "ent-2");
  assert.equal(state.updated[0].detail.deliveryStatus, "bounced");
  assert.equal(state.resolved.length, 0);
});

test("reconciler leaves queued or unreferenced exceptions pending", async () => {
  const { reconciler } = fixture({});
  const result = await reconciler.runOnce();
  assert.equal(result.pending, 2);
  assert.equal(result.skipped, 1);
});

test("reconciler does not reapply an already confirmed failure during owner retry", async () => {
  let failedWrites = 0;
  const reconciler = new FaisReadyNotificationReconciler({
    store: {
      async listOpenOwnerExceptions() {
        return [{
          entitlement_id: "ent-retry",
          payment_reference: "FR-RETRY",
          exception_type: "learner_access_email_delivery_unknown",
          detail: { messageId: "old-mail", deliveryStatus: "bounced" },
        }];
      },
      async markNotificationFailed() { failedWrites += 1; },
      async markNotificationSent() {},
      async resolveOwnerException() {},
      async enqueueOwnerException() {},
    },
    notifier: { async getDeliveryStatus() { return "bounced"; } },
  });
  const result = await reconciler.runOnce();
  assert.equal(result.skipped, 1);
  assert.equal(failedWrites, 0);
});
