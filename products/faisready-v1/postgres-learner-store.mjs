import { createHmac, randomUUID } from "node:crypto";

/**
 * Durable FAISReady entitlement adapter for an IZAKHONO-owned PostgreSQL pool.
 * The injected db must expose query(text, values) and return { rows }.
 * No Supabase URL, service-role key, or browser persistence is used here.
 */
export class PostgresFaisReadyLearnerStore {
  constructor({ db, emailRatePepper }) {
    if (!db || typeof db.query !== "function") throw new Error("A PostgreSQL query pool is required");
    if (typeof emailRatePepper !== "string" || emailRatePepper.length < 32) {
      throw new Error("FAISREADY_EMAIL_RATE_PEPPER must contain at least 32 characters");
    }
    this.db = db;
    this.emailRatePepper = emailRatePepper;
  }

  async createPendingEntitlement(input) {
    const id = `faisready_ent_${randomUUID()}`;
    const created = await this.db.query(
      "select * from faisready_create_pending_entitlement($1,$2,$3,$4,$5,$6,$7)",
      [id, input.paymentReference, input.customerEmail, input.courseId,
        input.courseName, input.activationCodeHash, input.activationCodeExpiresAt],
    );
    if (created.rows[0]) return { created: true, id: created.rows[0].id };

    const existing = await this.db.query(
      "select id from faisready_learner_entitlements where payment_reference = $1 limit 1",
      [input.paymentReference],
    );
    if (!existing.rows[0]) throw new Error("Duplicate entitlement could not be resolved");
    return { created: false, id: existing.rows[0].id };
  }

  async markNotificationSent(id, sentAt, providerMessageId = null) {
    const result = await this.db.query(
      "select id from faisready_set_notification_state($1,'sent',$2,$3::timestamptz)",
      [id, providerMessageId, sentAt],
    );
    if (!result.rows[0]) throw new Error("Notification-sent transition returned no entitlement");
  }

  async markNotificationFailed(id, failedAt) {
    const result = await this.db.query(
      "select id from faisready_set_notification_state($1,'failed',null,$2::timestamptz)",
      [id, failedAt],
    );
    if (!result.rows[0]) throw new Error("Notification-failed transition returned no entitlement");
  }

  async consumeActivationCode({ email, activationCodeHash, now }) {
    const emailRateKey = createHmac("sha256", this.emailRatePepper)
      .update(email.toLowerCase())
      .digest("hex");
    const result = await this.db.query(
      "select id from faisready_activate_entitlement($1,$2,$3,$4::timestamptz)",
      [email.toLowerCase(), activationCodeHash, emailRateKey, now],
    );
    return Boolean(result.rows[0]);
  }

  async revokeByPaymentReference(paymentReference, { reason, revokedAt }) {
    const result = await this.db.query(
      "select faisready_revoke_entitlement($1,$2,$3::timestamptz) as revoked_count",
      [paymentReference, reason, revokedAt],
    );
    return Number(result.rows[0]?.revoked_count || 0);
  }
}
