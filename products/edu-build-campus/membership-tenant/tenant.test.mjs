import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const tenant = JSON.parse(await readFile(new URL("./tenant.json", import.meta.url), "utf8"));
const siteMap = JSON.parse(await readFile(new URL("./site-map.json", import.meta.url), "utf8"));
const schema = JSON.parse(await readFile(new URL("./tenant.schema.json", import.meta.url), "utf8"));

test("tenant is EDU-BUILD and independently isolated", () => {
  assert.equal(tenant.tenant.slug, "edu-build-institute-shelton-campuses");
  assert.equal(tenant.tenant.displayName, "EDU-BUILD INSTITUTE SHELTON CAMPUSES");
  assert.equal(tenant.tenant.independentBrand, true);
  assert.equal(tenant.tenant.dataIsolation.separateTenant, true);
  assert.equal(tenant.tenant.dataIsolation.separateStudentRecords, true);
  assert.equal(tenant.tenant.dataIsolation.publicStudentDirectory, false);
});

test("online-first learning and supervised workplace model is preserved", () => {
  assert.equal(tenant.operatingModel.deliveryMode, "online-first");
  assert.equal(tenant.operatingModel.physicalFacilitiesAssumption, false);
  assert.equal(tenant.operatingModel.aiTutor, true);
  assert.equal(tenant.operatingModel.workplaceExperience.requiresApprovedPartner, true);
  assert.equal(tenant.operatingModel.workplaceExperience.requiresSupervision, true);
  assert.equal(tenant.operatingModel.workplaceExperience.requiresEvidenceLogbook, true);
  assert.equal(tenant.operatingModel.workplaceExperience.assessmentByAuthorisedPersonnel, true);
});

test("membership tiers cannot become tuition billing", () => {
  assert.equal(tenant.monetisation.genericMembershipSubscriptionsEnabled, false);
  assert.equal(tenant.monetisation.tuitionManagedByMembershipEngine, false);
  assert.equal(tenant.monetisation.paymentProvider, "ikhokha");
  assert.equal(tenant.monetisation.paymentAuthority, "edu-build-student-finance");
  assert.equal(tenant.monetisation.paidDirectoryListingsEnabled, false);
});

test("publication and privacy gates fail closed", () => {
  assert.equal(tenant.publicationGates.requirePublicationEvidence, true);
  assert.equal(tenant.publicationGates.requireProgrammeSpecificApprovalWhereApplicable, true);
  assert.equal(tenant.publicationGates.studentDirectoryPublic, false);
  assert.equal(tenant.publicationGates.workplacePartnerDirectoryRequiresConsent, true);
  assert.equal(tenant.publicationGates.workplacePartnerDirectoryRequiresInstitutionalApproval, true);
});

test("site map routes sensitive services through authenticated institutional systems", () => {
  const studentRoutes = siteMap.memberPortal;
  assert.ok(studentRoutes.every(route => route.access === "verified-active-student"));
  assert.equal(studentRoutes.find(route => route.path === "/portal/finance").integration, "edu-build-student-finance-ikhokha");
  assert.equal(siteMap.applicantPortal.find(route => route.path === "/apply").integration, "edu-build-campus-application-gate");
  assert.equal(siteMap.globalRules.noPublicStudentDirectory, true);
  assert.equal(siteMap.globalRules.noGenericMembershipTuitionBilling, true);
});

test("tenant schema encodes critical immutable boundaries", () => {
  assert.equal(schema.properties.tenant.properties.independentBrand.const, true);
  assert.equal(schema.properties.monetisation.properties.genericMembershipSubscriptionsEnabled.const, false);
  assert.equal(schema.properties.deployment.properties.productionReady.const, false);
  assert.equal(schema.properties.deployment.properties.publiclyAccessible.const, false);
});
