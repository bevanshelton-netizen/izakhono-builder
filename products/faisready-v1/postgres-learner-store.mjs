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

  async consumeActivationCode({ email, activationCodeHash, learnerUserId, now }) {
    if (typeof learnerUserId !== "string" || !learnerUserId.trim()) {
      throw new Error("Authenticated learner user ID is required");
    }
    const emailRateKey = createHmac("sha256", this.emailRatePepper)
      .update(email.toLowerCase())
      .digest("hex");
    const result = await this.db.query(
      "select id from faisready_activate_entitlement($1,$2,$3,$4,$5::timestamptz)",
      [email.toLowerCase(), activationCodeHash, emailRateKey, learnerUserId, now],
    );
    return Boolean(result.rows[0]);
  }

  async hasActiveEntitlement(learnerUserId, courseId) {
    if (typeof learnerUserId !== "string" || !learnerUserId.trim()) return false;
    if (typeof courseId !== "string" || !courseId.trim()) return false;
    const result = await this.db.query(
      "select faisready_has_active_entitlement($1,$2) as allowed",
      [learnerUserId, courseId],
    );
    return result.rows[0]?.allowed === true;
  }

  async listActiveCourses(learnerUserId) {
    if (typeof learnerUserId !== "string" || !learnerUserId.trim()) return [];
    const result = await this.db.query(
      "select * from faisready_list_active_courses($1)",
      [learnerUserId],
    );
    return result.rows;
  }

  async rotateFailedActivationCode({ entitlementId, activationCodeHash, activationCodeExpiresAt, rotatedAt }) {
    const result = await this.db.query(
      "select * from faisready_rotate_failed_activation_code($1,$2,$3::timestamptz,$4::timestamptz)",
      [entitlementId, activationCodeHash, activationCodeExpiresAt, rotatedAt],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      customerEmail: row.customer_email,
      courseName: row.course_name,
      paymentReference: row.payment_reference,
      recoveryVersion: row.recovery_version,
    };
  }

  async enqueueOwnerException({ entitlementId, paymentReference, exceptionType, detail, createdAt }) {
    await this.db.query(
      "select faisready_enqueue_owner_exception($1,$2,$3,$4::jsonb,$5::timestamptz)",
      [entitlementId, paymentReference, exceptionType, JSON.stringify(detail || {}), createdAt],
    );
  }

  async listOpenOwnerExceptions(limit = 50) {
    const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 200)) : 50;
    const result = await this.db.query(
      "select * from faisready_list_open_owner_exceptions($1)",
      [safeLimit],
    );
    return result.rows;
  }

  async resolveOwnerException(entitlementId, resolvedAt) {
    await this.db.query(
      "select faisready_resolve_owner_exception($1,$2::timestamptz)",
      [entitlementId, resolvedAt],
    );
  }

  async revokeByPaymentReference(paymentReference, { reason, revokedAt }) {
    const result = await this.db.query(
      "select faisready_revoke_entitlement($1,$2,$3::timestamptz) as revoked_count",
      [paymentReference, reason, revokedAt],
    );
    return Number(result.rows[0]?.revoked_count || 0);
  }
}
