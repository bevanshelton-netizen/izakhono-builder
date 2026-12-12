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
    { rows: [{ allowed: true }] },
    { rows: [{ course_id: "RE5", course_name: "RE5 Complete Preparation", activated_at: "2026-12-10T10:03:00.000Z" }] },
    { rows: [{ revoked_count: 1 }] },
  ]);
  const store = new PostgresFaisReadyLearnerStore({ db, emailRatePepper: "r".repeat(40) });
  await store.markNotificationSent("ent_1", "2026-12-10T10:01:00.000Z");
  await store.markNotificationFailed("ent_1", "2026-12-10T10:02:00.000Z").catch(() => {});
  const activated = await store.consumeActivationCode({
    email: "learner@example.org",
    activationCodeHash: "b".repeat(64),
    learnerUserId: "core-user-123",
    now: "2026-12-10T10:03:00.000Z",
  });
  assert.equal(activated, false);
  assert.equal(await store.hasActiveEntitlement("core-user-123", "RE5"), true);
  assert.equal((await store.listActiveCourses("core-user-123")).length, 1);
  const revoked = await store.revokeByPaymentReference("FR-1", {
    reason: "payment_refunded",
    revokedAt: "2026-12-10T10:04:00.000Z",
  });
  assert.equal(revoked, 1);
  assert.match(db.calls[0].sql, /faisready_set_notification_state/);
  assert.match(db.calls[2].sql, /faisready_activate_entitlement/);
  assert.match(db.calls[3].sql, /faisready_has_active_entitlement/);
  assert.match(db.calls[4].sql, /faisready_list_active_courses/);
  assert.match(db.calls[5].sql, /faisready_revoke_entitlement/);
});

test("requires a strong email-rate pepper", () => {
  assert.throws(() => new PostgresFaisReadyLearnerStore({ db: makeDb(), emailRatePepper: "short" }), /32 characters/);
});

test("supports atomic failed-email recovery and owner exception queue operations", async () => {
  const db = makeDb([
    { rows: [{ customer_email: "learner@example.org", course_name: "RE5 Complete Preparation", payment_reference: "FR-1", recovery_version: 2 }] },
    { rows: [{ id: 9 }] },
    { rows: [{ resolved_count: 1 }] },
  ]);
  const store = new PostgresFaisReadyLearnerStore({ db, emailRatePepper: "r".repeat(40) });
  const rotated = await store.rotateFailedActivationCode({
    entitlementId: "ent_1",
    activationCodeHash: "c".repeat(64),
    activationCodeExpiresAt: "2026-12-10T10:15:00.000Z",
    rotatedAt: "2026-12-10T10:00:00.000Z",
  });
  assert.equal(rotated.recoveryVersion, 2);
  assert.equal(rotated.customerEmail, "learner@example.org");
  await store.enqueueOwnerException({
    entitlementId: "ent_1", paymentReference: "FR-1",
    exceptionType: "learner_access_email_failed", detail: { errorClass: "MailError" },
    createdAt: "2026-12-10T10:01:00.000Z",
  });
  await store.resolveOwnerException("ent_1", "2026-12-10T10:02:00.000Z");
  assert.match(db.calls[0].sql, /faisready_rotate_failed_activation_code/);
  assert.match(db.calls[1].sql, /faisready_enqueue_owner_exception/);
  assert.match(db.calls[2].sql, /faisready_resolve_owner_exception/);
});

test("lists owner exceptions through the bounded owner queue function", async () => {
  const db = makeDb([{ rows: [{ id: 1, entitlement_id: "ent_1", exception_type: "learner_access_email_failed" }] }]);
  const store = new PostgresFaisReadyLearnerStore({ db, emailRatePepper: "r".repeat(40) });
  const rows = await store.listOpenOwnerExceptions(999);
  assert.equal(rows.length, 1);
  assert.match(db.calls[0].sql, /faisready_list_open_owner_exceptions/);
  assert.equal(db.calls[0].values[0], 200);
});
