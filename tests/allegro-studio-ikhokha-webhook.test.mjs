import test from "node:test";
import assert from "node:assert/strict";
import { canonicalizeWebhookPayload, verifyProviderPaymentStatus } from "../supabase/functions/allegro-studio-ikhokha-webhook/payment-verification.mjs";

test("Allegro Studio webhook canonicalisation excludes optional text", () => {
  assert.equal(canonicalizeWebhookPayload({ paylinkID: "studio123", text: "ignored", status: "SUCCESS" }), '{"paylinkID":"studio123","status":"SUCCESS"}');
});
test("Allegro Studio requires authoritative link, amount and paid state", () => {
  const expected = { paylinkId: "studio123", amountMinor: 250000 };
  assert.equal(verifyProviderPaymentStatus({ paylinkID: "studio123", amount: 250000, status: "PAID" }, expected).ok, true);
  assert.equal(verifyProviderPaymentStatus({ paylinkID: "wrong", amount: 250000, status: "PAID" }, expected).reason, "provider_paylink_mismatch");
  assert.equal(verifyProviderPaymentStatus({ paylinkID: "studio123", amount: 249999, status: "PAID" }, expected).reason, "provider_amount_mismatch");
  assert.equal(verifyProviderPaymentStatus({ paylinkID: "studio123", amount: 250000, status: "PENDING" }, expected).reason, "provider_payment_not_paid");
});
