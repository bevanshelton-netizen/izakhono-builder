const DEFINITIONS = Object.freeze({
  owner_authentication_required: { status: 401 },
  forbidden: { status: 403 },
  not_found: { status: 404 },
  invalid_input: { status: 400 },
  provider_configuration_missing: { status: 409 },
  provider_unavailable: { status: 502 },
  owner_email_verification_required: { status: 403 },
  owner_account_link_requires_existing_owner_credential: { status: 409 },
  owner_credential_email_mismatch: { status: 403 },
  owner_account_recovery_failed: { status: 503 },
  owner_account_inactive: { status: 403 },
  owner_account_identity_mismatch: { status: 403 },
  backend_unavailable: { status: 503 },
  invalid_request: { status: 400 }
});

export class ApiError extends Error {
  constructor(code) {
    const definition = DEFINITIONS[code];
    if (!definition) throw new TypeError("Unknown public API error code.");
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = definition.status;
  }
}

export function toHttpError(error) {
  if (error instanceof ApiError) {
    return { status: error.status, body: { error: error.code } };
  }
  if (error instanceof SyntaxError) {
    return { status: 400, body: { error: "invalid_request" } };
  }
  // Never echo provider/database messages, tokens, SQL or stack traces to clients.
  return { status: 500, body: { error: "internal_error" } };
}
