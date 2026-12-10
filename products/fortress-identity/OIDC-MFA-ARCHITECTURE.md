# FORTRESS Identity — OIDC and privileged MFA architecture

**Status:** partial source implementation and CI coverage on `feat/fortress-oidc-mfa-v1`; not complete, independently reviewed, or deployed.  
**Owner-selected authority:** IZAKHONO-owned FORTRESS Identity, subject to verified OIDC and privileged MFA.  
**Primary dependent:** CONNECTA safety appeal review.  
**Source baseline inspected:** `main` at 2026-12-07.

## 1. Security boundary

FORTRESS is the authoritative human identity provider. CONNECTA must trust only a FORTRESS-issued, cryptographically verified OIDC identity with the dedicated CONNECTA audience and explicit appeal-review permissions. CONNECTA's public self-registration, local passwords, local account UUIDs, and caller-supplied headers/body fields are not an acceptable privileged identity source.

The identity tuple for audit is the validated immutable pair `iss` + `sub`. Display names and email addresses are attributes, not identity keys. A reviewer must be a provisioned FORTRESS principal with an active privileged role, completed MFA enrollment, and a successful MFA challenge in the current authentication context.

## 2. Protocol endpoints

The provider must expose these endpoints on one configured canonical issuer origin:

- `GET /.well-known/openid-configuration` — discovery metadata.
- `GET /.well-known/jwks.json` — public signing keys only.
- `GET /oauth/authorize` — Authorization Code flow; require `response_type=code`, registered `client_id`, exact registered `redirect_uri`, `scope=openid`, non-empty `state`, `nonce`, and PKCE `code_challenge_method=S256`.
- `POST /oauth/token` — confidential-client token exchange; validate client authentication, code one-time use, redirect URI equality, PKCE verifier and code expiry.
- `GET /oauth/userinfo` — return only claims authorized by the granted scopes.
- `POST /oauth/revoke` — revoke refresh/access session material where supported; require authenticated client.
- Optional `POST /oauth/introspect` for trusted internal services only; never expose an unauthenticated introspection oracle.

Discovery must advertise only implemented features and supported algorithms. No implicit, hybrid, password, or resource-owner-password grant. No wildcard redirect URIs. No open redirects. No dynamic client registration.

## 3. Authorization Code + PKCE transaction

1. CONNECTA creates cryptographically random state and nonce, and a PKCE verifier/challenge pair (S256); it stores state, nonce, verifier and a short expiry in its server-side session.
2. Browser is redirected to FORTRESS `/oauth/authorize` with the exact registered CONNECTA redirect URI and OIDC parameters.
3. FORTRESS validates the client and redirect URI against server-managed registration, checks state presence and S256 challenge shape, authenticates the user, and enforces MFA for privileged reviewer access.
4. FORTRESS issues a high-entropy, opaque, single-use authorization code. Store only its hash, with client, principal, redirect URI, nonce, PKCE challenge, granted scopes, MFA authentication time/assurance and expiry. Code lifetime target: 60 seconds.
5. CONNECTA backend exchanges the code directly at `/oauth/token`; FORTRESS atomically consumes it exactly once and validates client authentication, redirect URI and PKCE verifier.
6. FORTRESS issues a short-lived signed ID token and access token. CONNECTA validates signature, exact issuer, audience, expiry, issued-at, nonce, subject, key ID, and required MFA assurance. It then checks required reviewer permissions.
7. CONNECTA binds its local reviewer grant to the FORTRESS `iss` + `sub` principal. Local CONNECTA accounts must not be used to infer privileged identity.

## 4. Token and signing requirements

- Use asymmetric signing: RS256 or ES256. The implementation decision must be made and documented before coding the cryptographic boundary; do not silently fall back to HS256 for OIDC.
- Private signing key material is held only in managed runtime secrets/key storage. Never commit it, log it, expose it to browser code, or transmit it through ChatGPT.
- Each key has a unique `kid`; publish only the corresponding public JWK in JWKS.
- Support overlapping active/next keys, planned rotation, emergency key revocation, and a documented maximum old-key publication window. Unknown or retired `kid` values fail closed.
- ID/access token lifetime target: 5–10 minutes. Include `iss`, `sub`, `aud`, `iat`, `exp`, `jti`, `auth_time`, `acr`, `amr`, and only explicitly authorized roles/scopes.
- CONNECTA uses its own client ID and dedicated audience, distinct from Creator's current `izakhono-creator` audience.
- Validate token type and algorithm allowlists; reject `none`, algorithm confusion, missing `kid`, malformed claims, unexpected multi-audience tokens, and excessive clock skew.
- Revocation must take effect for active privileged sessions within a documented bound. Use short-lived access tokens plus a trusted revocation/introspection mechanism where immediate invalidation is required.

