const CLIENT_ERRORS = new Map([
  ["owner_authentication_required", { status: 401, code: "owner_authentication_required", message: "A valid owner session is required." }],
  ["Owner token or verified Supabase session required.", { status: 401, code: "owner_authentication_required", message: "A valid owner session is required." }],
  ["Invalid IZAKHONO ONE token.", { status: 401, code: "owner_authentication_required", message: "A valid owner session is required." }],
  ["owner_email_verification_required", { status: 403, code: "owner_email_verification_required", message: "Verify the registered owner email before continuing." }],
  ["owner_account_link_requires_existing_owner_credential", { status: 409, code: "owner_account_link_required", message: "Complete the secure existing-owner account-linking step." }],
  ["owner_credential_email_mismatch", { status: 403, code: "owner_identity_mismatch", message: "The verified identity does not match the existing owner account." }],
  ["owner_account_inactive", { status: 403, code: "owner_account_inactive", message: "This owner account is not active." }],
  ["owner_account_identity_mismatch", { status: 403, code: "owner_identity_mismatch", message: "The verified identity does not match the owner account." }],
  ["Growth admin permission required.", { status: 403, code: "permission_denied", message: "This action requires additional owner permission." }],
  ["owner_account_recovery_failed", { status: 503, code: "owner_recovery_unavailable", message: "Owner account recovery is temporarily unavailable." }]
]);

export function mapOwnerApiError(error) {
  if (error instanceof SyntaxError) {
    return { status: 400, code: "invalid_json", message: "The request body must contain valid JSON." };
  }
  const key = error instanceof Error ? error.message : "";
  const known = CLIENT_ERRORS.get(key);
  if (known) return { ...known };
  return {
    status: 500,
    code: "internal_error",
    message: "The request could not be completed. Try again later."
  };
}
