#!/usr/bin/env node
// IZAKHONO COMMERCE CONTROL ROOM: deterministic, fail-closed snapshot auditor.
// No network access, credentials, database writes or provider calls.
import fs from "node:fs";

const arr = value => Array.isArray(value) ? value : [];
const positiveInt = n => Number.isSafeInteger(n) && n > 0;
const issue = (code, subject, message) => ({ severity: "blocker", code, subject: String(subject ?? "unknown"), message });

export function auditSnapshot(snapshot = {}) {
  const issues = [];
  const merchants = arr(snapshot.merchants);
  const products = arr(snapshot.products);
  const orders = arr(snapshot.orders);
  const evidence = arr(snapshot.payment_evidence);
  const commissions = arr(snapshot.commissions);
  const merchantById = new Map(merchants.map(m => [String(m.id), m]));
  const orderById = new Map(orders.map(o => [String(o.id), o]));
  const evidenceById = new Map(evidence.map(e => [String(e.id), e]));
  const providerEvents = new Set();

  for (const m of merchants) {
    if (!m.id) issues.push(issue("MERCHANT_ID_MISSING", "merchant", "Merchant record has no stable ID."));
    if (m.status === "active" && !(m.identity_verified === true && m.payout_profile_verified === true && m.terms_accepted === true))
      issues.push(issue("MERCHANT_NOT_READY", m.id, "Active merchant lacks verified identity, verified payout profile or accepted terms."));
  }

  const skuOwners = new Map();
  for (const p of products) {
    const merchant = merchantById.get(String(p.merchant_id));
    if (!p.id) issues.push(issue("PRODUCT_ID_MISSING", "product", "Product record has no stable ID."));
    if (p.sku) {
      const sku = String(p.sku).trim().toLowerCase();
      if (skuOwners.has(sku)) issues.push(issue("DUPLICATE_SKU", p.id, `SKU duplicates product ${skuOwners.get(sku)}.`));
      else skuOwners.set(sku, p.id);
    }
    if (p.status === "published") {
      if (!merchant || merchant.status !== "active" || merchant.identity_verified !== true || merchant.payout_profile_verified !== true || merchant.terms_accepted !== true)
        issues.push(issue("LISTING_MERCHANT_NOT_READY", p.id, "Published listing belongs to a missing or unverified merchant."));
      if (!p.sku || !String(p.sku).trim()) issues.push(issue("LISTING_SKU_MISSING", p.id, "Published listing has no SKU."));
      if (!positiveInt(p.price_minor)) issues.push(issue("LISTING_PRICE_INVALID", p.id, "price_minor must be a positive integer."));
      if (!Number.isSafeInteger(p.stock_on_hand) || p.stock_on_hand < 0) issues.push(issue("LISTING_STOCK_UNKNOWN", p.id, "Published listing requires known non-negative stock_on_hand."));
      if (!/^[A-Z]{3}$/.test(String(p.currency ?? ""))) issues.push(issue("LISTING_CURRENCY_INVALID", p.id, "Currency must be a three-letter uppercase code."));
    }
  }

  for (const e of evidence) {
    if (!e.provider_event_id) continue;
    const eventId = String(e.provider_event_id);
    if (providerEvents.has(eventId)) issues.push(issue("DUPLICATE_PROVIDER_EVENT", e.id, "Provider event ID is duplicated; investigate replay/idempotency."));
    providerEvents.add(eventId);
  }

  const hasVerifiedPayment = order => {
    const e = evidenceById.get(String(order.payment_evidence_id));
    return Boolean(e && e.status === "verified" && e.signature_verified === true &&
      String(e.order_id) === String(order.id) && e.amount_minor === order.total_minor &&
      String(e.currency) === String(order.currency));
  };

  for (const o of orders) {
    if (!o.id) issues.push(issue("ORDER_ID_MISSING", "order", "Order record has no stable ID."));
    if (["paid", "processing", "shipped", "delivered"].includes(o.status) && !hasVerifiedPayment(o))
      issues.push(issue("PAID_WITHOUT_VERIFIED_EVIDENCE", o.id, "Order is paid/fulfilling without matching signed provider evidence."));
    if (["processing", "shipped", "delivered"].includes(o.status) && o.fulfilment_status === "dispatched" && !hasVerifiedPayment(o))
      issues.push(issue("DISPATCH_WITHOUT_PAYMENT", o.id, "Dispatched fulfilment lacks verified payment."));
    if (!positiveInt(o.total_minor)) issues.push(issue("ORDER_AMOUNT_INVALID", o.id, "total_minor must be a positive integer."));
  }

  for (const c of commissions) {
    const order = orderById.get(String(c.order_id));
    if (!order) {
      issues.push(issue("COMMISSION_ORDER_MISSING", c.id, "Commission references an unknown order."));
      continue;
    }
    if (["payable", "paid"].includes(c.status)) {
      const eligible = c.attributed === true && c.delivered === true && c.refund_window_closed === true &&
        c.refunded !== true && c.chargeback !== true && order.status === "delivered" && hasVerifiedPayment(order);
      if (!eligible) issues.push(issue("COMMISSION_RELEASE_INELIGIBLE", c.id, "Commission release requires attribution, delivery, closed refund window, no refund/chargeback and verified order payment."));
    }
    if (c.rate_bps !== undefined && (!Number.isSafeInteger(c.rate_bps) || c.rate_bps < 0 || c.rate_bps > 10000))
      issues.push(issue("COMMISSION_RATE_INVALID", c.id, "rate_bps must be an integer from 0 to 10000."));
  }

  const blockers = issues.length;
  return {
    tool: "IZAKHONO COMMERCE CONTROL ROOM",
    version: "1.0.0",
    mode: "snapshot-audit-only",
    generated_at: new Date().toISOString(),
    summary: { merchants: merchants.length, products: products.length, orders: orders.length, payment_evidence: evidence.length, commissions: commissions.length, blockers, status: blockers === 0 ? "PASS_WITHIN_SUPPLIED_SNAPSHOT" : "BLOCKED" },
    issues
  };
}

