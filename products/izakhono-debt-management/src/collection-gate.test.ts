import assert from "node:assert/strict";
import { assessCollectionEligibility, canResumeAfterDispute, type CollectionAssessment } from "./collection-gate.js";
const valid: CollectionAssessment = {
  organisationStatus:"active", registrationStatus:"verified", mandateStatus:"approved", mandateInScope:true,
  evidenceComplete:true, balanceReconciled:true, prescriptionStatus:"reviewed_clear", disputeOpen:false,
  wrongParty:false, deceasedEstate:false, insolvencyFlag:false, vulnerabilityReviewRequired:false,
  contactHold:false, actorAuthorised:true, auditReady:true
};
assert.equal(assessCollectionEligibility(valid).allowed, true);
for (const patch of [
  {registrationStatus:"unverified" as const},
  {mandateStatus:"expired" as const},
  {mandateInScope:false},
  {evidenceComplete:false},
  {balanceReconciled:false},
  {prescriptionStatus:"uncertain" as const},
  {disputeOpen:true},
  {wrongParty:true},
  {deceasedEstate:true},
  {insolvencyFlag:true},
  {vulnerabilityReviewRequired:true},
  {contactHold:true},
  {actorAuthorised:false},
  {auditReady:false}
]) {
  const result = assessCollectionEligibility({...valid, ...patch});
  assert.equal(result.allowed, false);
  assert.ok(result.reasons.length > 0);
}
assert.equal(canResumeAfterDispute({disputeResolved:true, reviewerAuthorised:true, prescriptionStatus:"reviewed_clear"}), true);
assert.equal(canResumeAfterDispute({disputeResolved:true, reviewerAuthorised:false, prescriptionStatus:"reviewed_clear"}), false);
assert.equal(canResumeAfterDispute({disputeResolved:true, reviewerAuthorised:true, prescriptionStatus:"uncertain"}), false);
console.log("IZAKHONO DEBT OS collection gate tests: PASS");
