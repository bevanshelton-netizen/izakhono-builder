import assert from "node:assert/strict";
import { classifyApiError } from "./supabase/functions/izakhono-one-api/_shared/http-errors.mjs";

const cases = [
  [new SyntaxError("Unexpected token"), 400, "invalid_json"],
  [new Error("owner_authentication_required"), 401, "authentication_required"],
  [new Error("Owner token or verified Supabase session required."), 401, "authentication_required"],
  [new Error("Invalid IZAKHONO ONE token."), 401, "authentication_required"],
  [new Error("owner_email_verification_required"), 403, "email_verification_required"],
  [new Error("owner_account_link_requires_existing_owner_credential"), 409, "owner_account_link_required"],
  [new Error("owner_credential_email_mismatch"), 403, "owner_identity_mismatch"],
  [new Error("owner_account_identity_mismatch"), 403, "owner_identity_mismatch"],
  [new Error("owner_account_inactive"), 403, "owner_account_inactive"],
  [new Error("Growth admin permission required."), 403, "permission_denied"],
  [new Error("owner_account_recovery_failed"), 500, "owner_account_recovery_failed"],
  [new Error("database connection refused"), 500, "internal_error"],
  [new TypeError("unexpected internal detail"), 500, "internal_error"]
];

for (const [error, status, code] of cases) {
  const result = classifyApiError(error);
  assert.equal(result.status, status, String(error));
  assert.equal(result.code, code, String(error));
  assert.ok(result.message);
  if (status >= 500) assert.ok(!result.message.includes(error.message), "internal details must not be exposed");
}

console.log("IZAKHONO ONE HTTP error classification tests: PASS");
