export function canonicalizeWebhookPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("invalid_webhook_payload");
  }
  const canonical = { ...payload };
  delete canonical.text;
  return JSON.stringify(canonical);
}

export function verifyProviderPaymentStatus(status, expected) {
  if (!status || typeof status !== "object" || Array.isArray(status)) {
    return { ok: false, reason: "provider_status_invalid" };
  }
  if (String(status.paylinkID || "").trim() !== expected.paylinkId) {
    return { ok: false, reason: "provider_paylink_mismatch" };
  }
  const amount = Number(status.amount);
  if (!Number.isSafeInteger(amount) || amount !== expected.amountMinor) {
    return { ok: false, reason: "provider_amount_mismatch" };
  }
  if (String(status.status || "").trim().toUpperCase() !== "PAID") {
    return { ok: false, reason: "provider_payment_not_paid" };
  }
  return { ok: true, amountMinor: amount, status: "PAID" };
}

export function addUtcMonthClamped(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("invalid_date");
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date;
}
