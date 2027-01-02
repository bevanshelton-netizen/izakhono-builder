import assert from "node:assert/strict";
import { classifyApiError } from "./supabase/functions/izakhono-one-api/_shared/http-errors.mjs";

const cases = [
  [new SyntaxError("unexpected token"), "request_parse", 400, "INVALID_JSON"],
  [new Error("owner_authentication_required"), "owner_auth", 401, "AUTHENTICATION_REQUIRED"],
  [new Error("Owner token or verified Supabase session required."), "owner_auth", 401, "AUTHENTICATION_REQUIRED"],
  [new Error("Invalid IZAKHONO ONE token."), "owner_auth", 401, "AUTHENTICATION_REQUIRED"],
  [new Error("Growth admin permission required."), "owner_auth", 403, "PERMISSION_REQUIRED"],
  [new Error("owner_email_verification_required"), "owner_auth", 403, "EMAIL_VERIFICATION_REQUIRED"],
  [new Error("owner_account_link_requires_existing_owner_credential"), "owner_auth", 409, "OWNER_LINK_REQUIRED"],
  [new Error("owner_credential_email_mismatch"), "owner_auth", 403, "OWNER_IDENTITY_MISMATCH"],
  [new Error("owner_account_inactive"), "owner_auth", 403, "OWNER_ACCOUNT_INACTIVE"],
  [new Error("owner_account_identity_mismatch"), "owner_auth", 403, "OWNER_IDENTITY_MISMATCH"],
  [new Error("database password leaked"), "database", 500, "INTERNAL_ERROR"],
  [new Error("unexpected"), "request_handler", 500, "INTERNAL_ERROR"],
  [new SyntaxError("not JSON"), "database", 500, "INTERNAL_ERROR"]
];
for (const [error, stage, status, code] of cases) {
  const result = classifyApiError(error, stage);
  assert.equal(result.status, status);
  assert.equal(result.code, code);
  assert.ok(!JSON.stringify(result).includes(error.message));
}
console.log("IZAKHONO ONE HTTP error classification: passed");
