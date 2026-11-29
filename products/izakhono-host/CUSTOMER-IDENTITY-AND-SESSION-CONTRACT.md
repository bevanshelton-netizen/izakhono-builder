# IZAKHONO HOST — Customer identity and session contract v1

**Status:** Proposed security contract; design only  
**Target:** IZAKHONO HOST customer portal and customer-facing APIs  
**Integration authority:** FORTRESS, subject to verified identity-provider capability  
**Production status:** Not enabled

## 1. Purpose and non-negotiable boundary

This contract defines how a real human customer authenticates to HOST. It is deliberately separate from the FORTRESS-to-HOST workload authorization contract.

The existing FORTRESS HOST contract v1 authenticates and authorizes a registered HOST service workload. It does not authenticate a customer sitting at a browser, establish a customer session, prove email ownership, or supply a complete customer MFA/session lifecycle.

HOST must never treat any of the following as customer authentication or tenant proof:
- the HOST owner/runtime token;
- the FORTRESS HOST workload API key;
- a customer ID, tenant ID, role or permission supplied by browser JSON, URL, query string or arbitrary header;
- an unverified JWT or a JWT validated using a shared secret copied into HOST;
- an email address by itself;
- a successful login without an active, server-verified customer membership.

Until the full identity, membership, session, authorization and database controls pass acceptance, the portal and customer APIs remain inaccessible to customer traffic.

## 2. Preferred identity architecture

### 2.1 FORTRESS as the human identity authority

Preferred architecture: FORTRESS provides a standards-based OpenID Connect (OIDC) identity-provider interface for HOST customers and operators. HOST acts as an OIDC relying party and retains responsibility for its own application sessions, customer membership mapping, route authorization and PostgreSQL tenant enforcement.

This is a target contract, not a claim that FORTRESS currently implements an OIDC provider. Existing FORTRESS application JWTs (including HS256 tokens) must not be assumed to be OIDC ID tokens or accepted by HOST without a separately specified and independently verified issuer, audience, signing-key, nonce, expiry, revocation and key-rotation contract.

If FORTRESS cannot provide OIDC, stop at the integration boundary and agree a separately reviewed identity-provider capability before implementation. Do not quietly substitute the existing HOST owner token, share a symmetric signing secret, or invent an unverified token exchange.

### 2.2 Browser-to-HOST flow

Use Authorization Code Flow with PKCE (S256), state and nonce. HOST should implement a same-origin backend-for-frontend (BFF):
1. Browser requests sign-in from the HOST BFF.
2. BFF creates cryptographically random state, nonce and PKCE verifier; stores them server-side with a short expiry and binds them to the initiating browser.
3. Browser is redirected to the configured FORTRESS authorization endpoint.
4. FORTRESS authenticates the human and performs required MFA.
5. FORTRESS returns a one-time authorization code to the exact pre-registered HOST redirect URI.
6. BFF validates state, exchanges the code server-to-server using the PKCE verifier and configured client authentication.
7. BFF validates the ID token and required claims, retrieves verified user information only from the trusted issuer, and resolves an active HOST membership.
8. BFF creates a new opaque HOST session and sets a secure cookie. OAuth/OIDC access and refresh tokens remain server-side and are never exposed to browser JavaScript.
9. Every subsequent customer request resolves the session server-side, rechecks session status and membership, derives the tenant from the membership record, and applies route authorization and database tenant scope.

Do not use the implicit flow or resource-owner-password flow. Do not put access tokens, refresh tokens, ID tokens, workload API keys or session identifiers in localStorage, sessionStorage, browser-readable cookies, URLs, analytics, or logs.

## 3. OIDC trust and token validation

Before enabling the integration, FORTRESS and HOST owners must agree and test:
- exact HTTPS issuer identifier;
- exact registered client ID and redirect/logout URIs;
- exact HOST API audience/resource identifiers;
- supported signing algorithm (asymmetric only; e.g. EdDSA or ES256);
- JWKS endpoint, trusted TLS, key IDs (kid), key rotation and overlap rules;
- issuer and audience validation;
- signature validation against trusted issuer keys;
- exp, iat, nbf where present, and bounded clock skew;
- exact nonce and state validation;
- one-time authorization-code use and PKCE S256 verification;
- auth_time, acr and amr semantics for authentication recency and MFA assurance;
- revocation, logout, account disablement and provider outage behavior;
- maximum token sizes and bounded HTTP timeouts.

