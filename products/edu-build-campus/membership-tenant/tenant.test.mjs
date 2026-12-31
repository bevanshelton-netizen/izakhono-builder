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


test("public preview is clearly non-transactional and contains no credential/application form", async () => {
  const html = await readFile(new URL("./preview/index.html", import.meta.url), "utf8");
  assert.match(html, /INSTITUTIONAL PREVIEW/);
  assert.match(html, /Applications and student sign-in are not live/);
  assert.match(html, /Programme catalogue is being prepared/);
  assert.match(html, /info@edubuildshelton\.org\.za/);
  assert.doesNotMatch(html, /<form\b/i);
  assert.doesNotMatch(html, /type=["']password["']/i);
  assert.doesNotMatch(html, /type=["']file["']/i);
});

test("preview uses local assets and has an accessible mobile navigation", async () => {
  const html = await readFile(new URL("./preview/index.html", import.meta.url), "utf8");
  const css = await readFile(new URL("./preview/styles.css", import.meta.url), "utf8");
  const js = await readFile(new URL("./preview/app.js", import.meta.url), "utf8");
  assert.match(html, /href="\.\/styles\.css"/);
  assert.match(html, /src="\.\/app\.js"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(css, /@media\(max-width:700px\)/);
  assert.match(js, /setAttribute\("aria-expanded"/);
});


test("deployed static preview mirrors the reviewed source preview", async () => {
  for (const file of ["index.html", "styles.css", "app.js"]) {
    const source = await readFile(new URL(`./preview/${file}`, import.meta.url), "utf8");
    const deployed = await readFile(new URL(`../../../public/edu-build-preview/${file}`, import.meta.url), "utf8");
    assert.equal(deployed, source, `public preview asset ${file} must match reviewed source`);
  }
});


test("deployed preview metadata is present and remains non-transactional", () => {
  assert.equal(tenant.preview.status, "deployed-static-preview");
  assert.match(tenant.preview.publicUrl, /webstart-site\?slug=edu-build-institute-shelton-campuses/);
  assert.equal(tenant.preview.containsApplicationIntake, false);
  assert.equal(tenant.preview.containsStudentAuthentication, false);
  assert.equal(tenant.preview.containsStudentRecords, false);
});

test("the exact deployment artifact is a read-only institutional preview", async () => {
  const artifact = await readFile(new URL("./deployment/edu-build-campus-preview.html", import.meta.url), "utf8");
  assert.match(artifact, /<title>EDU-BUILD INSTITUTE SHELTON CAMPUSES<\/title>/);
  assert.match(artifact, /INSTITUTIONAL PREVIEW/);
  assert.match(artifact, /Applications and student sign-in are not live/);
  assert.doesNotMatch(artifact, /<form\b/i);
  assert.doesNotMatch(artifact, /type=["']password["']/i);
  assert.doesNotMatch(artifact, /type=["']file["']/i);
});


test("EDU-BUILD engine settings preserve institution-specific billing and directory boundaries", () => {
  assert.equal(tenant.membershipEngineSettings.membershipSubscriptionsEnabled, false);
  assert.deepEqual(tenant.membershipEngineSettings.publicListingMemberCategories, ["workplace-partner"]);
  assert.equal(tenant.membershipEngineSettings.publicStudentDirectory, false);
  assert.deepEqual(tenant.membershipEngineSettings.allowedMemberCategories, ["workplace-partner"]);
  assert.deepEqual(tenant.membershipEngineSettings.campusOwnedMemberCategories, ["applicant","student","staff","alumnus"]);
  assert.equal(tenant.membershipEngineSettings.membershipEngineStudentRecordsAllowed, false);
  assert.equal(tenant.integrations.academicSystemStatus, "inactive");
  assert.equal(tenant.deployment.campusIntegrationStatus, "deferred-project-inactive");
});


test("database tenant identity remains pending until institutional admin claim", () => {
  assert.equal(tenant.databaseTenantId, "7089b2d0-be09-4c18-b316-54aefcaf8d83");
  assert.equal(tenant.deployment.provisioningStatus, "tenant-record-created-owner-claim-pending");
  assert.equal(tenant.deployment.productionReady, false);
});


test("membership API is FORTRESS-authenticated and has no direct client database path", async () => {
  const api = await readFile(new URL("../../izakhono-membership-engine/runtime/webstart-membership-api.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../../izakhono-membership-engine/migrations/0004_membership_transactional_api.sql", import.meta.url), "utf8");
  assert.match(api, /auth\.getUser/);
  assert.match(api, /email_confirmed_at/);
  assert.match(api, /membership_execute/);
  assert.match(migration, /SECURITY INVOKER/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.membership_execute.*TO service_role/s);
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.membership_execute.*TO anon/s);
});

test("membership API route is deployed without enabling EDU-BUILD admin access", () => {
  assert.equal(tenant.preview.rendererVersion, 33);
  assert.match(tenant.preview.membershipApiUrl, /membership_api=1/);
  assert.match(tenant.deployment.membershipApiStatus, /verified-institutional-email-claim/);
  assert.equal(tenant.deployment.productionReady, false);
});


test("public workplace directory is wired to the read-only API and never lists students", async () => {
  const html = await readFile(new URL("./preview/index.html", import.meta.url), "utf8");
  const js = await readFile(new URL("./preview/app.js", import.meta.url), "utf8");
  const api = await readFile(new URL("../../izakhono-membership-engine/runtime/webstart-membership-api.ts", import.meta.url), "utf8");
  assert.match(html, /id="directory"/);
  assert.match(html, /id="partner-search"/);
  assert.match(js, /action", "public_listings"/);
  assert.match(js, /membership_api/);
  assert.match(api, /publicStudentDirectory/);
  assert.match(api, /moderation_status/);
});


test("EDU-BUILD admin claim is one-time and tied to its verified institutional mailbox", async () => {
  const api = await readFile(new URL("../../izakhono-membership-engine/runtime/webstart-membership-api.ts", import.meta.url), "utf8");
  const claim = await readFile(new URL("../../izakhono-membership-engine/migrations/0005_membership_institution_admin_claim.sql", import.meta.url), "utf8");
  assert.match(api, /"tenant\.claim"/);
  assert.match(api, /membership_claim_tenant/);
  assert.match(claim, /auth\.users/);
  assert.match(claim, /email_confirmed_at IS NOT NULL/);
  assert.match(claim, /institutionAdminEmail/);
  assert.match(claim, /ownerAssignmentStatus','claimed'/);
  assert.match(claim, /GRANT EXECUTE ON FUNCTION public\.membership_claim_tenant.*TO service_role/s);
  assert.doesNotMatch(claim, /GRANT EXECUTE ON FUNCTION public\.membership_claim_tenant.*TO anon/s);
});

test("institutional admin claim policy is pinned to the public institutional mailbox", () => {
  assert.equal(tenant.membershipEngineSettings.institutionAdminEmail, "info@edubuildshelton.org.za");
  assert.equal(tenant.membershipEngineSettings.adminClaimRequiresVerifiedEmail, true);
  assert.equal(tenant.membershipEngineSettings.adminClaimAllowedOnce, true);
  assert.deepEqual(tenant.membershipEngineSettings.allowedMemberCategories, ["workplace-partner"]);
  assert.deepEqual(tenant.membershipEngineSettings.campusOwnedMemberCategories, ["applicant","student","staff","alumnus"]);
  assert.equal(tenant.membershipEngineSettings.studentDataOwnership, "edu-build-campus-only");
  assert.equal(tenant.membershipEngineSettings.membershipEngineStudentRecordsAllowed, false);
  assert.equal(tenant.membershipEngineSettings.campusSystemStatus, "inactive");
  assert.equal(tenant.preview.rendererVersion, 33);
});


test("membership plans require an explicit tenant-authorized publication step", async () => {
  const api = await readFile(new URL("../../izakhono-membership-engine/runtime/webstart-membership-api.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../../izakhono-membership-engine/migrations/0006_membership_plan_publish.sql", import.meta.url), "utf8");
  assert.match(api, /"plan\.publish"/);
  assert.match(api, /membership_publish_plan/);
  assert.match(migration, /SECURITY INVOKER/);
  assert.match(migration, /membershipSubscriptionsEnabled/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.membership_publish_plan.*TO service_role/s);
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.membership_publish_plan.*TO anon/s);
});


test("deployed preview uses deferred script execution", async () => {
  const artifact = await readFile(new URL("./deployment/edu-build-campus-preview.html", import.meta.url), "utf8");
  assert.match(artifact, /<script defer>/);
});

test("institutional admin console is passwordless and uses session-only token storage", async () => {
  const adminHtml = await readFile(new URL("./deployment/edu-build-admin.html", import.meta.url), "utf8");
  const adminJs = await readFile(new URL("./admin/app.js", import.meta.url), "utf8");
  assert.match(adminHtml, /Institutional.*administrator/s);
  assert.match(adminJs, /auth\/v1\/otp/);
  assert.match(adminJs, /info@edubuildshelton\.org\.za/);
  assert.match(adminJs, /sessionStorage/);
  assert.doesNotMatch(adminJs, /localStorage/);
  assert.doesNotMatch(adminHtml, /type=["']password["']/i);
  assert.match(adminJs, /membership_api=1/);
  assert.match(adminHtml, /partner-public-email/);
  assert.match(adminHtml, /Partner contact name/);
  assert.match(adminHtml, /EDU-BUILD Digital Campus/);
  assert.doesNotMatch(adminHtml, /value="student"/);
  assert.match(adminHtml, /Approved workplace partner register/);
  assert.doesNotMatch(adminHtml, /value="student"/);
  assert.match(adminHtml, /partner-consent-reference/);
  assert.match(adminJs, /consentReference/);
  assert.match(adminJs, /location,contact/);
  const previewJs = await readFile(new URL("./preview/app.js", import.meta.url), "utf8");
  assert.match(previewJs, /mailto:/);
  assert.match(previewJs, /noopener noreferrer/);
});


test("partner self-service is passwordless, tenant-scoped and consent-gated", async () => {
  const api = await readFile(new URL("../../izakhono-membership-engine/runtime/webstart-membership-api.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../../izakhono-membership-engine/migrations/0007_membership_member_self_service.sql", import.meta.url), "utf8");
  const partnerHtml = await readFile(new URL("./deployment/edu-build-partner-portal.html", import.meta.url), "utf8");
  const partnerJs = await readFile(new URL("./partner-portal/app.js", import.meta.url), "utf8");
  assert.match(api, /"member\.claim"/);
  assert.match(api, /"member\.portal"/);
  assert.match(api, /"listing\.create_own"/);
  assert.match(migration, /email_confirmed_at IS NOT NULL/);
  assert.match(migration, /fortress_subject_id/);
  assert.match(migration, /signed consent record reference required/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.membership_claim_member.*TO service_role/s);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.membership_member_portal.*TO service_role/s);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.membership_create_own_listing.*TO service_role/s);
  assert.match(partnerHtml, /Workplace Partner Portal/);
  assert.match(partnerJs, /auth\/v1\/otp/);
  assert.match(partnerJs, /member\.claim/);
  assert.match(partnerJs, /member\.portal/);
  assert.match(partnerJs, /listing\.create_own/);
  assert.match(partnerJs, /sessionStorage/);
  assert.doesNotMatch(partnerJs, /localStorage/);
  assert.doesNotMatch(partnerHtml, /type=["']password["']/i);
});


test("partner portal is wired to the deployed passwordless route and role revocation", async () => {
  const migration = await readFile(new URL("../../izakhono-membership-engine/migrations/0007_membership_member_self_service.sql", import.meta.url), "utf8");
  assert.match(migration, /membership_sync_member_role_trigger/);
  assert.match(migration, /status='revoked'/);
  assert.match(migration, /status='suspended'/);
  assert.equal(tenant.preview.partnerPortalUrl, "https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/webstart-site?slug=edu-build-partner-portal");
  assert.equal(tenant.deployment.partnerPortalStatus, "deployed-awaiting-approved-partner-claim");
});


test("EDU-BUILD public news and events are draft-first and public-only", async () => {
  const api = await readFile(new URL("../../izakhono-membership-engine/runtime/webstart-membership-api.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../../izakhono-membership-engine/migrations/0008_membership_content_events.sql", import.meta.url), "utf8");
  const adminHtml = await readFile(new URL("./deployment/edu-build-admin.html", import.meta.url), "utf8");
  const adminJs = await readFile(new URL("./admin/app.js", import.meta.url), "utf8");
  const previewHtml = await readFile(new URL("./preview/index.html", import.meta.url), "utf8");
  const previewJs = await readFile(new URL("./preview/app.js", import.meta.url), "utf8");
  assert.match(api, /public_content/);
  assert.match(api, /public_events/);
  assert.match(api, /"content.create"/);
  assert.match(api, /"content.publish"/);
  assert.match(api, /"events.create"/);
  assert.match(api, /"events.publish"/);
  assert.match(migration, /status='draft'/);
  assert.match(migration, /access_level='public'/);
  assert.match(migration, /status='published'/);
  assert.match(migration, /eventTicketingEnabled/);
  assert.match(adminHtml, /News and notices/);
  assert.match(adminHtml, /FREE EVENTS ONLY/);
  assert.match(adminJs, /content\.publish/);
  assert.match(adminJs, /events\.publish/);
  assert.match(previewHtml, /id="news-items"/);
  assert.match(previewHtml, /id="event-items"/);
  assert.match(previewJs, /public_content/);
  assert.match(previewJs, /public_events/);
  assert.equal(tenant.membershipEngineSettings.publicContentEnabled, true);
  assert.equal(tenant.membershipEngineSettings.publicEventsEnabled, true);
  assert.equal(tenant.membershipEngineSettings.eventTicketingEnabled, false);
});


test("content and event database functions are service-role-only and publish-gated", async () => {
  const migration = await readFile(new URL("../../izakhono-membership-engine/migrations/0008_membership_content_events.sql", import.meta.url), "utf8");
  assert.match(migration, /DENIED: content administration role required/);
  assert.match(migration, /DENIED: event administration role required/);
  assert.match(migration, /status='published' AND access_level='public'/);
  assert.match(migration, /status='published' AND starts_at>=now\(\)/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.membership_public_content\(uuid\) FROM PUBLIC,anon,authenticated/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.membership_public_content\(uuid\) TO service_role/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.membership_public_events\(uuid\) FROM PUBLIC,anon,authenticated/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.membership_public_events\(uuid\) TO service_role/);
});
