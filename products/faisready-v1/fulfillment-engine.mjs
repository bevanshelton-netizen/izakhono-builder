import { createHmac, randomInt } from "node:crypto";

const COURSE_CATALOG = Object.freeze({
  RE5_COMPLETE: Object.freeze({
    courseId: "RE5",
    name: "RE5 Complete Preparation",
    amountMinor: 29900,
    currency: "ZAR",
  }),
});

function digest(code, pepper) {
  return createHmac("sha256", pepper).update(code).digest("hex");
}

function validEmail(value) {
  return typeof value === "string" &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/**
 * Fail-closed FAISReady learner fulfilment boundary.
 *
 * The store MUST implement atomic uniqueness on paymentReference and atomic
 * one-time-code consumption/attempt counting. The notifier MUST deliver only
 * to the customer address supplied on the verified order. Neither adapter is
 * implemented by this module; production wiring is intentionally separate.
 */
export class FaisReadyFulfillment {
  constructor({ store, notifier, pepper, clock = () => new Date(), codeGenerator }) {
    if (!store || !notifier) throw new Error("Durable store and mail notifier adapters are required");
    if (typeof pepper !== "string" || pepper.length < 32) {
      throw new Error("FAISREADY_ACTIVATION_PEPPER must contain at least 32 characters");
    }
    this.store = store;
    this.notifier = notifier;
    this.pepper = pepper;
    this.clock = clock;
    this.codeGenerator = codeGenerator ?? (() => String(randomInt(100_000_000_000, 1_000_000_000_000)));
  }

  async issueAfterVerifiedPayment({ payment, order }) {
    const product = COURSE_CATALOG[order?.productId];
    if (!product) throw new Error("Unknown or inactive FAISReady course product");
    if (payment?.status !== "paid") throw new Error("Payment is not confirmed as paid");
    if (payment?.provider !== "ikhokha") throw new Error("Payment provider is not the approved iKhokha provider");
    if (!order?.providerPaymentId || payment?.providerPaymentId !== order.providerPaymentId) {
      throw new Error("iKhokha payment-link reference does not match the order");
    }
    if (payment?.signatureVerified !== true) throw new Error("Payment notification signature is not verified");
    if (payment?.referenceMatched !== true) throw new Error("Payment reference does not match the order");
    if (payment?.amountMatched !== true) throw new Error("Payment amount does not match the order");
    if (payment?.currencyMatched !== true) throw new Error("Payment currency does not match the order");
    if (payment?.settlementReconciled !== true) throw new Error("Payment has not passed settlement reconciliation");
    if (!payment.externalTransactionId || payment.externalTransactionId !== order?.paymentReference) {
      throw new Error("Payment transaction reference mismatch");
    }
    if (order.amountMinor !== product.amountMinor || order.currency !== product.currency) {
      throw new Error("Order amount or currency does not match the approved course price");
    }
    if (!validEmail(order.email)) throw new Error("A valid customer email address is required");

    const code = this.codeGenerator();
    if (!/^\d{12}$/.test(code)) throw new Error("Activation code generator returned an invalid code");
    const now = this.clock();
    const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
    const entitlement = await this.store.createPendingEntitlement({
      paymentReference: payment.externalTransactionId,
      customerEmail: order.email.toLowerCase(),
      courseId: product.courseId,
      courseName: product.name,
      activationCodeHash: digest(code, this.pepper),
      activationCodeExpiresAt: expiresAt,
    });

    if (!entitlement.created) {
      return { status: "DUPLICATE_IGNORED", entitlementId: entitlement.id };
    }

    try {
      const delivery = await this.notifier.sendCourseAccess({
        to: order.email.toLowerCase(),
        courseName: product.name,
        activationCode: code,
        expiresAt,
        paymentReference: payment.externalTransactionId,
        idempotencyKey: `faisready:${entitlement.id}:access-v1`,
      });
      if (delivery?.accepted !== true || typeof delivery.messageId !== "string" || !delivery.messageId) {
        throw new Error("Mail transport did not confirm SMTP acceptance");
      }
      await this.store.markNotificationSent(entitlement.id, this.clock().toISOString(), delivery.messageId);
    } catch (error) {
      const definitiveFailure = error?.definitive === true;
      await this.store.enqueueOwnerException?.({
        entitlementId: entitlement.id,
        paymentReference: payment.externalTransactionId,
        exceptionType: definitiveFailure
          ? "learner_access_email_failed"
          : "learner_access_email_delivery_unknown",
        detail: { errorClass: error?.name || "NotificationError" },
        createdAt: this.clock().toISOString(),
      });
      if (definitiveFailure) {
        await this.store.markNotificationFailed(entitlement.id, this.clock().toISOString());
        return { status: "DELIVERY_FAILED_OWNER_QUEUE", entitlementId: entitlement.id };
      }
      return { status: "DELIVERY_STATE_UNKNOWN_OWNER_QUEUE", entitlementId: entitlement.id };
    }

    try {
      // SMTP acceptance is confirmed before this transition; API queue acceptance alone is insufficient.
    } catch (error) {
      await this.store.enqueueOwnerException?.({
        entitlementId: entitlement.id,
        paymentReference: payment.externalTransactionId,
        exceptionType: "learner_access_email_state_unknown",
        detail: { errorClass: error?.name || "PersistenceError" },
        createdAt: this.clock().toISOString(),
      });
      return { status: "DELIVERY_STATE_UNKNOWN_OWNER_QUEUE", entitlementId: entitlement.id };
    }
    return { status: "ACCESS_EMAIL_SENT", entitlementId: entitlement.id };
  }
  /**
   * Controlled recovery for an email that definitively failed. The store must
   * atomically replace the old digest and return the entitlement's verified
   * destination/course. The notifier must support idempotency keys; no code is
   * placed in a URL, log, or owner exception record.
   */
  async retryFailedNotification(entitlementId) {
    if (typeof entitlementId !== "string" || !entitlementId.trim()) {
      throw new Error("Entitlement ID is required");
    }
    const code = this.codeGenerator();
    if (!/^\d{12}$/.test(code)) throw new Error("Activation code generator returned an invalid code");
    const expiresAt = new Date(this.clock().getTime() + 15 * 60 * 1000).toISOString();
    const retry = await this.store.rotateFailedActivationCode({
      entitlementId,
      activationCodeHash: digest(code, this.pepper),
      activationCodeExpiresAt: expiresAt,
      rotatedAt: this.clock().toISOString(),
    });
    if (!retry) return { status: "NOT_RETRYABLE" };

    try {
      const delivery = await this.notifier.sendCourseAccess({
        to: retry.customerEmail,
        courseName: retry.courseName,
        activationCode: code,
        expiresAt,
        paymentReference: retry.paymentReference,
        idempotencyKey: `faisready:${entitlementId}:recovery:${retry.recoveryVersion}`,
      });
      if (delivery?.accepted !== true || typeof delivery.messageId !== "string" || !delivery.messageId) {
        throw new Error("Mail transport did not confirm SMTP acceptance");
      }
      await this.store.markNotificationSent(entitlementId, this.clock().toISOString(), delivery.messageId);
    } catch (error) {
      const definitiveFailure = error?.definitive === true;
      await this.store.enqueueOwnerException?.({
        entitlementId,
        paymentReference: retry.paymentReference,
        exceptionType: definitiveFailure
          ? "learner_access_email_recovery_failed"
          : "learner_access_email_recovery_delivery_unknown",
        detail: { errorClass: error?.name || "NotificationError" },
        createdAt: this.clock().toISOString(),
      });
      if (definitiveFailure) {
        await this.store.markNotificationFailed(entitlementId, this.clock().toISOString());
        return { status: "RECOVERY_FAILED_OWNER_QUEUE", entitlementId };
      }
      return { status: "RECOVERY_STATE_UNKNOWN_OWNER_QUEUE", entitlementId };
    }

    try {
      // SMTP acceptance is confirmed before the owner exception is resolved.
    } catch (error) {
      await this.store.enqueueOwnerException?.({
        entitlementId,
        paymentReference: retry.paymentReference,
        exceptionType: "learner_access_email_recovery_state_unknown",
        detail: { errorClass: error?.name || "PersistenceError" },
        createdAt: this.clock().toISOString(),
      });
      return { status: "RECOVERY_STATE_UNKNOWN_OWNER_QUEUE", entitlementId };
    }

    try {
      await this.store.resolveOwnerException?.(entitlementId, this.clock().toISOString());
    } catch {
      return { status: "RECOVERY_EMAIL_SENT_OWNER_REVIEW", entitlementId };
    }
    return { status: "RECOVERY_EMAIL_SENT", entitlementId };
  }

  async activate({ email, activationCode }) {
    if (!validEmail(email) || typeof activationCode !== "string" || !/^\d{12}$/.test(activationCode)) {
      return { activated: false, reason: "INVALID_CODE" };
    }
    const activated = await this.store.consumeActivationCode({
      email: email.toLowerCase(),
      activationCodeHash: digest(activationCode, this.pepper),
      now: this.clock().toISOString(),
      maxAttempts: 5,
    });
    return activated ? { activated: true } : { activated: false, reason: "INVALID_OR_EXPIRED_CODE" };
  }

  async revokeForRefund(paymentReference, reason = "payment_refunded") {
    if (typeof paymentReference !== "string" || !paymentReference.trim()) {
      throw new Error("Payment reference is required for entitlement revocation");
    }
    return this.store.revokeByPaymentReference(paymentReference, {
      reason,
      revokedAt: this.clock().toISOString(),
    });
  }
}

export { COURSE_CATALOG };