## 5. MFA and assurance

Privileged roles must not authenticate with password alone.

- Deliver TOTP or WebAuthn enrollment, challenge and verification. Prefer WebAuthn/passkeys where available; TOTP may be the initial supported factor.
- Require MFA on every privileged authorization transaction unless a formally approved, short-lived and auditable step-up session is already present.
- Include `amr` values that accurately state the factors used and an `acr` value mapped to a documented FORTRESS assurance policy. Never assert MFA based only on a role or UI state.
- Provide one-time recovery codes stored only as salted hashes, controlled regeneration, secure recovery/identity proofing, and audit events.
- Enforce enrollment before a principal can receive privileged reviewer scopes. Lost-factor recovery must not silently downgrade the account to password-only access.
- Rate-limit and monitor login, MFA challenge, recovery, authorization-code and token endpoints. Add lockout/abuse controls that do not enable trivial denial of service against known users.

## 6. Provisioning and lifecycle

- No public self-registration for privileged FORTRESS roles.
- Add invitation/provisioning with single-use expiring invitations, verified identity, approver attribution, role/tenant scope, and audit.
- Enforce joiner/mover/leaver procedures, reviewer eligibility, periodic access recertification, immediate role/session revocation, and auditable grant/revoke reasons.
- CONNECTA reviewer capabilities remain separate: `connecta.appeals.read` and `connecta.appeals.decide`. A read-only reviewer must never decide.
- The client registration and scope grants are server-managed and reviewed; no user-controlled or dynamic client registration.

## 7. CONNECTA relying-party requirements

CONNECTA must:
- Use a confidential server-side OIDC client; keep client secret/private credentials out of browser bundles.
- Register exact callback and post-logout redirect URIs.
- Validate state, nonce, PKCE, issuer, audience, signature, key ID, expiry, `auth_time`, `acr`, `amr`, and required scopes on the server.
- Bind reviewer permission records to the immutable FORTRESS issuer and subject. Keep read and decide grants distinct and independently revocable.
- Write queue-read and decision audit events with the verified FORTRESS `iss` + `sub` principal.
- Fail closed when FORTRESS/JWKS/revocation validation is unavailable or stale beyond the explicitly approved cache bound.
- Reject any identity derived from request headers, query/body values, CONNECTA self-registration, email matching, or display-name matching.

## 8. Data model additions to plan

Proposed D1 records (exact schema to be finalized with migrations and concurrency tests):
- `oauth_clients`: client ID, secret hash or managed client-auth reference, name, allowed grant/response types, status.
- `oauth_redirect_uris`: exact redirect URI allowlist per client.
- `oauth_authorization_codes`: code hash, client, principal, redirect URI, PKCE challenge, nonce, scopes, authentication context, expiry, consumed timestamp.
- `mfa_credentials`: principal, factor type, encrypted TOTP secret or WebAuthn public-key material, verified status, timestamps.
- `mfa_recovery_codes`: salted recovery-code hashes, single-use consumption state.
- `signing_key_metadata`: `kid`, algorithm, public JWK, status, activation/retirement timestamps; private keys remain outside D1.
- `principal_invitations`: hashed single-use invitation, intended identity, tenant, approved role, approver, expiry and consumption state.
- `principal_role_audit`: immutable role/grant/revocation history.

All one-time code consumption and refresh rotation must be atomic under concurrency. Unique constraints and database acceptance tests must prove replay resistance.

## 9. Required acceptance matrix

