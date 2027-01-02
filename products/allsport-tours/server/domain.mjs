export const SUPPLIER_TRANSITIONS = Object.freeze({
  PROSPECT: ['CONTACTED','REJECTED'],
  CONTACTED: ['RESPONDED','DOCUMENTS_REQUESTED','REJECTED'],
  RESPONDED: ['DOCUMENTS_REQUESTED','UNDER_REVIEW','REJECTED'],
  DOCUMENTS_REQUESTED: ['UNDER_REVIEW','REJECTED'],
  UNDER_REVIEW: ['VERIFIED','REJECTED'],
  VERIFIED: ['APPROVED','REJECTED'],
  APPROVED: ['ACTIVE','SUSPENDED'],
  ACTIVE: ['PERFORMANCE_MONITORING','SUSPENDED'],
  PERFORMANCE_MONITORING: ['ACTIVE','SUSPENDED'],
  SUSPENDED: ['UNDER_REVIEW','REJECTED'],
  REJECTED: []
});
export const PACKAGE_TRANSITIONS = Object.freeze({
  DRAFT: ['SUPPLIER_QUOTING','CLOSED'],
  SUPPLIER_QUOTING: ['VISA_FEASIBILITY','INTEREST_ONLY','CLOSED'],
  VISA_FEASIBILITY: ['INTEREST_ONLY','READY_FOR_APPROVAL','CLOSED'],
  INTEREST_ONLY: ['SUPPLIER_QUOTING','READY_FOR_APPROVAL','CLOSED'],
  READY_FOR_APPROVAL: ['BOOKABLE','INTEREST_ONLY','CLOSED'],
  BOOKABLE: ['CLOSED'],
  CLOSED: []
});
export function canTransition(map, from, to) {
  return Array.isArray(map[from]) && map[from].includes(to);
}
export function calculateQuote({supplierCostMinor, taxesFeesMinor=0, paymentCostMinor=0, riskReserveMinor=0, sellPriceMinor}) {
  const costs = [supplierCostMinor,taxesFeesMinor,paymentCostMinor,riskReserveMinor];
  if (costs.some(n => !Number.isSafeInteger(n) || n < 0) || !Number.isSafeInteger(sellPriceMinor) || sellPriceMinor <= 0) {
    throw new TypeError('All quote amounts must be non-negative integer minor units and sell price must be positive.');
  }
  const totalCostMinor = costs.reduce((a,b)=>a+b,0);
  const contributionMinor = sellPriceMinor-totalCostMinor;
  return {totalCostMinor,contributionMinor,grossMarginPercent:Number((contributionMinor/sellPriceMinor*100).toFixed(4))};
}
export function assertBookable(evidence) {
  const missing=[];
  if (!evidence.ownerApproved) missing.push('owner-approval');
  if (!evidence.currentQuote) missing.push('current-approved-quote');
  if (!evidence.ticketRightsVerified) missing.push('ticket-rights');
  if (!evidence.inventoryConfirmed) missing.push('inventory');
  if (!evidence.allSuppliersActive) missing.push('active-approved-suppliers');
  if (!evidence.visaFeasibilityChecked) missing.push('visa-feasibility');
  if (!evidence.customerTermsReady) missing.push('customer-terms');
  if (evidence.grossMarginPercent < (evidence.minimumMarginPercent ?? 20)) missing.push('minimum-margin');
  return {ok:missing.length===0,missing};
}
