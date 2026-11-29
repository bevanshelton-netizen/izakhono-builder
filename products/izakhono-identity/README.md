# IZAKHONO Administrator Passkey Core

This package contains the first implementation slice for owner/admin passkey enrollment, authentication, FORTRESS authorization, bounded HttpOnly session issuance, credential counter updates, and credential revocation.

## Security boundary

The core does not implement WebAuthn cryptographic parsing itself. A production integration MUST provide an audited WebAuthnVerifier adapter that validates the complete WebAuthn registration/assertion response, including CBOR/authenticator data, client data type, challenge, exact origin, RP ID hash, credential public-key signature, user-presence/user-verification flags, and authenticator counter semantics. The core passes exact expected origin and RP ID and independently requires verified and userVerified results.

ChallengeStore.consume MUST be atomic and single-use. Credential and session stores MUST be durable, transaction-safe IZAKHONO-owned stores. AdminSessionStore stores only a SHA-256 token hash. A runtime adapter must additionally enforce CSRF protection for cookie-authenticated mutations, idle expiry, logout/session revocation, session rotation, and session invalidation on account/role/device changes.

The current test uses a fake verifier and in-memory stores. It verifies orchestration behavior only; it is not an end-to-end WebAuthn or production security test. No endpoint, database migration, UI, Android device enrollment, or deployment is included yet.

## Validate

`npx --yes tsx@4.20.3 products/izakhono-identity/src/admin-passkeys.test.ts`
