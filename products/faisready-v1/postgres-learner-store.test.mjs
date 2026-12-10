import test from "node:test";
import assert from "node:assert/strict";
import { PostgresFaisReadyLearnerStore } from "./postgres-learner-store.mjs";

function makeDb(responses = []) {
  const calls = [];
  return {
    calls,
    async query(sql, values) {
      calls.push({ sql, values });
      const next = responses.shift() || { rows: [] };
      return next;
    },
  };
}

test("creates a pending entitlement through the owned PostgreSQL function", async () => {
  const db = makeDb([{ rows: [{ id: "ent_1" }] }]);
  const store = new PostgresFaisReadyLearnerStore({ db, emailRatePepper: "r".repeat(40) });
  const result = await store.createPendingEntitlement({
    paymentReference: "FR-1",
    customerEmail: "learner@example.org",
    courseId: "RE5",
    courseName: "RE5 Complete Preparation",
    activationCodeHash: "a".repeat(64),
    activationCodeExpiresAt: "2026-12-10T10:15:00.000Z",
  });
  assert.deepEqual(result, { created: true, id: "ent_1" });
  assert.match(db.calls[0].sql, /faisready_create_pending_entitlement/);
  assert.equal(db.calls[0].values[1], "FR-1");
});

test("returns the existing entitlement on a duplicate payment reference", async () => {
  const db = makeDb([{ rows: [] }, { rows: [{ id: "ent_existing" }] }]);
  const store = new PostgresFaisReadyLearnerStore({ db, emailRatePepper: "r".repeat(40) });
  const result = await store.createPendingEntitlement({
    paymentReference: "FR-1",
    customerEmail: "learner@example.org",
    courseId: "RE5",
    courseName: "RE5 Complete Preparation",
    activationCodeHash: "a".repeat(64),
    activationCodeExpiresAt: "2026-12-10T10:15:00.000Z",
  });
  assert.deepEqual(result, { created: false, id: "ent_existing" });
});

test("uses atomic database functions for notification, activation and refund", async () => {
  const db = makeDb([
    { rows: [{ id: "ent_1" }] },
    { rows: [{ id: "ent_1" }] },
    { rows: [] },
    { rows: [{ revoked_count: 1 }] },
  ]);
  const store = new PostgresFaisReadyLearnerStore({ db, emailRatePepper: "r".repeat(40) });
  await store.markNotificationSent("ent_1", "2026-12-10T10:01:00.000Z");
  await store.markNotificationFailed("ent_1", "2026-12-10T10:02:00.000Z").catch(() => {});
  const activated = await store.consumeActivationCode({
    email: "learner@example.org",
    activationCodeHash: "b".repeat(64),
    now: "2026-12-10T10:03:00.000Z",
  });
  assert.equal(activated, false);
  const revoked = await store.revokeByPaymentReference("FR-1", {
    reason: "payment_refunded",
    revokedAt: "2026-12-10T10:04:00.000Z",
  });
  assert.equal(revoked, 1);
  assert.match(db.calls[0].sql, /faisready_set_notification_state/);
  assert.match(db.calls[2].sql, /faisready_activate_entitlement/);
  assert.match(db.calls[3].sql, /faisready_revoke_entitlement/);
});

test("requires a strong email-rate pepper", () => {
  assert.throws(() => new PostgresFaisReadyLearnerStore({ db: makeDb(), emailRatePepper: "short" }), /32 characters/);
});
