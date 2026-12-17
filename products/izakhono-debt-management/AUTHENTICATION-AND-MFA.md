# IZAKHONO DEBT OS — Authentication and MFA implementation contract

**Status: design and policy boundary only. No authentication provider, login endpoint, session issuer or MFA enrollment flow is deployed by this change.**

## Decision

Build a debt-product-owned authentication adapter backed by durable PostgreSQL storage and the IZAKHONO-owned runtime. The current izakhono-identity identity map is in-memory only and does not issue verifiable sessions or implement MFA. The inspected FORTRESS Identity worker has durable principals and refresh sessions, but no TOTP enrollment/verification or recovery-code workflow, and is built around a D1-specific runtime contract. Neither is a drop-in debt authentication provider.

## Required components

1. **Credential store**
   - Canonical unique login address and opaque subject ID.
   - Argon2id with a vetted maintained implementation and per-user random salt. Benchmark parameters on the owned runtime. If Argon2id is unavailable, stop and select a reviewed alternative; never silently substitute a fast general-purpose hash.
   - Never log passwords, hashes, reset tokens or MFA secrets.
   - Password reset tokens are random, single-use, short-lived, stored only as hashes and invalidate existing sessions after successful reset.
   - Generic login/reset responses and bounded IP + account rate limits; avoid account enumeration.

2. **MFA**
   - Require TOTP (RFC 6238) for all DEBT OS users before activation; use a vetted implementation and defined clock-drift window.
   - Generate a high-entropy TOTP secret once. Encrypt at rest with authenticated encryption using a key held outside the database in the approved IZAKHONO secret facility. Never store the encryption key beside ciphertext.
   - Enrollment must be confirmed by a valid TOTP before activation. Do not expose a reusable secret after enrollment.
   - Prevent TOTP replay by atomically recording the accepted time-step per credential and rejecting an already-used or older step.
   - Generate one-time recovery codes. Display once, store only a strong hash per code, consume atomically, audit use. Recovery triggers notification and session revocation/re-enrollment controls.
   - MFA reset requires a separately authorised, audited recovery process; support staff must not read TOTP secrets or recovery codes.
   - Require fresh step-up MFA (maximum age five minutes) for role changes, new MFA factors, recovery, bulk export, payment reconciliation exceptions, mandate approval and other privileged operations.

3. **Sessions**
   - Opaque cryptographically random session and refresh tokens; store only token hashes.
   - Short access lifetime (target 15 minutes), rotating refresh tokens, reuse detection and family revocation.
   - Secure, HttpOnly, SameSite cookies; host-only scope; CSRF protection for cookie-authenticated state changes; strict Origin validation.
   - Resolve actor, role, tenant, account state and session version from durable server-side records. Never accept these as authority from request JSON, URL or headers.
   - Revoke sessions on logout, password reset, MFA reset, account suspension/closure, role/tenant change, suspected compromise and administrative revocation.
   - Enforce absolute and idle expiry, session-version invalidation, rate limits and audit events.

4. **Tenant and application integration**
   - Tenant staff belong to exactly one creditor organisation. Platform operators use a separate platform identity and audited support workflow; never create null-tenant staff accounts.
   - Session resolution returns server-derived identity only after cryptographic validation, durable revocation/version checks and recent MFA checks.
   - Mount the creditor reporting HTTP handler only after a trusted resolver exists. Apply same-origin/CSRF protections, rate limiting, secure headers, and a trusted runtime with a non-superuser PostgreSQL role that is not the schema owner and has NOBYPASSRLS.
   - Keep report query and audit write in one tenant-scoped transaction. Browser must never choose tenant or actor identity.

## Implemented in this PR

- src/auth-session-policy.ts is a pure post-verification policy. It rejects malformed, expired, revoked, version-mismatched, inactive, MFA-missing and stale-MFA sessions. It supports a five-minute step-up requirement for sensitive actions.
- src/auth-session-policy.test.ts exercises the policy.
- This policy does not authenticate credentials, verify TOTP/JWT signatures, persist sessions or issue cookies. Those belong to the trusted adapter/runtime and must be integration-tested.

