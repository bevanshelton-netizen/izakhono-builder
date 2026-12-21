import test from "node:test";
import assert from "node:assert/strict";
import { PAGE_REGISTRY, validateRevenueEvent, summarizeRevenueEvents, getPublicProofs } from "../revenue.mjs";

test("portfolio registry keeps Edu-Build separate", () => {
  const edu = PAGE_REGISTRY.find(page => page.slug === "edu-build");
  assert.match(edu.ownership_note, /Separate customer organisation/);
});

test("revenue event requires a reference and valid amount", () => {
  assert.equal(validateRevenueEvent({ property: "kora", type: "sale", amount: 120 }).ok, false);
  assert.equal(validateRevenueEvent({ property: "kora", type: "sale", amount: 0, payment_reference: "x" }).ok, false);
  assert.equal(validateRevenueEvent({ property: "kora", type: "sale", amount: 120, payment_reference: "IK-123" }).ok, true);
});

test("revenue summary nets refunds against sales per property", () => {
  const events = [
    { property: "kora", type: "sale", amount_minor: 10000, currency: "ZAR", verification_status: "owner_confirmed" },
    { property: "kora", type: "refund", amount_minor: 2500, currency: "ZAR", verification_status: "owner_confirmed" },
    { property: "iza-tv", type: "sale", amount_minor: 7000, currency: "ZAR", verification_status: "awaiting_confirmation" },
    { property: "kora", type: "sale", amount_minor: 5000, currency: "ZAR", verification_status: "provider_confirmed" }
  ];
  const rows = summarizeRevenueEvents(events);
  assert.equal(rows.find(row => row.property === "kora").net_minor, 7500);
  assert.equal(rows.find(row => row.property === "iza-tv").awaiting_confirmation, 1);
  assert.equal(rows.find(row => row.property === "iza-tv").net_minor, 0);
  assert.equal(rows.find(row => row.property === "iza-tv").pending_minor, 7000);
  assert.equal(rows.find(row => row.property === "kora").net_minor, 12500);
});

test("public proof requires owner confirmation and explicit consent", () => {
  const events = [
    { property: "kora", type: "sale", verification_status: "owner_confirmed", public_consent: true, public_message: "A customer joined." },
    { property: "kora", type: "sale", verification_status: "awaiting_confirmation", public_consent: true, public_message: "Unverified." },
    { property: "kora", type: "sale", verification_status: "owner_confirmed", public_consent: false, public_message: "No consent." }
  ];
  assert.equal(getPublicProofs(events, "kora").length, 1);
});