function selfTest() {
  const base = {
    merchants: [{ id: "m1", status: "active", identity_verified: true, payout_profile_verified: true, terms_accepted: true }],
    products: [{ id: "p1", merchant_id: "m1", sku: "SKU-1", status: "published", price_minor: 15000, currency: "ZAR", stock_on_hand: 3 }],
    orders: [{ id: "o1", status: "delivered", currency: "ZAR", total_minor: 15000, payment_evidence_id: "e1", fulfilment_status: "delivered" }],
    payment_evidence: [{ id: "e1", order_id: "o1", provider_event_id: "evt-1", status: "verified", amount_minor: 15000, currency: "ZAR", signature_verified: true }],
    commissions: [{ id: "c1", order_id: "o1", status: "payable", rate_bps: 500, attributed: true, delivered: true, refund_window_closed: true, refunded: false, chargeback: false }]
  };
  if (auditSnapshot(base).summary.blockers !== 0) throw new Error("Valid fixture should pass.");
  const unsigned = structuredClone(base);
  unsigned.payment_evidence[0].signature_verified = false;
  if (!auditSnapshot(unsigned).issues.some(x => x.code === "PAID_WITHOUT_VERIFIED_EVIDENCE")) throw new Error("Unsigned payment must block.");
  const early = structuredClone(base);
  early.commissions[0].refund_window_closed = false;
  if (!auditSnapshot(early).issues.some(x => x.code === "COMMISSION_RELEASE_INELIGIBLE")) throw new Error("Early commission release must block.");
  const duplicate = structuredClone(base);
  duplicate.payment_evidence.push({ ...duplicate.payment_evidence[0], id: "e2" });
  if (!auditSnapshot(duplicate).issues.some(x => x.code === "DUPLICATE_PROVIDER_EVENT")) throw new Error("Duplicate provider event must block.");
  console.log("Commerce Control Room self-test: PASS (valid snapshot; unsigned payment; early commission; duplicate event).");
}

const [command, file] = process.argv.slice(2);
if (command === "self-test") selfTest();
else if (command === "audit" && file) {
  const report = auditSnapshot(JSON.parse(fs.readFileSync(file, "utf8")));
  console.log(JSON.stringify(report, null, 2));
  if (report.summary.blockers > 0) process.exitCode = 2;
} else {
  console.error("Usage: node cli.mjs self-test | audit <snapshot.json>");
  process.exitCode = 64;
}
