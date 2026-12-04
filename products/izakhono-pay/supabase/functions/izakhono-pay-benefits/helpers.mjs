export function constantTimeEqual(a, b) {
  const left = String(a || "");
  const right = String(b || "");
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
}

export function majorToMinorUnits(value) {
  const amount = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) throw new Error("invalid_major_amount");
  const [whole, fraction = ""] = amount.split(".");
  return (BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2))).toString();
}

export function verifyBenefitTransaction(transaction, event) {
  if (!transaction || transaction.status !== "succeeded") return { ok: false, reason: "payment_not_verified_succeeded" };
  if (!transaction.external_reference || !transaction.merchant_account_id || !transaction.currency || transaction.amount === null || transaction.amount === undefined) return { ok: false, reason: "payment_record_incomplete" };
  if (transaction.provider_requested !== "ikhokha" || !transaction.provider_payment_id) return { ok: false, reason: "provider_payment_not_authoritatively_verified" };
  try { majorToMinorUnits(transaction.amount); } catch { return { ok: false, reason: "payment_amount_invalid" }; }
  if (event?.currency && String(event.currency).toUpperCase() !== String(transaction.currency).toUpperCase()) {
    return { ok: false, reason: "currency_mismatch" };
  }
  if (event?.amount !== undefined && event?.amount !== null && majorToMinorUnits(event.amount) !== majorToMinorUnits(transaction.amount)) {
    return { ok: false, reason: "amount_mismatch" };
  }
  return { ok: true };
}

export function benefitIdempotencyKey(transactionId) {
  if (!isUuid(transactionId)) throw new Error("invalid_transaction_id");
  return `pay-benefit:${transactionId}:v1`;
}
