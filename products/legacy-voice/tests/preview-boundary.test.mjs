import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../");
const read = (path) => readFile(resolve(root, path), "utf8");

const [studio, schema, api, operations] = await Promise.all([
  read("products/legacy-voice/member-studio/index.html"),
  read("products/legacy-voice/backend/SCHEMA-DRAFT.sql"),
  read("products/legacy-voice/backend/SERVER-API-CONTRACT-V1.md"),
  read("products/legacy-voice/backend/RELEASE-GATES-AND-OPERATIONS.md"),
]);

const checks = [
  ["member studio is non-indexable", /name="robots" content="noindex,nofollow,noarchive"/i.test(studio)],
  ["preview contains clear non-operational disclosures", /not connected/i.test(studio) && /sample content/i.test(studio)],
  ["preview does not contain a form submission surface", !/<form\b/i.test(studio)],
  ["preview does not access camera or microphone", !/getUserMedia|MediaRecorder|navigator\.mediaDevices/i.test(studio)],
  ["preview does not call backend/network APIs", !/\bfetch\s*\(|XMLHttpRequest|WebSocket/i.test(studio)],
  ["preview does not persist browser data", !/localStorage|sessionStorage|indexedDB/i.test(studio)],
  ["preview does not contain service-role credentials", !/SUPABASE_SERVICE_ROLE_KEY|service_role/i.test(studio)],
  ["database uses a dedicated private schema", /create schema if not exists legacy_voice/i.test(schema) && /revoke all on schema legacy_voice from public, anon, authenticated/i.test(schema)],
  ["database enables RLS for all application tables", /alter table legacy_voice\.%I enable row level security/i.test(schema)],
  ["database denies direct client table access", /revoke all on table legacy_voice\.%I from public, anon, authenticated/i.test(schema)],
  ["database does not define client-facing policies", !/create policy\s+/i.test(schema)],
  ["database does not create tables in public schema", !/create\s+table\s+public\./i.test(schema)],
  ["API contract requires verified server-side identity", /verify.*access token|verified.*subject claim/i.test(api)],
  ["operations runbook defines pre-launch acceptance tests", /pre-launch acceptance suite/i.test(operations)],
];

let failed = 0;
for (const [name, passed] of checks) {
  console.log(`${passed ? "PASS" : "FAIL"} — ${name}`);
  if (!passed) failed += 1;
}
console.log(`\n${checks.length - failed}/${checks.length} preview boundary checks passed.`);
if (failed) process.exitCode = 1;
