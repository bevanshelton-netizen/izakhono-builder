import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import {
  applicationBlueprintFileName,
  createApplicationBlueprint,
  inferApplicationKindFromBrief,
  inferPlatformFeatures,
  validateApplicationBlueprint,
} = createRequire(import.meta.url)("./application-factory.ts") as typeof import("./application-factory.js");

assert.equal(inferApplicationKindFromBrief("A multi-vendor marketplace for local sellers"), "marketplace");
assert.equal(inferApplicationKindFromBrief("An online store with checkout"), "commerce");
assert.equal(inferApplicationKindFromBrief("A learner portal for courses and enrolment"), "education");
assert.equal(inferApplicationKindFromBrief("An Android mobile app for field teams"), "mobile-app");
assert.equal(inferApplicationKindFromBrief("An enterprise ERP for a large organisation"), "enterprise");
assert.equal(inferApplicationKindFromBrief("A brochure and contact website", "website"), "website");
assert.equal(inferApplicationKindFromBrief("A CRM for a small company"), "business-system");

const school = createApplicationBlueprint({
  applicationId: "school-portal",
  tenantId: "tenant-school-01",
  kind: "education",
  name: "School Portal",
  brief: "A school portal for courses, learner enrolment and progress.",
});
assert.equal(school.schema, "izakhono.application-blueprint/v1");
assert.equal(school.status, "draft_blueprint");
assert.ok(school.pages.some(item => item.route === "/app/courses"));
assert.ok(school.entities.some(item => item.name === "Enrolment"));
assert.ok(school.workflows.some(item => item.id === "course-enrolment"));
assert.ok(school.entities.every(item => item.tenantScoped));
assert.equal(school.security.tenantIsolation, true);
assert.deepEqual(validateApplicationBlueprint(school), []);

const shop = createApplicationBlueprint({
  applicationId: "shop-01",
  tenantId: "tenant-shop-01",
  kind: "commerce",
  name: "My Shop",
  brief: "An online store selling products with checkout and order tracking.",
});
assert.ok(shop.platformFeatures.includes("payments"));
assert.ok(shop.workflows.find(item => item.id === "order-checkout")?.approvalRequired);
assert.ok(shop.acceptanceCriteria.some(item => item.includes("verified server-side gateway event")));

const aiCrmFeatures = inferPlatformFeatures("business-system", "Build a CRM with an AI assistant, search and notifications");
assert.ok(aiCrmFeatures.includes("ai-runtime"));
assert.ok(aiCrmFeatures.includes("search"));
assert.ok(aiCrmFeatures.includes("notifications"));

const broken = { ...school, pages: [...school.pages, { ...school.pages[0] }] };
assert.ok(validateApplicationBlueprint(broken).some(item => item.includes("Duplicate route")));
const unsafeField = {
  ...school,
  entities: school.entities.map((item, index) => index === 0
    ? { ...item, fields: [...item.fields, { name: "bad-name", type: "string" as const, required: false }] }
    : item),
};
assert.ok(validateApplicationBlueprint(unsafeField).some(item => item.includes("safe SQL identifier")));
const duplicateSqlColumn = {
  ...school,
  entities: school.entities.map((item, index) => index === 0
    ? { ...item, fields: [...item.fields, { name: "created_at", type: "date" as const, required: false }] }
    : item),
};
assert.ok(validateApplicationBlueprint(duplicateSqlColumn).some(item => item.includes("Duplicate database column")));

assert.match(applicationBlueprintFileName("SheltonAir Freight & Cargo"), /^application-sheltonair-freight-cargo\.blueprint\.json$/);
assert.throws(() => createApplicationBlueprint({
  applicationId: " ",
  tenantId: "tenant",
  kind: "website",
  name: "Website",
  brief: "A website",
}), /required/);

console.log("IZAKHONO Application Factory: all tests passed.");
