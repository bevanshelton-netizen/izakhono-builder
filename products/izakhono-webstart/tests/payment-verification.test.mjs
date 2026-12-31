import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalizeWebhookPayload,
  verifyProviderPaymentStatus,
  addUtcMonthClamped,
} from "../../../supabase/functions/webstart-ikhokha-webhook/payment-verification.mjs";

test("webhook canonicalisation excludes the optional text field", () => {
  assert.equal(canonicalizeWebhookPayload({ paylinkID: "abc", text: "ignored", status: "SUCCESS" }), '{"paylinkID":"abc","status":"SUCCESS"}');
});

test("provider status must match link, exact amount and PAID state", () => {
  const expected = { paylinkId: "abc123", amountMinor: 109900 };
  assert.deepEqual(verifyProviderPaymentStatus({ paylinkID: "abc123", amount: 109900, status: "PAID" }, expected), { ok: true, amountMinor: 109900, status: "PAID" });
  assert.equal(verifyProviderPaymentStatus({ paylinkID: "other", amount: 109900, status: "PAID" }, expected).reason, "provider_paylink_mismatch");
  assert.equal(verifyProviderPaymentStatus({ paylinkID: "abc123", amount: 109899, status: "PAID" }, expected).reason, "provider_amount_mismatch");
  assert.equal(verifyProviderPaymentStatus({ paylinkID: "abc123", amount: 109900, status: "PENDING" }, expected).reason, "provider_payment_not_paid");
});

test("subscription period arithmetic clamps month-end dates", () => {
  assert.equal(addUtcMonthClamped("2027-01-31T12:00:00.000Z").toISOString(), "2027-02-28T12:00:00.000Z");
  assert.equal(addUtcMonthClamped("2028-01-31T12:00:00.000Z").toISOString(), "2028-02-29T12:00:00.000Z");
});
