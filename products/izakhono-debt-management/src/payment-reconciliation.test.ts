import { strict as assert } from "node:assert";
import { assessReceiptMatch, type Receipt, type LedgerTarget } from "./payment-reconciliation";

const receipt: Receipt = {
  provider: "TEST_PROVIDER",
  providerReference: "TEST-REF-001",
  amountMinor: 125000,
  currency: "ZAR",
  status: "settled",
  creditorOrganisationId: "test-creditor",
};
const target: LedgerTarget = {
  id: "test-ledger-entry",
  creditorOrganisationId: "test-creditor",
  amountDueMinor: 125000,
  currency: "ZAR",
  status: "open",
};
const candidate = assessReceiptMatch(receipt, target, []);
assert.equal(candidate.outcome, "match_candidate");
if (candidate.outcome === "match_candidate") assert.equal(candidate.requiresHumanApproval, true);

const blocked = (r: Receipt, t: LedgerTarget | null, refs: string[] = []) =>
  assessReceiptMatch(r, t, refs);
assert.equal(blocked(receipt, target, ["TEST-REF-001"]).outcome, "blocked");
assert.equal(blocked({ ...receipt, status: "pending" }, target).outcome, "blocked");
assert.equal(blocked({ ...receipt, amountMinor: 0 }, target).outcome, "blocked");
assert.equal(blocked({ ...receipt, amountMinor: 125001 }, target).outcome, "blocked");
assert.equal(blocked({ ...receipt, currency: "USD" }, target).outcome, "blocked");
assert.equal(blocked({ ...receipt, creditorOrganisationId: "other" }, target).outcome, "blocked");
assert.equal(blocked(receipt, null).outcome, "blocked");
assert.equal(blocked(receipt, { ...target, status: "disputed" }).outcome, "blocked");
console.log("payment-reconciliation: 9 assertions passed");
