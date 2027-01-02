import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const [
  html, css, js, operationsHtml, operationsCss, operationsJs,
  apiServer, apiFortress, apiAccess, apiAccessTests, apiFortressTests, apiPackage, apiDocker,
  manifestText, serviceWorker, customerHtml, customerJs, partnerHtml, partnerJs, portalCss, brandMark,
  profileText, projectText, schema, supplierSchema, customerSchema, supplierPortalSchema, supplierPortalTests,
  apiContract, authSpec, operationsSpec, supplierSpec, customerSpec, groupSpec
] = await Promise.all([
  read("./index.html"),
  read("./styles.css"),
  read("./app.js"),
  read("./operations.html"),
  read("./operations.css"),
  read("./operations.js"),
  read("./server/server.mjs"),
  read("./server/fortress.mjs"),
  read("./server/access.mjs"),
  read("./server/access.test.mjs"),
  read("./server/fortress.test.mjs"),
  read("./server/package.json"),
  read("./server/Dockerfile"),
  read("./manifest.webmanifest"),
  read("./service-worker.js"),
  read("./customer.html"),
  read("./customer.js"),
  read("./partner.html"),
  read("./partner.js"),
  read("./portal.css"),
  read("./assets/allsport-mark.svg"),
  read("../../products/allsport-tours/site-profile.json"),
  read("../../products/allsport-tours/project.json"),
  read("../../products/allsport-tours/migrations/001_core.sql"),
  read("../../products/allsport-tours/migrations/002_supplier_operations.sql"),
  read("../../products/allsport-tours/migrations/003_customer_group_travel.sql"),
  read("../../products/allsport-tours/migrations/004_supplier_portal_access.sql"),
  read("../../products/allsport-tours/tests/004_supplier_portal_access_acceptance.sql"),
  read("../../products/allsport-tours/API-CONTRACT.md"),
  read("../../products/allsport-tours/AUTHENTICATION-AND-SSO.md"),
  read("../../products/allsport-tours/OPERATIONS-WORKSPACE.md"),
  read("../../products/allsport-tours/SUPPLIER-MANAGEMENT.md"),
  read("../../products/allsport-tours/CUSTOMER-WORKSPACE.md"),
  read("../../products/allsport-tours/GROUP-TRAVEL-GROUPPAY.md")
]);
const profile = JSON.parse(profileText);
const project = JSON.parse(projectText);

