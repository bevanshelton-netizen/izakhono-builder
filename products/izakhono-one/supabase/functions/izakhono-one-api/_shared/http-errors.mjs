const SAFE_ERRORS = new Map([
  ["owner_authentication_required", { status: 401, code: "AUTHENTICATION_REQUIRED", message: "A valid owner session is required." }],
  ["Owner token or verified Supabase session required.", { status: 401, code: "AUTHENTICATION_REQUIRED", message: "A valid owner session is required." }],
  ["Invalid IZAKHONO ONE token.", { status: 401, code: "AUTHENTICATION_REQUIRED", message: "A valid owner session is required." }],
  ["Growth admin permission required.", { status: 403, code: "PERMISSION_REQUIRED", message: "You do not have permission to perform this action." }],
  ["owner_email_verification_required", { status: 403, code: "EMAIL_VERIFICATION_REQUIRED", message: "Verify the owner email address before continuing." }],
  ["owner_account_link_requires_existing_owner_credential", { status: 409, code: "OWNER_LINK_REQUIRED", message: "The existing owner credential is required to link this account." }],
  ["owner_credential_email_mismatch", { status: 403, code: "OWNER_IDENTITY_MISMATCH", message: "The verified email does not match the existing owner account." }],
  ["owner_account_inactive", { status: 403, code: "OWNER_ACCOUNT_INACTIVE", message: "This owner account is not active." }],
  ["owner_account_identity_mismatch", { status: 403, code: "OWNER_IDENTITY_MISMATCH", message: "The verified identity does not match this owner account." }]
]);

export function classifyApiError(error, stage = "request_handler") {
  if (stage === "request_parse" && error instanceof SyntaxError) {
    return { status: 400, code: "INVALID_JSON", message: "The request body must contain valid JSON." };
  }
  const known = SAFE_ERRORS.get(String(error?.message || ""));
  if (known) return known;
  return { status: 500, code: "INTERNAL_ERROR", message: "The request could not be completed. Please try again." };
}
