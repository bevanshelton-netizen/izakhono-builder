import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflowPath = ".github/workflows/deploy-registry-production.yml";
const configPath = "registry/wrangler.jsonc";
const migrationPath = "migrations/0032_iro_recovery_status.sql";
const [workflow, configText, migration] = await Promise.all([
  readFile(workflowPath, "utf8"),
  readFile(configPath, "utf8"),
  readFile(migrationPath, "utf8"),
]);

const config = JSON.parse(configText);
assert.equal(config.name, "izakhono-registry", "unexpected Worker name");
assert.ok(config.d1_databases?.some((db) =>
  db.binding === "DB" && db.database_name === "izakhono-builder" &&
  typeof db.database_id === "string" && db.database_id.length > 0
), "Worker D1 binding must match the production registry database");
assert.match(migration, /CREATE TABLE IF NOT EXISTS iro_recovery_status/);

for (const secret of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "REGISTRY_TOKEN"]) {
  assert.ok(workflow.includes(`secrets.${secret}`), `deployment workflow is missing ${secret}`);
}
assert.match(workflow, /workflow_dispatch:/);
assert.match(workflow, /contains\(github\.event\.head_commit\.message, '\[deploy-registry\]'\)/);
assert.match(workflow, /environment:\s*production/);

const orderedSteps = [
  "Verify production credentials",
  "Apply D1 migrations",
  "Configure registry API token digest",
  "Deploy persistent registry worker",
  "Verify public HTTPS health and D1 migration",
  "Verify authenticated control-plane boundary",
];
let previous = -1;
for (const step of orderedSteps) {
  const index = workflow.indexOf(`name: ${step}`);
  assert.ok(index > previous, `deployment step is missing or out of order: ${step}`);
  previous = index;
}
assert.match(workflow, /redirect|curl/);
assert.doesNotMatch(workflow, /echo\s+.*\$\{?\{?\s*secrets\./i);
console.log("IRO production deployment configuration validation: PASS");
