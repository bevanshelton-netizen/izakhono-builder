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