- Discovery accurately advertises deployed endpoints and algorithms.
- Valid Authorization Code + PKCE S256 completes and returns correct immutable subject and CONNECTA audience.
- Wrong issuer/audience, invalid signature, unknown/retired `kid`, algorithm substitution, malformed claims, excessive clock skew and expired tokens fail.
- Wrong/missing state, nonce, verifier, redirect URI, client authentication and code replay fail.
- MFA is required for reviewer scopes; password-only, unenrolled, bypassed, expired and recovery-downgrade paths fail.
- Recovery codes are single-use; factor reset and replacement are identity-proofed and audited.
- Revoked principal, role, session and reviewer grant lose access within the documented bound.
- Key rotation works with overlap and emergency retirement; private key material never appears in logs, repository or public JWKS.
- Public self-registration cannot create a privileged principal, grant, client or scope.
- Provider outage, database outage and JWKS retrieval/validation failure fail closed.
- CONNECTA tests separate read/decide scopes and use `iss` + `sub` in audit records.
- Independent security review and sanitized runtime evidence are recorded before production enablement.

## 9A. Implementation checkpoint — 2026-12-08

The current implementation adds the following source-level components:
- OIDC discovery and JWKS endpoints with RS256-only metadata.
- Authorization Code + PKCE S256 request validation, exact redirect allowlisting, state and nonce requirements.
- Confidential-client `client_secret_basic` authentication.
- Hashed, 60-second authorization codes with conditional one-time consumption.
- Five-minute RS256 ID/access tokens, userinfo and access-token revocation.
- D1 schema for clients, authorization codes, revocable access sessions, per-principal scopes and scope/client audit records.
- Active/retiring/revoked signing-key metadata handling. Public JWKS output is restricted to RSA public modulus and exponent.
- Owner/admin APIs register confidential clients, rotate/disable clients, grant/revoke individual protected scopes and record reasons in dedicated audit tables. Client secrets are returned once.
- Protected scopes require active per-principal grants; authorization, token exchange and userinfo re-check the grants. Any principal with a protected grant is routed through MFA, and legacy password-only sessions fail live introspection and refresh.
- Privileged password login routes `OWNER`, `SECURITY_ADMIN`, `ANALYST` and protected-scope holders through TOTP enrollment or challenge before issuing a full session.
- TOTP uses principal-bound AES-256-GCM encrypted seeds, RFC 6238 HMAC-SHA-1 six-digit codes, time-step replay protection, rate-limited verification and ten single-use recovery codes stored as salted hashes.
- Recovery-code authentication is attributed as `recovery`, not `otp`, and cannot satisfy CONNECTA's privileged OIDC assurance gate.
- Owner/admin lifecycle APIs issue and revoke invitations, accept invitations once, change roles, disable accounts and reset non-owner MFA. Role changes/disable revoke sessions and protected scope grants. Every action records reason and external identity-verification reference.
- Invitation tokens are delivered manually through a trusted channel; the inviter's identity-verification reference is recorded but not independently validated by FORTRESS.
- Dedicated protocol/crypto/MFA tests and a FORTRESS-specific CI workflow.

The checkpoint remains incomplete:
- Owner break-glass recovery and a reviewed MFA encryption-key rotation/re-encryption process.
- Independent verification of identity-proofing references and secure invitation delivery/email workflow.
- CONNECTA relying-party integration with dedicated audience/scopes and immutable `iss` + `sub` audit attribution.
- Independent security review, privacy/monitoring acceptance and real owned-runtime/D1/TLS evidence.
- No production client, OIDC keyset, issuer routing, DNS, secret or remote D1 migration has been configured.

The endpoint code is a development milestone, not an approved production identity provider. Do not mark issue #967 or CONNECTA issue #961 complete.

## 10. Delivery and release boundary

This document is a source-controlled architecture baseline, not an implementation or certification. CI, local tests, a branch preview, or a successful build are not production evidence.

Before production:
1. Implement and test the OIDC/MFA protocol and data model.
2. Complete code review and independent security assessment.
3. Verify the existing IZAKHONO-owned FORTRESS runtime, D1, secret custody, routing/proxy, TLS and audit persistence.
4. Provision keys and operator identities through approved secure channels; never paste secrets into chat or source.
5. Integrate CONNECTA with its dedicated client/audience/scopes and complete end-to-end acceptance.
6. Complete privacy, retention, recovery and incident-response acceptance.
7. Obtain explicit release authorization before any production migration, DNS/routing change, secret provisioning, deployment or activation.

Related work: CONNECTA reviewer identity issue #961; FORTRESS OIDC delivery issue #967; CONNECTA appeal PR #932.
