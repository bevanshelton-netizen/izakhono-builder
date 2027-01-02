import assert from "node:assert/strict";
import { mapOwnerApiError } from "./supabase/functions/izakhono-one-api/_shared/error-response.mjs";

const cases = [
  [new SyntaxError("parser detail"), 400, "invalid_json"],
  [new Error("owner_authentication_required"), 401, "owner_authentication_required"],
  [new Error("owner_email_verification_required"), 403, "owner_email_verification_required"],
  [new Error("owner_account_link_requires_existing_owner_credential"), 409, "owner_account_link_required"],
  [new Error("owner_credential_email_mismatch"), 403, "owner_identity_mismatch"],
  [new Error("owner_account_inactive"), 403, "owner_account_inactive"],
  [new Error("Growth admin permission required."), 403, "permission_denied"],
  [new Error("owner_account_recovery_failed"), 503, "owner_recovery_unavailable"]
];
for (const [error, status, code] of cases) {
  const result = mapOwnerApiError(error);
  assert.equal(result.status, status);
  assert.equal(result.code, code);
  assert.ok(result.message);
}
const internal = mapOwnerApiError(new Error("database password=secret raw provider response"));
assert.equal(internal.status, 500);
assert.equal(internal.code, "internal_error");
assert.ok(!internal.message.includes("secret"));
assert.ok(!internal.message.includes("provider"));
assert.deepEqual(mapOwnerApiError("untrusted non-error"), {
  status: 500,
  code: "internal_error",
  message: "The request could not be completed. Try again later."
});
console.log("IZAKHONO ONE safe API error response tests: PASS");
