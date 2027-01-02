// Explicit .mts extension keeps this test in native ESM mode on Node 22.
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createApplicationBlueprint } = require("./application-factory.ts") as typeof import("./application-factory.js");
const { compileApplicationBlueprint, compileDatabaseMigration } = require("./application-artifacts.ts") as typeof import("./application-artifacts.js");

const blueprint = createApplicationBlueprint({
  applicationId: "storefront-01",
  tenantId: "tenant-storefront-01",
  kind: "commerce",
  name: "Shelton <Store>",
  brief: "A secure storefront with product catalogue and checkout.",
});
const artifacts = compileApplicationBlueprint(blueprint);
assert.equal(artifacts.schema, "izakhono.application-artifacts/v1");
assert.equal(artifacts.status, "preview_scaffold");
assert.ok(artifacts.files["application.json"]);
assert.ok(artifacts.files["routes.json"]);
assert.ok(artifacts.files["data-model.json"]);
assert.ok(artifacts.files["database/schema-manifest.json"]);
assert.ok(artifacts.files["database/migrations/0001_initial.sql"].includes('"tenant_id" TEXT NOT NULL'));
assert.ok(artifacts.files["database/migrations/0001_initial.sql"].includes('CREATE TABLE IF NOT EXISTS "app_storefront_01_product"'));
assert.ok(compileDatabaseMigration(blueprint).includes('"tenant_id" TEXT NOT NULL'));
assert.ok(artifacts.files["access-control.json"]);
assert.ok(artifacts.files["workflows.json"]);
assert.ok(artifacts.files["platform-requirements.json"]);
assert.ok(artifacts.files["preview/index.html"]);
assert.ok(artifacts.files["preview/pages/storefront.html"]);
assert.ok(artifacts.files["preview/index.html"].includes("Shelton &lt;Store&gt;"));
assert.ok(artifacts.files["preview/index.html"].includes('href="#storefront"'));
assert.ok(artifacts.files["preview/index.html"].includes('id="storefront"'));
assert.ok(artifacts.files["preview/pages/storefront.html"].includes('href="./storefront.html"'));
assert.ok(!artifacts.files["preview/index.html"].includes("<Store>"));
assert.ok(artifacts.warnings.some(item => item.includes("not active")));
const tampered = { ...blueprint, security: { ...blueprint.security, tenantIsolation: false as true } };
assert.throws(() => compileApplicationBlueprint(tampered), /validation failed/);
console.log("IZAKHONO Application Artifact Compiler: all tests passed.");