HOST must reject unknown signing keys, unsupported algorithms, wrong issuer/audience, missing or mismatched nonce, expired tokens, future-issued tokens outside clock tolerance, invalid state, replayed codes and untrusted discovery metadata. Never follow arbitrary issuer or JWKS URLs supplied by a browser or unverified token. Pin the expected issuer and allowed endpoints in server-side configuration.

## 4. Stable human identity and customer membership

The stable external identity key is the pair (issuer, subject), not email address. Email may change and must not be used to silently merge accounts.

HOST maintains a controlled mapping between the verified external identity and a HOST user record. Customer membership is a separate, explicit relationship:
- one user may have one or more explicitly granted customer memberships;
- a membership has a stable HOST customer/tenant ID, role, status, grantor, timestamps and revocation evidence;
- invitation acceptance must prove control of the invited identity and be single-use, expiring and audited;
- self-registration creates a pending/unassigned account, not a tenant membership or privileged role;
- a customer cannot create or select their own tenant mapping by editing a request;
- membership activation, role changes, support access and cross-tenant grants require explicit authorization and audit;
- suspended, deleted or unverified users and revoked memberships fail closed;
- support personnel receive no implicit customer access; any support elevation is time-limited, reason-bound, approved and audited.

Do not auto-link identities merely because their email strings match. Any account-linking or recovery process must prove control of both identities and be auditable.

## 5. Authentication assurance and account lifecycle

Required capabilities before general customer launch:
- verified email before activation of a customer account;
- MFA for platform operators and any privileged customer action;
- phishing-resistant WebAuthn/passkeys preferred; TOTP may be a fallback where approved;
- recovery codes stored only as one-way hashes and invalidated on use;
- rate limiting and progressive abuse controls for login, invitation, recovery and MFA endpoints;
- generic authentication failure messages that do not disclose whether an account exists;
- secure account recovery with identity proofing proportionate to account risk;
- credential/session revocation after password reset, MFA reset, account suspension or suspected compromise;
- notification and audit for security-sensitive account changes;
- no plaintext passwords or credentials in logs or audit payloads.

If HOST ever stores passwords because a separately approved identity architecture requires it, use a maintained password-hashing library with Argon2id and current OWASP parameters, unique salts and an upgrade path. Prefer FORTRESS-managed credentials so HOST does not duplicate password storage.

## 6. HOST session contract

HOST creates its own opaque, high-entropy session identifier after successful OIDC validation and membership resolution. Store only a keyed hash of the session secret in the session store.

Cookie requirements:
- Secure;
- HttpOnly;
- SameSite=Lax (or stricter where compatible);
- host-only cookie, no broad parent-domain scope;
- Path=/;
- no token or personal data embedded in the cookie value.

Session requirements:
- rotate the session identifier at login, MFA completion, privilege elevation and other trust-boundary changes;
- enforce configurable idle and absolute expiration, with conservative initial limits approved before launch;
- revoke on logout, account suspension, membership revocation, credential reset, MFA reset and security incident;
- use server-side session state; do not rely on a self-contained browser token as the session authority;
- protect state-changing cookie-authenticated requests with CSRF tokens and Origin/Referer validation;
- apply appropriate Content Security Policy and prevent session leakage through referrers and third-party scripts;
- refresh upstream OIDC tokens only server-side, with refresh-token rotation and reuse detection if refresh tokens are issued;
- define behavior when FORTRESS is unavailable. Existing valid HOST sessions may follow a short, explicitly approved bounded policy; new logins and privileged changes fail closed. Never silently fall back to a weaker identity mechanism.

Session IDs must not be logged. Audit records may contain a non-reversible session reference or internal session record ID.

## 7. Authorization and tenant derivation