assert.match(html, /<html lang="en">/);
assert.match(html, /name="viewport"/);
assert.match(html, /Skip to content/);
assert.match(html, /ALLSPORT TOURS — More Than the Match/);
assert.match(html, /id="collections"/);
assert.match(html, /id="sports"/);
assert.match(html, /id="experience"/);
assert.match(html, /rel="manifest"/);
assert.match(html, /not currently taking bookings or payments/);
assert.match(html, /href="\.\/styles\.css"/);
assert.match(html, /src="\.\/app\.js"/);
assert.match(html, /id="journey-form"/);
assert.match(html, /This preview does not submit or store your details/);
assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com|type="password"|type="email"|passport number|credit card/i);
assert.match(css, /@media\(max-width:720px\)/);
assert.match(css, /prefers-reduced-motion/);
assert.match(js, /aria-expanded/);
assert.match(js, /is-open/);
assert.match(js, /navigator\.clipboard\.writeText/);
assert.match(js, /This is a non-binding planning brief only/);
assert.match(js, /serviceWorker\.register/);
assert.match(serviceWorker, /url\.pathname\.includes\("\/api\/"\)/);
assert.match(serviceWorker, /url\.pathname\.startsWith\("\/auth\/"\)/);
assert.match(serviceWorker, /allsport-public-shell-v1/);
assert.equal(JSON.parse(manifestText).display, "standalone");
assert.match(operationsHtml, /OPERATIONS CENTRE/);
assert.match(operationsHtml, /DESIGN PREVIEW · NO LIVE DATA/);
assert.match(operationsHtml, /Identity integration pending/);
assert.match(operationsHtml, /PAYMENTS DISABLED/);
assert.match(operationsHtml, /customer\.html/);
assert.match(operationsHtml, /partner\.html/);
assert.match(operationsHtml, /data-metric="active_groups"/);
assert.match(operationsHtml, /id="supplier-create-form"/);
assert.match(operationsHtml, /id="supplier-approval-form"/);
assert.match(operationsHtml, /id="supplier-portal-grant-form"/);
assert.match(operationsHtml, /id="supplier-portal-revoke-form"/);
assert.match(operationsHtml, /id="package-gate-form"/);
assert.match(operationsHtml, /id="package-release-form"/);
assert.match(operationsHtml, /id="package-withdraw-form"/);
assert.match(operationsCss, /@media\(max-width:760px\)/);
assert.match(operationsJs, /IntersectionObserver/);
assert.match(operationsJs, /api\/v1\/ops\/overview/);
assert.match(operationsJs, /api\/v1\/ops\/approvals/);
assert.match(operationsJs, /package-withdraw-form/);
assert.match(operationsJs, /__Host-izakhono_csrf/);
assert.match(operationsJs, /api\/v1\/ops\/supplier-portal-access/);
assert.match(operationsJs, /api\/v1\/ops\/approvals/);
assert.match(customerHtml, /Customer access will open after IZAKHONO FORTRESS identity/);
assert.match(customerHtml, /passport, visa, insurance/);
assert.match(customerHtml, /customer-live-workspace/);
assert.match(customerJs, /api\/v1\/customer\/bookings/);
assert.match(customerJs, /api\/v1\/groups\//);
assert.match(customerJs, /View traveller readiness/);
assert.match(partnerHtml, /does not create a supplier account or appoint a partner/);
assert.match(partnerHtml, /supplier-live-workspace/);
assert.match(partnerJs, /api\/v1\/supplier\/quote-responses/);
assert.match(partnerJs, /__Host-izakhono_csrf/);
assert.match(portalCss, /@media\(max-width:700px\)/);
assert.match(brandMark, /<svg/);
assert.match(apiServer, /\/api\/v1\/ops\/overview/);
assert.match(apiServer, /supplier\.prospect\.created/);
assert.match(apiServer, /supplier\.scope\.approved/);
assert.match(apiServer, /package\.released\.bookable/);
assert.match(apiServer, /assertGateReviewer/);
assert.match(apiServer, /package\.withdrawn\.for_review/);
assert.match(apiServer, /customerEnquiries/);
assert.match(apiServer, /groupContributions/);
assert.match(apiServer, /requireSupplierPrincipal/);
assert.match(apiServer, /submitSupplierQuoteResponse/);
assert.match(apiServer, /grantSupplierPortalAccess/);
assert.match(apiServer, /listAllSupplierPortalAccess/);
assert.match(apiServer, /supplier\.portal_access\.revoked/);
assert.match(apiServer, /supplier\.quote_response\.submitted/);
assert.match(apiServer, /customerReadiness/);
assert.match(apiServer, /owner_approval/);
assert.match(apiServer, /assertCsrf/);
assert.match(apiFortress, /fortress_identity_unavailable/);
assert.match(apiFortress, /fortress_tenant_mismatch/);
assert.match(apiFortress, /FORTRESS_INTEGRATION_ACCEPTED/);
assert.match(apiFortress, /FORTRESS_MFA_ENFORCED/);
assert.match(apiFortress, /endsWith\("\.izakhono\.internal"\)/);
assert.match(apiAccess, /OWNER:new Set\(\["\*"\]\)/);
assert.match(apiAccessTests, /operations administrator cannot grant itself owner authority/);
assert.match(apiAccessTests, /package release gates have separated reviewer authority/);
assert.match(apiFortressTests, /FORTRESS tenant mismatch is denied/);
assert.match(apiFortressTests, /MFA are explicitly accepted/);
assert.equal(JSON.parse(apiPackage).dependencies.pg, "8.16.3");
assert.match(apiDocker, /USER node/);
assert.deepEqual(profile.collections, ["Discovery", "Comfort", "Premium", "Luxury", "Bespoke"]);
for (const sport of ["Football","Rugby","Cricket","Tennis","Motorsport","Athletics","Swimming","Basketball","Netball","Golf","Hockey","Cycling","Volleyball","Combat sports","Badminton"]) assert.ok(profile.sports.includes(sport));
assert.match(html, /data-sport="Volleyball"/);
assert.match(html, /data-sport="Combat sports"/);
assert.match(html, /data-sport="Badminton"/);
assert.equal(profile.launch_state, "PRE_LAUNCH_PREVIEW");
assert.equal(project.runtime.target, "IZAKHONO HOST");
assert.equal(project.runtime.logical_software_identity, "NODE01");
assert.equal(project.services.payments.enabled, false);
assert.equal(project.commercial_guardrails.customer_payments, "DISABLED");
assert.equal(project.commercial_guardrails.bookable_inventory, "DISABLED_UNTIL_ALL_GATES_PASS");
assert.deepEqual(project.external_dependencies, []);
assert.match(schema, /CREATE TABLE package_release_gates/);
assert.match(schema, /allsport_assert_package_bookable/);
assert.match(schema, /allsport_protect_bookable_gates/);
assert.match(schema, /role_key = 'OWNER'/);
assert.match(schema, /provider text NOT NULL DEFAULT 'IKHOKHA'/);
assert.match(schema, /encrypted boolean NOT NULL DEFAULT true CHECK \(encrypted = true\)/);
assert.match(apiContract, /Contract state:\*\* design baseline/);
assert.match(apiContract, /Payment routes — disabled until acceptance/);
assert.match(authSpec, /same-origin IZAKHONO EDGE route/);
assert.match(authSpec, /FORTRESS_MFA_ENFORCED=true/);
assert.match(authSpec, /does not implement MFA enforcement/);
assert.match(supplierSchema, /CREATE TABLE supplier_quote_requests/);
assert.match(supplierSchema, /CREATE TABLE supplier_rate_cards/);
assert.match(supplierSchema, /allsport_validate_supplier_transition/);
assert.match(supplierSchema, /supplier_approval_owner_guard/);
assert.match(supplierSchema, /lifecycle_change_reason/);
assert.match(operationsSpec, /application role, organisation\/record scope/);
assert.match(operationsSpec, /ten release gates/);
assert.match(operationsSpec, /written ticket\/hospitality rights/);
assert.match(supplierSpec, /Supplier appointment never means/);
assert.match(customerSchema, /CREATE TABLE customer_consents/);
assert.match(customerSchema, /CREATE TABLE group_invitations/);
assert.match(customerSchema, /CREATE TABLE travel_schedule_funding/);
assert.match(customerSchema, /allsport_validate_group_contribution/);
assert.match(customerSchema, /allsport_validate_group_invitation_acceptance/);
assert.match(supplierPortalSchema, /CREATE TABLE supplier_principal_access/);
assert.match(supplierPortalSchema, /allsport_validate_supplier_portal_grant/);
assert.match(supplierPortalSchema, /allsport_validate_supplier_contact_principal/);
assert.match(supplierPortalSchema, /supplier_portal_grant_guard/);
assert.match(supplierPortalSchema, /supplier_portal_access_unbind_contact/);
assert.match(supplierPortalTests, /Expected non-owner supplier portal grant to be rejected/);
assert.match(customerSpec, /FORTRESS login/);
assert.match(customerSpec, /cross-customer/);
assert.match(groupSpec, /Customer contributions are trip-specific liabilities/);
assert.match(groupSpec, /payment collection is disabled/);

console.log("ALLSPORT TOURS premium experience, PWA, API and source checks passed.");
