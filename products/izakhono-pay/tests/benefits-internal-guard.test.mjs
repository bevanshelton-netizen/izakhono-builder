import test from "node:test";
import assert from "node:assert/strict";
import {
  benefitIdempotencyKey,
  constantTimeEqual,
  isUuid,
  majorToMinorUnits,
  verifyBenefitTransaction,
} from "../supabase/functions/izakhono-pay-benefits/helpers.mjs";

const transaction = {
  id: "a1b2c3d4-e5f6-4789-8123-abcdefabcdef",
  external_reference: "IZP-ORDER-1",
  merchant_account_id: "11111111-2222-4333-8444-555555555555",
  amount: "99.95",
  currency: "ZAR",
  status: "succeeded",
  provider_requested: "ikhokha",
  provider_payment_id: "PL-1",
};

test("internal service token comparison is exact", () => {
  assert.equal(constantTimeEqual("secret", "secret"), true);
  assert.equal(constantTimeEqual("secret", "wrong"), false);
  assert.equal(constantTimeEqual("", "secret"), false);
});

test("benefit customer and transaction IDs must be UUIDs", () => {
  assert.equal(isUuid(transaction.id), true);
  assert.equal(isUuid("not-an-id"), false);
  assert.throws(() => benefitIdempotencyKey("not-an-id"), /invalid_transaction_id/);
});

test("benefits require a succeeded transaction and exact optional amount/currency", () => {
  assert.deepEqual(verifyBenefitTransaction(transaction, { amount: "99.95", currency: "ZAR" }), { ok: true });
  assert.equal(verifyBenefitTransaction({ ...transaction, status: "pending" }, {}).reason, "payment_not_verified_succeeded");
  assert.equal(verifyBenefitTransaction({ ...transaction, provider_payment_id: null }, {}).reason, "provider_payment_not_authoritatively_verified");
  assert.equal(verifyBenefitTransaction(transaction, { amount: "99.94", currency: "ZAR" }).reason, "amount_mismatch");
  assert.equal(verifyBenefitTransaction(transaction, { amount: "99.95", currency: "USD" }).reason, "currency_mismatch");
});

test("benefit idempotency is bound to the immutable transaction ID", () => {
  assert.equal(benefitIdempotencyKey(transaction.id), `pay-benefit:${transaction.id}:v1`);
  assert.equal(majorToMinorUnits("99.95"), "9995");
});
