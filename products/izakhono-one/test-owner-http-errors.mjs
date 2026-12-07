import assert from "node:assert/strict";
import { ApiError, toHttpError } from "../../supabase/functions/izakhono-one-api/_shared/http-errors.mjs";
import { readFile as readText } from "node:fs/promises";

const apiSource = await readText(new URL("../../supabase/functions/izakhono-one-api/index.ts", import.meta.url), "utf8");

const cases = [
  ["owner_authentication_required", 401],
  ["forbidden", 403],
  ["not_found", 404],
  ["invalid_input", 400],
  ["provider_configuration_missing", 409],
  ["provider_unavailable", 502],
  ["owner_email_verification_required", 403],
  ["owner_account_link_requires_existing_owner_credential", 409],
  ["owner_credential_email_mismatch", 403],
  ["owner_account_recovery_failed", 503],
  ["owner_account_inactive", 403],
  ["owner_account_identity_mismatch", 403],
  ["backend_unavailable", 503],
  ["invalid_request", 400]
];

for (const [code, status] of cases) {
  const result = toHttpError(new ApiError(code));
  assert.equal(result.status, status, code);
  assert.equal(result.body.error, code);
}
assert.deepEqual(toHttpError(new SyntaxError("bad JSON")), {
  status: 400,
  body: { error: "invalid_request" }
});
const internal = toHttpError(new Error("postgres password=must-never-leak"));
assert.equal(internal.status, 500);
assert.deepEqual(internal.body, { error: "internal_error" });
assert.throws(() => new ApiError("arbitrary-provider-message"), TypeError);
assert.ok(apiSource.includes("const mapped=toHttpError(e);return json(mapped.body,mapped.status)"));
assert.ok(apiSource.includes("catch{throw new ApiError(\"backend_unavailable\")}"));
assert.ok(!apiSource.includes("e?.message||\"Request failed.\""), "provider errors must not be echoed to clients");

console.log("IZAKHONO ONE typed HTTP error mapping tests: PASS");
