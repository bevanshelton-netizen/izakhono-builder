import test from "node:test";
import assert from "node:assert/strict";
import { FaisReadyFulfillment } from "./fulfillment-engine.mjs";

function fixture({ notifyFails = false } = {}) {
  const state = { entitlements: new Map(), sent: [], failed: [], activated: [] };
  const store = {
    async createPendingEntitlement(input) {
      if (state.entitlements.has(input.paymentReference)) {
        const old = state.entitlements.get(input.paymentReference);
        return { created: false, id: old.id };
      }
      const record = { ...input, id: "ent_1", status: "pending_activation" };
      state.entitlements.set(input.paymentReference, record);
      return { created: true, id: record.id };
    },
    async markNotificationSent(id) { state.sent.push(id); },
    async markNotificationFailed(id) { state.failed.push(id); },
    async consumeActivationCode(input) { state.activated.push(input); return true; },
    async revokeByPaymentReference(reference, details) { state.revoked = { reference, details }; return true; },
  };
  const notifier = {
    async sendCourseAccess(message) {
      if (notifyFails) throw Object.assign(new Error("mail unavailable"), { definitive: true });
      state.mail = message;
      return { accepted: true, messageId: "mail_accepted_1" };
    },
  };
  const service = new FaisReadyFulfillment({
    store, notifier, pepper: "a".repeat(40),
    clock: () => new Date("2026-12-10T10:00:00.000Z"),
    codeGenerator: () => "123456789012",
  });
  const order = {
    productId: "RE5_COMPLETE", paymentReference: "FR-ORDER-1", providerPaymentId: "IK-PAYLINK-1",
    amountMinor: 29900, currency: "ZAR", email: "learner@example.org",
  };
  const payment = {
    status: "paid", provider: "ikhokha", providerPaymentId: "IK-PAYLINK-1", signatureVerified: true, referenceMatched: true,
    amountMatched: true, currencyMatched: true, settlementReconciled: true,
    externalTransactionId: "FR-ORDER-1",
  };
  return { service, state, order, payment };
}

test("rejects any payment without all independent verification gates", async () => {
  const { service, order, payment, state } = fixture();
  for (const key of ["signatureVerified", "referenceMatched", "amountMatched", "currencyMatched", "settlementReconciled"]) {
    await assert.rejects(() => service.issueAfterVerifiedPayment({
      order, payment: { ...payment, [key]: false },
    }));
  }
  assert.equal(state.entitlements.size, 0);
  assert.equal(state.mail, undefined);
});

test("creates a pending RE5 entitlement and emails a short-lived one-time code", async () => {
  const { service, order, payment, state } = fixture();
  const result = await service.issueAfterVerifiedPayment({ order, payment });
  assert.equal(result.status, "ACCESS_EMAIL_SENT");
  assert.equal(state.mail.to, "learner@example.org");
  assert.equal(state.mail.activationCode, "123456789012");
  assert.equal(state.mail.idempotencyKey, "faisready:ent_1:access-v1");
  assert.equal(state.mail.expiresAt, "2026-12-10T10:15:00.000Z");
  assert.equal(state.sent.length, 1);
  assert.equal(state.entitlements.get("FR-ORDER-1").activationCodeHash.includes("123456789012"), false);
  assert.equal(JSON.stringify(result).includes("123456789012"), false);
});

test("ignores duplicate payment notifications without sending another code", async () => {
  const { service, order, payment, state } = fixture();
  await service.issueAfterVerifiedPayment({ order, payment });
  const duplicate = await service.issueAfterVerifiedPayment({ order, payment });
  assert.equal(duplicate.status, "DUPLICATE_IGNORED");
  assert.equal(state.sent.length, 1);
});

test("does not report access delivered when email fails", async () => {
  const { service, order, payment, state } = fixture({ notifyFails: true });
  const result = await service.issueAfterVerifiedPayment({ order, payment });
  assert.equal(result.status, "DELIVERY_FAILED_OWNER_QUEUE");
  assert.equal(state.failed.length, 1);
  assert.equal(state.sent.length, 0);
});

test("activation delegates atomic one-time consumption and limits attempts", async () => {
  const { service, state } = fixture();
  const result = await service.activate({ email: "learner@example.org", activationCode: "123456789012", learnerUserId: "core-user-123" });
  assert.equal(result.activated, true);
  assert.equal(state.activated[0].maxAttempts, 5);
  assert.equal(state.activated[0].learnerUserId, "core-user-123");
  assert.equal(state.activated[0].now, "2026-12-10T10:00:00.000Z");
});

test("refund revokes entitlement by exact payment reference", async () => {
  const { service, state } = fixture();
  await service.revokeForRefund("FR-ORDER-1");
  assert.equal(state.revoked.reference, "FR-ORDER-1");
});

