import assert from "node:assert/strict";
import { previewCommission } from "./commission-preview.mjs";

const approved = previewCommission({
  order_total_minor: 10000, rate_bps: 750, attributed: true, delivered: true,
  refund_window_closed: true, refunded: false, chargeback: false,
  order_status: "delivered", payment_verified: true
});
assert.equal(approved.status, "ELIGIBLE_FOR_LEDGER_REVIEW");
assert.equal(approved.commission_minor, 750);
assert.equal(approved.payout_executed, false);

const held = previewCommission({
  order_total_minor: 10000, rate_bps: 750, attributed: true, delivered: true,
  refund_window_closed: false, refunded: false, chargeback: false,
  order_status: "delivered", payment_verified: true
});
assert.equal(held.status, "HELD");
assert.equal(held.commission_minor, 0);
assert.ok(held.reasons.includes("refund_window_open"));

assert.throws(() => previewCommission({ order_total_minor: 1.5, rate_bps: 500 }), /positive integer/);
assert.throws(() => previewCommission({ order_total_minor: 100, rate_bps: 10001 }), /0 to 10000/);
console.log("Commission preview self-test: PASS (eligible amount, refund hold, integer validation).");
