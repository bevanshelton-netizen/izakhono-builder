function validTimestamp(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

/**
 * Converts evidence emitted by the trusted iKhokha webhook/status adapter and
 * the deterministic IZAKHONO PAY settlement reconciler into the narrow
 * payment contract accepted by FaisReadyFulfillment.
 *
 * This function does not verify raw webhook signatures or import settlement
 * statements. Those upstream operations must already have completed and
 * supplied their durable evidence records.
 */
export function buildFaisReadyVerifiedPayment({ providerEvent, order, settlementMatch } = {}) {
  if (!providerEvent || providerEvent.provider !== "ikhokha" ||
      providerEvent.signatureVerified !== true ||
      providerEvent.authoritativeStatus !== "PAID") {
    throw new Error("Verified iKhokha signature and authoritative PAID status are required");
  }
  if (!order || order.productId !== "RE5_COMPLETE" ||
      order.amountMinor !== 29900 || order.currency !== "ZAR") {
    throw new Error("Only the approved RE5 R299 ZAR order can be released");
  }
  if (!order.paymentReference || !order.providerPaymentId ||
      providerEvent.externalTransactionId !== order.paymentReference ||
      providerEvent.paylinkId !== order.providerPaymentId) {
    throw new Error("Provider transaction or paylink does not match the immutable order");
  }
  if (providerEvent.amountMinor !== order.amountMinor) {
    throw new Error("Authoritative provider amount does not match the order");
  }
  // iKhokha's documented status response has no currency field; currency is
  // established independently by the matched merchant settlement record below.

  const settlement = settlementMatch?.settlement;
  const intent = settlementMatch?.intent;
  if (settlementMatch?.status !== "matched" || !settlement || !intent) {
    throw new Error("A uniquely matched provider settlement record is required");
  }
  if (String(settlement.provider || "").toLowerCase() !== "ikhokha" ||
      String(settlement.app_slug || "").toLowerCase() !== "faisready" ||
      Number(settlement.amount_minor) !== order.amountMinor ||
      String(settlement.currency || "").toUpperCase() !== order.currency ||
      !validTimestamp(settlement.settled_at) ||
      typeof settlement.fingerprint !== "string" || !/^[a-f0-9]{64}$/i.test(settlement.fingerprint)) {
    throw new Error("Settlement evidence does not match FAISReady RE5 order");
  }
  const referenceMatches =
    settlement.merchant_reference === order.paymentReference ||
    settlement.provider_reference === providerEvent.externalTransactionId;
  if (!referenceMatches ||
      intent.reference !== order.paymentReference ||
      Number(intent.amount_minor) !== order.amountMinor ||
      String(intent.currency || "").toUpperCase() !== order.currency ||
      String(intent.app_slug || "").toLowerCase() !== "faisready") {
    throw new Error("Settlement match is not tied to the exact FAISReady payment intent");
  }

  return Object.freeze({
    status: "paid",
    provider: "ikhokha",
    providerPaymentId: providerEvent.paylinkId,
    signatureVerified: true,
    referenceMatched: true,
    amountMatched: true,
    currencyMatched: true,
    settlementReconciled: true,
    externalTransactionId: providerEvent.externalTransactionId,
    settlementEvidence: Object.freeze({
      fingerprint: settlement.fingerprint,
      settledAt: settlement.settled_at,
      amountMinor: Number(settlement.amount_minor),
      currency: String(settlement.currency).toUpperCase(),
    }),
  });
}

export async function releaseFaisReadyEntitlement({ fulfillment, providerEvent, order, settlementMatch } = {}) {
  if (!fulfillment || typeof fulfillment.issueAfterVerifiedPayment !== "function") {
    throw new Error("FAISReady fulfilment service is required");
  }
  const payment = buildFaisReadyVerifiedPayment({ providerEvent, order, settlementMatch });
  return fulfillment.issueAfterVerifiedPayment({ payment, order });
}
