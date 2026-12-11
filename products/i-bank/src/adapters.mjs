/**
 * I-BANK adapter boundary reference implementation.
 * MOCK-ONLY: no network clients, credentials, bank accounts or money movement.
 * Production adapters must be separate implementations approved against signed partner contracts.
 */

const isoCurrency = /^[A-Z]{3}$/;
const opaqueRef = /^[A-Za-z0-9._:-]{8,128}$/;

function assertObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(label + " must be an object");
}
function assertRef(value, label) {
  if (typeof value !== "string" || !opaqueRef.test(value)) throw new TypeError(label + " must be an opaque reference");
}
function assertAmount(amountMinor, currency) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new TypeError("amountMinor must be a positive safe integer");
  if (typeof currency !== "string" || !isoCurrency.test(currency)) throw new TypeError("currency must be an uppercase ISO-style code");
}
function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/** Sponsor-bank adapter is intentionally unavailable until explicit partner certification. */
export function createSponsorBankAdapter({ mode = "mock", certified = false } = {}) {
  if (mode !== "mock") throw new Error("Only mock mode is implemented in this foundation");
  if (certified) throw new Error("Production sponsor-bank adapters require a separately reviewed implementation");
  return Object.freeze({
    mode: "mock",
    capabilities: async () => deepFreeze({ accounts: false, statements: false, payments: false, partnerConnected: false }),
    createAccountApplication: async () => { throw new Error("Sponsor-bank adapter disabled: no partner agreement or certification"); },
    getAccountSummary: async () => { throw new Error("Sponsor-bank adapter disabled: no partner connection"); },
    submitPaymentInstruction: async () => { throw new Error("Payment instructions are disabled in mock mode"); },
    healthCheck: async () => deepFreeze({ status: "mock_only", connected: false })
  });
}

/** FORTRESS mock returns a fixed synthetic fixture; it never evaluates a real person or transaction. */
export function createFortressRiskAdapter({ mode = "mock", fixtureOutcome = "review" } = {}) {
  if (mode !== "mock") throw new Error("Only mock mode is implemented in this foundation");
  if (!["allow", "review", "deny"].includes(fixtureOutcome)) throw new TypeError("Invalid synthetic fixture outcome");
  return Object.freeze({
    mode: "mock",
    assess: async request => {
      assertObject(request, "risk request");
      assertRef(request.requestId, "requestId");
      assertRef(request.subjectReference, "subjectReference");
      if (!["account_access", "payment_intent", "payee_change"].includes(request.assessmentType)) throw new TypeError("Unsupported assessmentType");
      return deepFreeze({
        assessmentId: "mock-risk-00000001",
        outcome: fixtureOutcome,
        riskBand: fixtureOutcome === "allow" ? "low" : fixtureOutcome === "review" ? "elevated" : "high",
        reasonCodes: ["SYNTHETIC_TEST_FIXTURE"],
        controlsRequired: fixtureOutcome === "review" ? ["manual_review"] : fixtureOutcome === "deny" ? ["hold_for_authorised_partner"] : [],
        humanReviewRequired: fixtureOutcome !== "allow",
        source: "synthetic_fixture",
        liveAssessment: false
      });
    },
    healthCheck: async () => deepFreeze({ status: "mock_only", connected: false })
  });
}

/** I-PAY mock records intent state only. It cannot contact a provider or settle funds. */
export function createIPayAdapter({ mode = "mock" } = {}) {
  if (mode !== "mock") throw new Error("Only mock mode is implemented in this foundation");
  const intents = new Map();
  return Object.freeze({
    mode: "mock",
    createPaymentIntent: async input => {
      assertObject(input, "payment intent");
      for (const key of ["requestId", "customerReference", "merchantReference", "consentReference", "idempotencyKey"]) assertRef(input[key], key);
      assertAmount(input.amountMinor, input.currency);
      const fingerprint = JSON.stringify({
        requestId: input.requestId,
        customerReference: input.customerReference,
        merchantReference: input.merchantReference,
        consentReference: input.consentReference,
        amountMinor: input.amountMinor,
        currency: input.currency
      });
      const prior = intents.get(input.idempotencyKey);
      if (prior) {
        if (prior.fingerprint !== fingerprint) {
          throw new Error("Idempotency conflict: key reused with different payment details");
        }
        return prior.intent;
      }
      const intent = deepFreeze({
        paymentIntentId: "mock-payment-" + String(intents.size + 1).padStart(8, "0"),
        status: "created",
        amountMinor: input.amountMinor,
        currency: input.currency,
        statusSource: "internal",
        providerConnected: false,
        settlementEvidence: null
      });
      intents.set(input.idempotencyKey, { fingerprint, intent });
      return intent;
    },
    getPaymentIntent: async id => [...intents.values()].map(record => record.intent).find(item => item.paymentIntentId === id) ?? null,
    healthCheck: async () => deepFreeze({ status: "mock_only", connected: false, liveMoneyMovement: false })
  });
}

/** Orchestration gate: only an explicit FORTRESS allow fixture can create a mock intent. */
export async function requestMockPayment({ riskAdapter, paymentAdapter, riskRequest, paymentRequest }) {
  if (!riskAdapter || typeof riskAdapter.assess !== "function") throw new TypeError("A risk adapter is required");
  if (!paymentAdapter || typeof paymentAdapter.createPaymentIntent !== "function") throw new TypeError("A payment adapter is required");
  const risk = await riskAdapter.assess(riskRequest);
  if (risk.outcome !== "allow") {
    return deepFreeze({ accepted: false, status: risk.outcome === "deny" ? "blocked" : "manual_review", risk, paymentIntent: null });
  }
  const paymentIntent = await paymentAdapter.createPaymentIntent(paymentRequest);
  return deepFreeze({ accepted: true, status: "mock_intent_created", risk, paymentIntent, liveMoneyMovement: false });
}