## Mandatory integration acceptance tests

- Argon2id hash/verify, unique salts, timing-safe credential comparison and generic failure responses.
- Login rate limiting by source and canonical account; reset and invitation token single-use/expiry.
- TOTP enrollment confirmation, drift boundary, replay rejection under concurrent requests, encrypted secret-at-rest and key rotation.
- Recovery-code one-time consumption, brute-force limits, notification and forced MFA re-enrollment.
- Access token signature/issuer/audience/expiry validation; refresh rotation/reuse detection; logout and global revocation.
- Session invalidation after password/MFA reset, account suspension, role/tenant change and session-version bump.
- CSRF, Origin, cookie flags, IDOR, tenant derivation and RLS integration against PostgreSQL using a restricted non-superuser role.
- End-to-end authenticated creditor dashboard request proving tenant comes from session and audit persistence precedes response.
- Dependency, secret-management, backup/restore, penetration-test and incident-response review.

## Release boundary

Until the above is implemented and independently tested, the private DEBT OS remains non-operational. Do not import real debtor data, send collection communications, accept payments, or activate collection actions. A passing pure-policy test is not proof of production authentication or regulatory approval.

## Durable PostgreSQL foundation added

Migration `database/004_authentication.sql` now defines tenant-scoped storage for:
- Password credential hashes, password-change timestamps, lockout counters and credential versions.
- Encrypted TOTP factor ciphertext, 12-byte nonce, external key-version identifier, confirmation timestamp and last accepted time-step.
- Hashed one-time recovery codes with atomic-consumption state.
- Hashed opaque session tokens, refresh family identifiers, session versions, idle/absolute expiry, MFA verification time, revocation and rotation linkage.
- Hashed password-reset and invitation tokens with expiry and one-time consumption.
- Append-only authentication security events.

All six authentication tables have forced RLS and tenant policies. Authentication security events cannot be updated or deleted. Migration test `database/tests/004_authentication.sql` uses synthetic fixtures to verify inserts, tenant isolation and append-only security history. CI applies this migration after the workflow migrations and runs the restricted-role integration test.

**This is durable storage, not an operational authentication service.** The database does not generate credentials, hash passwords, encrypt MFA secrets, verify TOTP, issue cookies or validate sessions. Those operations must be implemented in a trusted IZAKHONO runtime using vetted cryptographic dependencies and an external secret/key facility. Do not enable this schema against production data until migration review, restricted-role validation, backup/restore testing and security review are complete.


## PostgreSQL authentication persistence primitives

`src/postgres-auth-store.ts` adds parameterised, transaction-scoped persistence operations for TOTP replay-step consumption, one-time recovery-code consumption, session creation, refresh rotation and own-session revocation. Every operation obtains a server-verified actor/tenant scope, sets PostgreSQL tenant and actor context transaction-locally, uses tenant predicates, commits atomically, and rolls back on failure. The tests use a fake PostgreSQL connection to assert query shape, transaction ordering, rollback and absence of database calls without a verified scope; they are not a substitute for the restricted-role PostgreSQL integration suite.

The store is not a complete login system. The trusted caller must first verify the password and MFA challenge, generate cryptographically random tokens, hash them, and supply a scope from a trusted authentication flow. It does not implement Argon2id, TOTP cryptography, recovery-code generation, token signing, CSRF protection, cookies, or credential/rate-limit policy. Production authentication remains disabled until those adapters and end-to-end tests are complete.

## Transactional authentication-store primitives added

`src/postgres-auth-store.ts` provides a dependency-injected PostgreSQL store for already-authenticated account operations:
- Atomic compare-and-set of the last accepted TOTP time-step, rejecting replayed steps.
- Atomic one-time recovery-code consumption.
- Persisting an MFA-verified session with its hashed opaque token and a security event.
- Refresh-session rotation that revokes the prior session and inserts its replacement in one transaction.
- Own-session revocation with an append-only security event.

