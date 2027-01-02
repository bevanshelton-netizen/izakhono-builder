import test from 'node:test';
import assert from 'node:assert/strict';
import {SUPPLIER_TRANSITIONS,PACKAGE_TRANSITIONS,canTransition,calculateQuote,assertBookable} from '../server/domain.mjs';

test('supplier approval cannot skip review and evidence lifecycle',()=>{
 assert.equal(canTransition(SUPPLIER_TRANSITIONS,'PROSPECT','APPROVED'),false);
 assert.equal(canTransition(SUPPLIER_TRANSITIONS,'UNDER_REVIEW','VERIFIED'),true);
 assert.equal(canTransition(SUPPLIER_TRANSITIONS,'VERIFIED','APPROVED'),true);
 assert.equal(canTransition(SUPPLIER_TRANSITIONS,'REJECTED','ACTIVE'),false);
});
test('packages cannot skip approval readiness stages',()=>{
 assert.equal(canTransition(PACKAGE_TRANSITIONS,'DRAFT','BOOKABLE'),false);
 assert.equal(canTransition(PACKAGE_TRANSITIONS,'READY_FOR_APPROVAL','BOOKABLE'),true);
 assert.equal(canTransition(PACKAGE_TRANSITIONS,'CLOSED','BOOKABLE'),false);
});
test('quote calculation includes every cost and computes margin correctly',()=>{
 const q=calculateQuote({supplierCostMinor:70000,taxesFeesMinor:5000,paymentCostMinor:2000,riskReserveMinor:3000,sellPriceMinor:100000});
 assert.equal(q.totalCostMinor,80000);
 assert.equal(q.contributionMinor,20000);
 assert.equal(q.grossMarginPercent,20);
});
test('quote calculation rejects unsafe monetary values',()=>{
 assert.throws(()=>calculateQuote({supplierCostMinor:-1,sellPriceMinor:100}),/non-negative/);
 assert.throws(()=>calculateQuote({supplierCostMinor:10,sellPriceMinor:0}),/positive/);
});
test('bookability gate reports every missing approval',()=>{
 const result=assertBookable({ownerApproved:false,currentQuote:false,ticketRightsVerified:false,inventoryConfirmed:false,allSuppliersActive:false,visaFeasibilityChecked:false,customerTermsReady:false,grossMarginPercent:10});
 assert.equal(result.ok,false);
 assert.ok(result.missing.includes('ticket-rights'));
 assert.ok(result.missing.includes('minimum-margin'));
 assert.equal(result.missing.length,8);
});
test('bookability passes only with every control and adequate margin',()=>{
 const result=assertBookable({ownerApproved:true,currentQuote:true,ticketRightsVerified:true,inventoryConfirmed:true,allSuppliersActive:true,visaFeasibilityChecked:true,customerTermsReady:true,grossMarginPercent:25});
 assert.deepEqual(result,{ok:true,missing:[]});
});
