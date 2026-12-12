import assert from "node:assert/strict";
import test from "node:test";
import {
  createFortressRiskAdapter,
  createIPayAdapter,
  createSponsorBankAdapter,
  requestMockPayment
} from "./adapters.mjs";

const validRisk = { requestId: "request-0001", subjectReference: "subject-0001", assessmentType: "payment_intent" };
const validPayment = {
  requestId: "request-0001", customerReference: "customer-0001", merchantReference: "merchant-0001",
  amountMinor: 12500, currency: "ZAR", consentReference: "consent-0001", idempotencyKey: "idem-key-00000001"
};

test("sponsor bank mock exposes no regulated capabilities and rejects money operations", async () => {
  const bank = createSponsorBankAdapter();
  assert.deepEqual(await bank.capabilities(), { accounts: false, statements: false, payments: false, partnerConnected: false });
  assert.deepEqual(await bank.healthCheck(), { status: "mock_only", connected: false });
  await assert.rejects(bank.createAccountApplication(), /no partner agreement or certification/);
  await assert.rejects(bank.submitPaymentInstruction(), /disabled in mock mode/);
  assert.throws(() => createSponsorBankAdapter({ mode: "production" }), /Only mock mode/);
});

test("FORTRESS synthetic review and deny outcomes fail closed before I-PAY", async () => {
  const payment = createIPayAdapter();
  const review = await requestMockPayment({
    riskAdapter: createFortressRiskAdapter({ fixtureOutcome: "review" }),
    paymentAdapter: payment, riskRequest: validRisk, paymentRequest: validPayment
  });
  assert.equal(review.accepted, false);
  assert.equal(review.status, "manual_review");
  assert.equal(review.paymentIntent, null);
  const deny = await requestMockPayment({
    riskAdapter: createFortressRiskAdapter({ fixtureOutcome: "deny" }),
    paymentAdapter: payment, riskRequest: validRisk, paymentRequest: validPayment
  });
  assert.equal(deny.status, "blocked");
  assert.equal(deny.paymentIntent, null);
});

test("explicit allow fixture creates only a synthetic I-PAY intent, never settlement", async () => {
  const result = await requestMockPayment({
    riskAdapter: createFortressRiskAdapter({ fixtureOutcome: "allow" }),
    paymentAdapter: createIPayAdapter(), riskRequest: validRisk, paymentRequest: validPayment
  });
  assert.equal(result.accepted, true);
  assert.equal(result.paymentIntent.status, "created");
  assert.equal(result.paymentIntent.providerConnected, false);
  assert.equal(result.paymentIntent.settlementEvidence, null);
  assert.equal(result.liveMoneyMovement, false);
});

test("I-PAY idempotency returns same intent and rejects changed amount", async () => {
  const ipay = createIPayAdapter();
  const first = await ipay.createPaymentIntent(validPayment);
  const again = await ipay.createPaymentIntent(validPayment);
  assert.equal(again.paymentIntentId, first.paymentIntentId);
  await assert.rejects(ipay.createPaymentIntent({ ...validPayment, amountMinor: 13000 }), /Idempotency conflict/);
});

test("I-PAY validates integer minor units, currency and opaque references", async () => {
  const ipay = createIPayAdapter();
  await assert.rejects(ipay.createPaymentIntent({ ...validPayment, amountMinor: 12.5 }), /positive safe integer/);
  await assert.rejects(ipay.createPaymentIntent({ ...validPayment, currency: "zar" }), /uppercase ISO-style/);
  await assert.rejects(ipay.createPaymentIntent({ ...validPayment, customerReference: "x" }), /opaque reference/);
});

test("no adapter silently enables production mode", () => {
  assert.throws(() => createIPayAdapter({ mode: "live" }), /Only mock mode/);
  assert.throws(() => createFortressRiskAdapter({ mode: "live" }), /Only mock mode/);
});
