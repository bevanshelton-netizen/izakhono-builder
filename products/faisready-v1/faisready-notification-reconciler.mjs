const RECONCILABLE_EXCEPTIONS = new Set([
  "learner_access_email_delivery_unknown",
  "learner_access_email_recovery_delivery_unknown",
  "learner_access_email_state_unknown",
  "learner_access_email_recovery_state_unknown",
]);

/**
 * Reconciles ambiguous queued mail outcomes without issuing new activation
 * codes. Only a durable SMTP acceptance receipt marks an email sent.
 */
export class FaisReadyNotificationReconciler {
  constructor({ store, notifier, clock = () => new Date() } = {}) {
    if (!store || typeof store.listOpenOwnerExceptions !== "function") {
      throw new Error("FAISReady owner exception store is required");
    }
    if (!notifier || typeof notifier.getDeliveryStatus !== "function") {
      throw new Error("FAISReady delivery status notifier is required");
    }
    this.store = store;
    this.notifier = notifier;
    this.clock = clock;
  }

  async runOnce(limit = 50) {
    const exceptions = await this.store.listOpenOwnerExceptions(limit);
    const result = { scanned: exceptions.length, accepted: 0, failed: 0, pending: 0, skipped: 0 };
    for (const item of exceptions) {
      if (!RECONCILABLE_EXCEPTIONS.has(item.exception_type)) {
        result.skipped += 1;
        continue;
      }
      // A confirmed failure is now owner-actionable; do not keep reapplying
      // the old message's failure while a fresh-code recovery is in progress.
      if (["failed", "bounced"].includes(item.detail?.deliveryStatus)) {
        result.skipped += 1;
        continue;
      }
      const messageId = item.detail?.messageId;
      if (typeof messageId !== "string" || !messageId.trim()) {
        result.skipped += 1;
        continue;
      }
      let status;
      try { status = await this.notifier.getDeliveryStatus(messageId); }
      catch {
        result.pending += 1;
        continue;
      }
      const now = this.clock().toISOString();
      if (status === "accepted") {
        try {
          await this.store.markNotificationSent(item.entitlement_id, now, messageId);
          await this.store.resolveOwnerException(item.entitlement_id, now);
          result.accepted += 1;
        } catch {
          result.pending += 1;
        }
      } else if (status === "failed" || status === "bounced") {
        try {
          await this.store.markNotificationFailed(item.entitlement_id, now);
          await this.store.enqueueOwnerException({
            entitlementId: item.entitlement_id,
            paymentReference: item.payment_reference,
            exceptionType: item.exception_type,
            detail: { ...(item.detail || {}), messageId, deliveryStatus: status, reconciledAt: now },
            createdAt: now,
          });
          result.failed += 1;
        } catch {
          result.pending += 1;
        }
      } else {
        result.pending += 1;
      }
    }
    return result;
  }
}
