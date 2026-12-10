import test from "node:test";
import assert from "node:assert/strict";
import { classifyOneApiError } from "../_shared/owner-auth.mjs";

test("invalid and missing owner credentials return 401", () => {
  for (const message of [
    "owner_authentication_required",
    "Owner token or verified Supabase session required.",
    "Invalid IZAKHONO ONE token."
  ]) {
    assert.deepEqual(classifyOneApiError(new Error(message)), {
      status: 401,
      error: "authentication_required"
    });
  }
});

test("unverified or mismatched owner identity returns 403", () => {
  for (const message of [
    "owner_email_verification_required",
    "owner_credential_email_mismatch",
    "owner_account_inactive",
    "owner_account_identity_mismatch"
  ]) {
    assert.deepEqual(classifyOneApiError(new Error(message)), {
      status: 403,
      error: "owner_access_denied"
    });
  }
});


test("first owner account link preserves the claim-form code and returns 409", () => {
  assert.deepEqual(classifyOneApiError(new Error("owner_account_link_requires_existing_owner_credential")), {
    status: 409,
    error: "owner_account_link_requires_existing_owner_credential"
  });
});

test("database and network failures return a generic 503", () => {
  const databaseError = new Error("database_request_failed");
  databaseError.code = "database_request_failed";
  assert.deepEqual(classifyOneApiError(databaseError), {
    status: 503,
    error: "service_temporarily_unavailable"
  });
  assert.equal(classifyOneApiError(new TypeError("network details")).status, 503);
});

test("malformed JSON returns 400", () => {
  assert.deepEqual(classifyOneApiError(new SyntaxError("private parser detail")), {
    status: 400,
    error: "invalid_json"
  });
});

test("unexpected errors return generic 500 without leaking details", () => {
  assert.deepEqual(classifyOneApiError(new Error("sensitive database response")), {
    status: 500,
    error: "internal_server_error"
  });
});

test("owner recovery infrastructure failure returns 503", () => {
  assert.deepEqual(classifyOneApiError(new Error("owner_account_recovery_failed")), {
    status: 503,
    error: "owner_recovery_unavailable"
  });
});
