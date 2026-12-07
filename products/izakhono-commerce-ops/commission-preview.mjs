// Safe affiliate commission preview. Computes a ledger amount only; never initiates payout.
export function previewCommission(input = {}) {
  const amount = input.order_total_minor;
  const rate = input.rate_bps;
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new TypeError("order_total_minor must be a positive integer.");
  if (!Number.isSafeInteger(rate) || rate < 0 || rate > 10000) throw new TypeError("rate_bps must be an integer from 0 to 10000.");
  const eligible = input.attributed === true && input.delivered === true &&
    input.refund_window_closed === true && input.refunded !== true &&
    input.chargeback !== true && input.order_status === "delivered" &&
    input.payment_verified === true;
  const calculated = Math.floor((amount * rate + 5000) / 10000);
  return {
    status: eligible ? "ELIGIBLE_FOR_LEDGER_REVIEW" : "HELD",
    order_total_minor: amount,
    rate_bps: rate,
    commission_minor: eligible ? calculated : 0,
    preview_minor: calculated,
    payout_executed: false,
    reasons: eligible ? [] : [
      ...(input.attributed !== true ? ["attribution_not_verified"] : []),
      ...(input.delivered !== true || input.order_status !== "delivered" ? ["order_not_delivered"] : []),
      ...(input.refund_window_closed !== true ? ["refund_window_open"] : []),
      ...(input.refunded === true ? ["refunded"] : []),
      ...(input.chargeback === true ? ["chargeback"] : []),
      ...(input.payment_verified !== true ? ["payment_not_verified"] : [])
    ]
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  console.error("Import previewCommission() from an authenticated operations workflow; no standalone payout command is provided.");
  process.exitCode = 64;
}
