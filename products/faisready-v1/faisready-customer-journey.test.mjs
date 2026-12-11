import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { FaisReadyFulfillment } from "./fulfillment-engine.mjs";
import { releaseFaisReadyEntitlement } from "./faisready-payment-release.mjs";
import { FaisReadyLearnerPortal } from "./faisready-learner-portal.mjs";

test("RE5 customer journey: verified payment, SMTP acceptance, account activation, protected course and refund revocation", async () => {
  const pepper = "faisready-activation-pepper-for-integration-test";
  const code = "123456789012";
  const state = {
    entitlement: null,
    notificationSent: false,
    learnerUserId: null,
    active: false,
    mail: null,
    revoked: false,
  };
  const store = {
    async createPendingEntitlement(input) {
      if (state.entitlement) return { created: false, id: "entitlement-1" };
      state.entitlement = input;
      return { created: true, id: "entitlement-1" };
    },
    async markNotificationSent(id, at, messageId) {
      assert.equal(id, "entitlement-1");
      assert.equal(messageId, "smtp-accepted-message-1");
      state.notificationSent = true;
    },
    async enqueueOwnerException() {},
    async consumeActivationCode(input) {
      const expected = createHmac("sha256", pepper).update(code).digest("hex");
      if (!state.notificationSent || input.email !== order.email ||
          input.activationCodeHash !== expected || input.learnerUserId !== "core-learner-1") return false;
      state.learnerUserId = input.learnerUserId;
      state.active = true;
      return true;
    },
    async hasActiveEntitlement(userId, courseId) {
      return state.active && userId === state.learnerUserId && courseId === "RE5";
    },
    async listActiveCourses(userId) {
      return state.active && userId === state.learnerUserId
        ? [{ course_id: "RE5", course_name: "RE5 Complete Preparation" }] : [];
    },
    async revokeByPaymentReference(reference) {
      assert.equal(reference, order.paymentReference);
      state.active = false;
      state.revoked = true;
      return 1;
    },
  };
  const notifier = {
    async sendCourseAccess(message) {
      state.mail = message;
      return { accepted: true, messageId: "smtp-accepted-message-1" };
    },
  };
  const fulfillment = new FaisReadyFulfillment({
    store, notifier, pepper,
    clock: () => new Date("2026-12-11T06:00:00.000Z"),
    codeGenerator: () => code,
  });
  const order = {
    productId: "RE5_COMPLETE",
    email: "learner@example.org",
    paymentReference: "FR-INTEGRATION-001",
    providerPaymentId: "IK-PAYLINK-RE5",
    amountMinor: 29900,
    currency: "ZAR",
  };
  const providerEvent = {
    provider: "ikhokha",
    signatureVerified: true,
    authoritativeStatus: "PAID",
    paylinkId: order.providerPaymentId,
    externalTransactionId: order.paymentReference,
    amountMinor: 29900,
  };
  const settlementMatch = {
    status: "matched",
    settlement: {
      provider: "ikhokha",
      app_slug: "faisready",
      merchant_reference: order.paymentReference,
      provider_reference: order.paymentReference,
      amount_minor: 29900,
      currency: "ZAR",
      settled_at: "2026-12-11T05:59:00.000Z",
      fingerprint: "b".repeat(64),
    },
    intent: {
      app_slug: "faisready",
      reference: order.paymentReference,
      amount_minor: 29900,
      currency: "ZAR",
    },
  };

  const paymentResult = await releaseFaisReadyEntitlement({
    fulfillment, providerEvent, order, settlementMatch,
  });
  assert.equal(paymentResult.status, "ACCESS_EMAIL_SENT");
  assert.equal(state.notificationSent, true);
  assert.equal(state.mail.to, order.email);
  assert.equal(state.mail.activationCode, code);

  const portal = new FaisReadyLearnerPortal({
    auth: {
      async resolveSession(token) {
        return token === "valid-session"
          ? { id: "core-learner-1", email: order.email, user_metadata: { role: "learner", platform: "faisready" } }
          : null;
      },
    },
    fulfillment,
    store,
    courseStore: {
      async getCourseAsset(courseId) {
        assert.equal(courseId, "RE5");
        return { body: Buffer.from("protected RE5 course content"), contentType: "application/pdf", filename: "RE5.pdf" };
      },
    },
  });

  const activated = await portal.activate({ accessToken: "valid-session", activationCode: code });
  assert.equal(activated.activated, true);
  assert.equal(state.learnerUserId, "core-learner-1");
  const asset = await portal.getCourseAsset({ accessToken: "valid-session", courseId: "RE5" });
  assert.equal(asset.body.toString(), "protected RE5 course content");

  await fulfillment.revokeForRefund(order.paymentReference);
  assert.equal(state.revoked, true);
  await assert.rejects(
    () => portal.getCourseAsset({ accessToken: "valid-session", courseId: "RE5" }),
    error => error.status === 403,
  );
});