Authentication answers who the human is. Membership establishes which HOST customer account(s) the human is allowed to access. FORTRESS policy and HOST application authorization decide which actions that user may perform. PostgreSQL RLS enforces the final data boundary.

For each request:
1. Validate the opaque HOST session server-side.
2. Load the user by verified (issuer, subject) mapping.
3. Confirm user and session are active and required authentication assurance is satisfied.
4. Resolve the selected customer membership from server-side records. If a user has multiple memberships, the selection may identify only one of their already-authorized memberships; it cannot create a grant.
5. Confirm membership is active and has the required role/permission.
6. Derive the immutable tenant ID from that membership record.
7. Resolve resource ownership inside the same scoped transaction.
8. Obtain any required FORTRESS service-policy decision through the separate workload contract.
9. Pass the same verified tenant into PostgreSQL transaction-local context and enforce RLS.
10. Record actor, membership, tenant, action, resource, decision and outcome in the audit trail.

Do not confuse a FORTRESS workload allow decision with proof of the browser user's identity. Both gates are required where the route requires both. A service decision must not widen the customer's membership scope.

## 8. Database and audit dependencies

This contract does not replace the HOST tenant-isolation design. Before customer access:
- use a dedicated runtime PostgreSQL role that is not table owner, superuser or BYPASSRLS;
- enable and FORCE RLS on every tenant-owned table;
- set tenant context transaction-locally after BEGIN;
- ensure pooled connections cannot leak tenant context;
- scope child-resource access through canonical parent ownership;
- make mutations and their audit evidence atomic;
- protect audit records from runtime modification and define tamper-evidence, retention and export;
- test all policies using the actual restricted runtime role.

Minimum identity/session audit events: login success/failure, MFA challenge/result, invitation created/accepted/expired, membership grant/change/revocation, session created/rotated/revoked/expired, recovery, account suspension/reactivation, privileged action, support elevation and authorization denial. Record UTC timestamp, actor, tenant where known, event/correlation ID, outcome and redacted reason. Never record tokens, passwords, recovery codes, private keys or raw session secrets.

## 9. Acceptance tests

The implementation is not accepted until automated integration tests cover:
- valid OIDC login and exact issuer/audience/nonce/state validation;
- wrong issuer, audience, signature, algorithm, kid, nonce, state and redirect URI;
- expired/future token, replayed code, PKCE mismatch and JWKS rotation;
- email-unverified, suspended and deleted accounts;
- invitation expiry/replay and unauthorized membership creation;
- user A cannot select or access user B's membership or tenant;
- user with multiple memberships can access only the explicitly selected granted membership;
- role downgrade and membership revocation invalidate effective access promptly;
- session fixation, cookie flags, CSRF, idle/absolute expiry, logout and revocation;
- refresh-token rotation/reuse detection if applicable;
- FORTRESS outage, revoked workload credential and invalid policy decision fail closed;
- cross-tenant list/detail/nested-resource/count/update/delete/idempotency isolation;
- pooled-connection tenant leakage and RLS behavior under the restricted runtime role;
- audit completeness, redaction and mutation/audit transaction atomicity.

Tests must include negative cases and run against disposable infrastructure. Mocks alone are insufficient for OIDC, database RLS and session lifecycle acceptance.

## 10. Delivery sequence and explicit exclusions

1. FORTRESS owner confirms whether OIDC provider capability exists; if not, agree a separately reviewed implementation milestone.
2. Publish issuer/client/claims/MFA/key-rotation/revocation contract and test vectors.
3. Implement HOST BFF, callback validation, membership model and opaque sessions.
4. Implement membership administration, invitations, recovery and audit.
5. Complete HOST FORTRESS service authorization with asymmetric decision verification.
6. Complete PostgreSQL RLS and tenant-scoped repositories.
7. Run security review and the acceptance suite above.
8. Obtain separate owner approval before any production credential provisioning, live migration, public exposure or infrastructure spending.

This document creates no credentials, endpoints, client registrations, customer accounts, sessions, database roles or migrations. It does not enable routes, change DNS, deploy software or authorize spending. All production activation remains separately gated by explicit owner approval.