test("rejects a different payment provider or payment-link ID", async () => {
  const { service, order, payment, state } = fixture();
  await assert.rejects(() => service.issueAfterVerifiedPayment({
    order, payment: { ...payment, provider: "other-provider" },
  }));
  await assert.rejects(() => service.issueAfterVerifiedPayment({
    order, payment: { ...payment, providerPaymentId: "IK-OTHER" },
  }));
  assert.equal(state.entitlements.size, 0);
  assert.equal(state.mail, undefined);
});

test("failed email can be recovered with a fresh code and owner exception cleared", async () => {
  const { service, order, payment, state } = fixture({ notifyFails: true });
  const first = await service.issueAfterVerifiedPayment({ order, payment });
  assert.equal(first.status, "DELIVERY_FAILED_OWNER_QUEUE");
  state.recovery = {
    customerEmail: "learner@example.org",
    courseName: "RE5 Complete Preparation",
    paymentReference: "FR-ORDER-1",
    recoveryVersion: 2,
  };
  state.rotations = [];
  state.ownerExceptions = [];
  state.resolved = [];
  state.recoveryNotifierFails = false;
  service.store.rotateFailedActivationCode = async (input) => {
    state.rotations.push(input);
    return state.recovery;
  };
  service.store.enqueueOwnerException = async (input) => state.ownerExceptions.push(input);
  service.store.resolveOwnerException = async (id) => state.resolved.push(id);
  service.notifier.sendCourseAccess = async (message) => {
    state.recoveryMail = message;
    return { accepted: true, messageId: "mail_recovery_2" };
  };
  const result = await service.retryFailedNotification("ent_1");
  assert.equal(result.status, "RECOVERY_EMAIL_SENT");
  assert.equal(state.recoveryMail.activationCode, "123456789012");
  assert.equal(state.recoveryMail.idempotencyKey, "faisready:ent_1:recovery:2");
  assert.equal(state.rotations.length, 1);
  assert.deepEqual(state.resolved, ["ent_1"]);
});

test("recovery does not send when entitlement is no longer retryable", async () => {
  const { service, state } = fixture();
  state.recoverySent = false;
  service.store.rotateFailedActivationCode = async () => null;
  service.notifier.sendCourseAccess = async () => { state.recoverySent = true; };
  const result = await service.retryFailedNotification("ent_missing");
  assert.equal(result.status, "NOT_RETRYABLE");
  assert.equal(state.recoverySent, false);
});

test("ambiguous mail failure is not marked definitively failed or made retryable", async () => {
  const { service, order, payment, state } = fixture();
  service.notifier.sendCourseAccess = async () => { throw new Error("connection lost after request"); };
  state.failed = [];
  state.ownerExceptions = [];
  service.store.enqueueOwnerException = async (input) => state.ownerExceptions.push(input);
  const result = await service.issueAfterVerifiedPayment({ order, payment });
  assert.equal(result.status, "DELIVERY_STATE_UNKNOWN_OWNER_QUEUE");
  assert.equal(state.failed.length, 0);
  assert.equal(state.ownerExceptions[0].exceptionType, "learner_access_email_delivery_unknown");
});

test("a queued-only notifier receipt is ambiguous and never unlocks activation", async () => {
  const { service, order, payment, state } = fixture();
  service.notifier.sendCourseAccess = async () => ({ status: "queued", messageId: "mail-queued" });
  state.failed = [];
  state.ownerExceptions = [];
  service.store.enqueueOwnerException = async input => state.ownerExceptions.push(input);
  const result = await service.issueAfterVerifiedPayment({ order, payment });
  assert.equal(result.status, "DELIVERY_STATE_UNKNOWN_OWNER_QUEUE");
  assert.equal(state.sent.length, 0);
  assert.equal(state.failed.length, 0);
  assert.equal(state.ownerExceptions[0].exceptionType, "learner_access_email_delivery_unknown");
});

test("activation requires an authenticated learner account", async () => {
  const { service, state } = fixture();
  const result = await service.activate({ email: "learner@example.org", activationCode: "123456789012" });
  assert.deepEqual(result, { activated: false, reason: "LEARNER_AUTH_REQUIRED" });
  assert.equal(state.activated.length, 0);
});

test("SMTP-accepted message ID is retained when entitlement notification state persistence fails", async () => {
  const { service, order, payment, state } = fixture();
  const exceptions = [];
  service.store.markNotificationSent = async () => { throw new Error("database write unavailable"); };
  service.store.enqueueOwnerException = async input => exceptions.push(input);
  service.notifier.sendCourseAccess = async () => ({ accepted: true, messageId: "mail-state-unknown-1" });
  const result = await service.issueAfterVerifiedPayment({ order, payment });
  assert.equal(result.status, "DELIVERY_STATE_UNKNOWN_OWNER_QUEUE");
  assert.equal(exceptions[0].detail.messageId, "mail-state-unknown-1");
  assert.equal(state.failed.length, 0);
});
