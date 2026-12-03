# IZAKHONO Administrator Passkey Core

This package contains the first implementation slice for owner/admin passkey enrollment, authentication, FORTRESS authorization, bounded HttpOnly session issuance, credential counter updates, and credential revocation.

## Implemented components

- `admin-passkeys.ts`: orchestration, owner-role gates, one-time challenges, FORTRESS policy port, credential lifecycle and bounded session cookie issuance.
- `simplewebauthn-verifier.ts`: cryptographic WebAuthn registration and assertion verification using pinned `@simplewebauthn/server@14.1.0`; user verification is required.
- `createAdminRegistrationOptions()`: platform authenticator, resident credential, required user verification, and supported ES256/RS256 algorithms.
- `createAdminAuthenticationOptions()`: discoverable credential authentication without disclosing an administrator credential list.
- `d1-passkey-stores.ts`: D1-backed challenge, credential, principal and session persistence adapters, including atomic challenge consumption and idle/absolute expiry checks.
- `admin-session.ts`: hashed-cookie session resolution, duplicate-cookie rejection, idle timeout, logout/revocation and secure cookie clearing.
- `migrations/0001_admin_passkeys.sql`: IZAKHONO administrator principal, challenge, credential and session schema.

## Security boundary

The cryptographic adapter delegates CBOR, authenticator-data, RP ID hash, client-data, signature, origin and challenge verification to SimpleWebAuthn. The stored random hex challenge is converted to the WebAuthn base64url challenge representation using the library helper. User verification is required at registration and authentication.

The D1 challenge consumer uses one `DELETE ... RETURNING` statement for atomic single-use consumption. The credential store persists public keys as binary data and credential counters; the session store persists only SHA-256 token hashes. The principal directory reads administrator status and roles from the IZAKHONO identity schema.

The D1 adapter includes session lookup with a 30-minute default idle cutoff and the configured absolute expiry, plus logout revocation and a clearing cookie. These methods are not yet exposed through a runtime HTTP route. The D1 adapter is an implementation component, not yet connected to a deployed IZAKHONO-owned identity database. The FORTRESS policy interface is still an injected port and must be bound to the actual FORTRESS decision/audit service before production use. The migration has not been applied to any database. No runtime HTTP endpoints, CSRF middleware, session rotation routes, step-up enforcement, Android end-to-end tests, or production deployment are included.

## Validation

The orchestration test currently uses a fake verifier and in-memory stores; it is not proof of cryptographic WebAuthn security. The GitHub Actions workflow typechecks the SimpleWebAuthn adapter and D1 stores and runs the orchestration tests. A green CI run, migration execution, real D1 integration tests, security review and Android device test are still required for acceptance.

Apply the SQL migration only to the designated IZAKHONO identity database after review and approval.

## Android PWA shell

The public app shell now includes an installable-web-app baseline: `public/manifest.webmanifest`, the navy/gold/blue `public/icons/izakhono-ai.svg`, `public/pwa-install.js`, and `public/service-worker.js`. The service worker caches only the explicit app shell and does not intercept API routes. The install prompt is available only when the browser exposes the native install event; otherwise the UI explains the Android browser-menu installation path. This is a committed source change, not proof of a deployed or installed phone app. HTTPS deployment and Android device acceptance remain required.

## Runtime HTTP integration

The current Builder Worker entrypoint `src/sovereign.ts` now routes the following same-origin endpoints through the IZAKHONO identity service:

- `POST /api/admin/passkeys/enrollment/options` — bootstrap enrollment after existing owner verification
- `POST /api/admin/passkeys/enrollment/verify` — verify and persist the platform credential
- `POST /api/admin/passkeys/authentication/options` — create a discoverable passkey challenge
- `POST /api/admin/passkeys/authentication/verify` — verify the assertion and issue the HttpOnly session cookie
- `GET /api/admin/session` and `POST /api/admin/session/logout` — resolve and revoke the owner session
- `GET /api/admin/passkeys` — inspect enrolled credentials without exposing public-key material\n- `POST /api/admin/passkeys/:id/revoke/options` and `POST /api/admin/passkeys/:id/revoke` — action-bound, fresh WebAuthn step-up before device revocation

Cookie-authenticated requests are revalidated against the D1 session store and the FORTRESS `admin:access` permission before an internal-only owner marker is added. The Worker strips any client-supplied copy of that marker. Existing owner guards accept the marker only after this server-side check.

FORTRESS integration resolves a separate `fortress_security_principals` record, calls the existing `products/fortress-security/src/access-control.ts` policy with distinct owner-only permissions for login, session access, enrollment, step-up and revocation, and writes decisions/events to `fortress_security_audit_events`. The migration installs database triggers that reject audit UPDATE/DELETE. Policy/audit failures deny access. Authentication, enrollment and step-up endpoints use persistent one-minute rate-limit buckets keyed by a SHA-256 hash of the connecting IP. The FORTRESS principal and audit tables currently share the designated identity D1 database; independent FORTRESS service/database isolation remains a later hardening step.

### Runtime configuration and release gate

Set the exact public administrator origin in `ADMIN_ORIGIN` (for example, the actual deployed HTTPS admin hostname), its registered parent relying-party domain in `ADMIN_RP_ID`, and the FORTRESS tenant identifier in `FORTRESS_TENANT_ID` (defaults to `izakhono`). Do not use preview, workers.dev, localhost, or a temporary host for production passkey enrollment. Keep the existing owner secret configured for the initial trusted-device bootstrap and emergency recovery until a separately reviewed recovery policy replaces it.

Apply root migration `migrations/0032_admin_passkeys_fortress_audit.sql` only after a verified database backup and explicit release approval. It has been committed to source but has not been applied to the remote D1 database. Configure the two public origin variables in the target runtime before enabling the routes.

The browser now exposes **Sign in with passkey**, **Register this device**, and **Sign out** controls. Device registration still requires the existing owner credential as a first-factor bootstrap; later sign-in uses the platform passkey and the phone's system verification UI. No biometric or device PIN is sent to IZAKHONO.