The adapter derives actor and tenant only from its trusted server-side session resolver, sets transaction-local RLS context, uses parameterised SQL and rolls back on failure. Fake-pool tests cover replay predicates, one-time recovery, rotation, rollback and missing-session refusal. These are persistence tests, not cryptographic or real-PostgreSQL authentication tests.

**Not implemented yet:** login identity lookup and password verification, Argon2id hashing, invitation/reset issuance and consumption, TOTP generation/verification and encrypted-secret key management, recovery-code generation, refresh-token generation/hash, secure cookie/CSRF handling, rate limiting, session revocation after password/MFA changes, trusted login/session resolver, and HTTP route integration. The store's create/rotate methods must only be called after the relevant credentials and MFA proof have been verified by the trusted authentication service.

## TOTP and MFA-secret cryptography primitives added

`src/mfa-crypto.ts` now implements:
- 160-bit random Base32 TOTP seed generation.
- RFC 6238 TOTP verification using HMAC-SHA1, six-digit default codes, 30-second steps and a bounded ±1-step drift window.
- A returned accepted time-step that must be committed through the atomic replay-prevention update in `postgres-auth-store.ts`; a successful code check alone must never authorise a session.
- AES-256-GCM MFA-secret encryption/decryption with a fresh 12-byte nonce and authenticated additional data binding the ciphertext to the organisation, user and factor.
- External key-provider injection with key-version identifiers; raw key buffers are cleared after WebCrypto imports.

The cryptography test includes the published RFC 6238 SHA-1 test vector, drift-window behavior, malformed-code rejection, ciphertext context binding and tamper rejection. Its key provider is an ephemeral test fixture, not a production key service.

**Still required:** connect this primitive to the approved IZAKHONO external key-management provider, implement enrolment confirmation and recovery-code generation, wire successful TOTP verification to the atomic database compare-and-set, and complete real-runtime security review. Password hashing/login, rate limiting, invitation/reset and secure cookies remain unimplemented.


## One-time MFA recovery-code generator added

`src/mfa-recovery.ts` generates ten default one-time recovery codes (configurable from 1 to 20), each with 128 bits of cryptographic randomness. It returns human-readable codes for a one-time enrolment display and SHA-256 hashes for persistence in `mfa_recovery_codes.code_hash`. Because the codes are randomly generated with 128 bits of entropy, a fast cryptographic digest is appropriate for stored lookup hashes; this is not a password-hashing substitute. The generator does not persist codes, send them by email, or activate MFA. The existing PostgreSQL adapter's atomic `consumeRecoveryCode` operation remains the one-time-use enforcement boundary. The raw random byte buffer is cleared after formatting.

Tests cover uniqueness, code format, canonical/case-insensitive hashing, count limits and malformed input. CI now runs the recovery-code suite and strict TypeScript type-check.


## Invitation and password-reset token primitives added

`src/auth-token.ts` generates 256-bit cryptographically random URL-safe tokens and returns a SHA-256 digest for database lookup. The raw token is returned only for a one-time delivery/display path; the digest is the only value intended for persistence in `auth_one_time_tokens.token_hash`. Purpose-specific expiry is fixed at 24 hours for invitations and 30 minutes for password resets. A defensive usability policy rejects consumed, expired, future-issued, malformed and overlong-lifetime records.

The tests cover token shape, digest derivation, purpose separation, expiry boundaries, consumed-token rejection and malformed input. CI runs the test suite and strict TypeScript type-check.

**Integration remains outstanding:** this module does not issue database records, deliver messages, consume tokens atomically, reset credentials, activate accounts or revoke sessions. A trusted runtime must implement those operations transactionally, apply rate limits and generic responses, and invalidate sessions after successful password reset. These primitives do not constitute a live login or invitation service.
