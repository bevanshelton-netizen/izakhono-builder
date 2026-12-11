import test from "node:test";
import assert from "node:assert/strict";
import { buildFaisReadyVerifiedPayment, releaseFaisReadyEntitlement } from "./faisready-payment-release.mjs";

const order = {
  productId: "RE5_COMPLETE",
  paymentReference: "FR-ORDER-1",
  providerPaymentId: "IK-PAYLINK-1",
  amountMinor: 29900,
  currency: "ZAR",
  email: "learner@example.org",
};
const providerEvent = {
  provider: "ikhokha",
  signatureVerified: true,
  authoritativeStatus: "PAID",
  paylinkId: "IK-PAYLINK-1",
  externalTransactionId: "FR-ORDER-1",
  amountMinor: 29900,
  currency: "ZAR",
};
const settlementMatch = {
  status: "matched",
  settlement: {
    provider: "ikhokha",
    app_slug: "faisready",
    provider_reference: "FR-ORDER-1",
    merchant_reference: "FR-ORDER-1",
    amount_minor: 29900,
    currency: "ZAR",
    settled_at: "2026-12-11T06:00:00.000Z",
    fingerprint: "sha256:settlement-proof",
  },
  intent: {
    app_slug: "faisready",
    reference: "FR-ORDER-1",
    amount_minor: 29900,
    currency: "ZAR",
  },
};

test("releases only a signed, authoritative paid event with exact matched settlement evidence", () => {
  const payment = buildFaisReadyVerifiedPayment({ providerEvent, order, settlementMatch });
  assert.equal(payment.status, "paid");
  assert.equal(payment.settlementReconciled, true);
  assert.equal(payment.externalTransactionId, order.paymentReference);
  assert.equal(payment.providerPaymentId, order.providerPaymentId);
  assert.equal(payment.settlementEvidence.fingerprint, "sha256:settlement-proof");
});

test("blocks missing signature, non-paid status and mismatched provider references", () => {
  assert.throws(() => buildFaisReadyVerifiedPayment({
    providerEvent: { ...providerEvent, signatureVerified: false }, order, settlementMatch,
  }), /signature/);
  assert.throws(() => buildFaisReadyVerifiedPayment({
    providerEvent: { ...providerEvent, authoritativeStatus: "PENDING" }, order, settlementMatch,
  }), /authoritative PAID/);
  assert.throws(() => buildFaisReadyVerifiedPayment({
    providerEvent: { ...providerEvent, paylinkId: "other" }, order, settlementMatch,
  }), /paylink/);
});

test("blocks absent, review, duplicate or mismatched settlement evidence", () => {
  for (const match of [undefined, { ...settlementMatch, status: "review" }, { ...settlementMatch, status: "duplicate" }]) {
    assert.throws(() => buildFaisReadyVerifiedPayment({
      providerEvent, order, settlementMatch: match,
    }), /matched provider settlement/);
  }
  assert.throws(() => buildFaisReadyVerifiedPayment({
    providerEvent, order,
    settlementMatch: { ...settlementMatch, settlement: { ...settlementMatch.settlement, amount_minor: 29899 } },
  }), /Settlement evidence/);
});

test("blocks a settlement matched to a different payment intent or application", () => {
  assert.throws(() => buildFaisReadyVerifiedPayment({
    providerEvent, order,
    settlementMatch: { ...settlementMatch, intent: { ...settlementMatch.intent, reference: "OTHER" } },
  }), /exact FAISReady payment intent/);
});

test("invokes fulfilment only after the release evidence contract passes", async () => {
  let received;
  const fulfillment = { async issueAfterVerifiedPayment(input) { received = input; return { status: "accepted-for-test" }; } };
  const result = await releaseFaisReadyEntitlement({ fulfillment, providerEvent, order, settlementMatch });
  assert.equal(result.status, "accepted-for-test");
  assert.equal(received.payment.settlementReconciled, true);
});
