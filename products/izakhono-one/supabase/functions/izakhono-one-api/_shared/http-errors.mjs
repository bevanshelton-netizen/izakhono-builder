const responses = new Map([
  ["owner_authentication_required", { status: 401, code: "authentication_required", message: "Authentication is required." }],
  ["Owner token or verified Supabase session required.", { status: 401, code: "authentication_required", message: "Authentication is required." }],
  ["Invalid IZAKHONO ONE token.", { status: 401, code: "authentication_required", message: "Authentication is required." }],
  ["owner_email_verification_required", { status: 403, code: "email_verification_required", message: "Verify your email address before continuing." }],
  ["owner_account_link_requires_existing_owner_credential", { status: 409, code: "owner_account_link_required", message: "Account linking requires the existing owner credential." }],
  ["owner_credential_email_mismatch", { status: 403, code: "owner_identity_mismatch", message: "This account cannot be accessed with the signed-in identity." }],
  ["owner_account_identity_mismatch", { status: 403, code: "owner_identity_mismatch", message: "This account cannot be accessed with the signed-in identity." }],
  ["owner_account_inactive", { status: 403, code: "owner_account_inactive", message: "This owner account is not active." }],
  ["Growth admin permission required.", { status: 403, code: "permission_denied", message: "You do not have permission to perform this action." }]
]);

export function classifyApiError(error) {
  if (error instanceof SyntaxError) {
    return { status: 400, code: "invalid_json", message: "Request body must be valid JSON." };
  }

  const detail = typeof error?.message === "string" ? error.message.trim() : "";
  if (detail === "owner_account_recovery_failed") {
    return { status: 500, code: "owner_account_recovery_failed", message: "The owner account could not be linked. Please try again later." };
  }

  const known = responses.get(detail);
  if (known) return known;

  return { status: 500, code: "internal_error", message: "The request could not be completed. Please try again later." };
}
