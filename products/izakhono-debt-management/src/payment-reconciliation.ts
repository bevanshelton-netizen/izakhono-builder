/**
 * Pure, fail-closed payment receipt reconciliation rules.
 * This module never posts to a live ledger or calls a payment provider.
 */
export type Receipt = {
  provider: string;
  providerReference: string;
  amountMinor: number;
  currency: string;
  status: "settled" | "pending" | "reversed" | "failed";
  creditorOrganisationId: string;
};

export type LedgerTarget = {
  id: string;
  creditorOrganisationId: string;
  amountDueMinor: number;
  currency: string;
  status: "open" | "closed" | "disputed" | "held";
};

export type ReconciliationDecision =
  | { outcome: "blocked"; reasons: string[] }
  | { outcome: "match_candidate"; ledgerEntryId: string; amountMinor: number; requiresHumanApproval: true };

export function assessReceiptMatch(
  receipt: Receipt,
  target: LedgerTarget | null,
  knownProviderReferences: string[],
): ReconciliationDecision {
  const reasons: string[] = [];
  if (!receipt.provider.trim()) reasons.push("payment provider is missing");
  if (!receipt.providerReference.trim()) reasons.push("provider reference is missing");
  if (knownProviderReferences.includes(receipt.providerReference)) reasons.push("provider reference has already been imported");
  if (!Number.isSafeInteger(receipt.amountMinor) || receipt.amountMinor <= 0) reasons.push("receipt amount must be a positive integer in minor currency units");
  if (!/^[A-Z]{3}$/.test(receipt.currency)) reasons.push("currency must be a three-letter ISO code");
  if (receipt.status !== "settled") reasons.push("only settled receipts can be considered");
  if (!target) reasons.push("no ledger target was supplied");
  if (target) {
    if (target.creditorOrganisationId !== receipt.creditorOrganisationId) reasons.push("creditor organisation does not match");
    if (target.currency !== receipt.currency) reasons.push("currency does not match");
    if (target.status !== "open") reasons.push("ledger target is not open for reconciliation");
    if (receipt.amountMinor !== target.amountDueMinor) reasons.push("receipt amount does not exactly match the outstanding amount");
  }
  if (reasons.length) return { outcome: "blocked", reasons };
  return {
    outcome: "match_candidate",
    ledgerEntryId: target!.id,
    amountMinor: receipt.amountMinor,
    requiresHumanApproval: true,
  };
}
