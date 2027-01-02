# ALLSPORT TOURS — FORTRESS Identity Integration ADR

**Status: PROPOSED / BLOCKED ON NATIVE ISSUER AND RUNTIME EVIDENCE**  
**Scope:** staff authentication and tenant-scoped authorisation for AllSport Tours.  
**Decision owner:** IZAKHONO owner approval required before production activation.

## Decision

AllSport must consume one IZAKHONO-owned FORTRESS identity authority. It must not create a parallel password store or identity authority. The existing AllSport RS256 verifier remains fail-closed until a compatible issuer and its runtime are verified.

The existing `products/fortress-identity` implementation is a Cloudflare Worker + D1 reference that emits HS256 tokens for `izakhono-creator`. Its documented session contract is Creator-specific. It is not an AllSport issuer, it is not compatible with AllSport's RS256 requirement, and its source or CI does not prove deployment. Do not enable HS256 fallback, reuse the Creator audience, or place a shared signing secret in AllSport.

The existing `products/izakhono-identity` module is a process-local Map. It is an identity-semantics prototype, not a durable authentication or session service. It must not be treated as production identity.

The owned-runtime architecture identifies HOST, PostgreSQL, FORTRESS and the software-node runtime as the intended integration boundary. The HOST and NODE documents also distinguish source implementation from runtime acceptance. AllSport therefore remains blocked until the exact runtime, durable database, key facility, private service route and current health evidence are established.

## Authority boundaries

- **FORTRESS** owns principal identity, credential verification, MFA policy, session issuance, key lifecycle, session revocation, identity status and security audit.
- **IZAKHONO HOST / approved Software NODE runtime** provides the private execution boundary and service-to-service routing for the issuer. It is not an identity authority.
- **IZAKHONO DATA / PostgreSQL** is the durable system of record selected for the native issuer only after a dedicated database, restricted service role, TLS, migrations, backup and restore have been verified.
- **AllSport** owns its application membership, supplier/booking permissions and business workflow roles. It does not own passwords or mint identity tokens.
- **EDGE** owns ingress policy and rate-limit integration; public ingress must not expose issuer administration or internal key/JWKS endpoints.

## Token and relying-party contract

The proposed AllSport access token is signed using RS256. It must contain:
- `iss`: exact configured IZAKHONO FORTRESS issuer URI;
- `aud`: the dedicated value `allsport-tours` (not `izakhono-creator`);
- `sub`: immutable FORTRESS principal ID;
- `tenant_id`: immutable tenant ID assigned by FORTRESS;
- `iat`, `exp`, and `jti`: issued-at, short expiry (maximum 10 minutes initially) and unique session identifier;
- `kid` in the protected JWT header for public-key selection and rotation;
- optional `amr` / `auth_time` only when generated from verified authentication events.

The protected header must identify `alg=RS256` and `typ=JWT`. The verifier must reject `none`, HMAC algorithms, unknown `kid`, wrong issuer, wrong audience, malformed claims, expired/not-yet-valid tokens and invalid signatures. Key retrieval must use a pinned/allowlisted issuer and trusted JWKS or an equivalent securely distributed public-key bundle. Never accept a caller-supplied key URL.

A signed role claim is not the authority for AllSport's business permissions. FORTRESS establishes the authenticated principal and tenant. AllSport must resolve the active `app_users` membership for that `auth_subject` and tenant inside the same tenant-scoped transaction, then derive the AllSport role from that authoritative row. Request-body role, tenant, approver or actor identifiers are never trusted. The AllSport role must not be inferred from a generic FORTRESS role.

## Session revocation

A valid signature alone is insufficient for immediate logout, suspension or role-change revocation. Before protected work is authorised, the relying party must establish that the session/JTI remains active through a private FORTRESS introspection or a short-lived, cryptographically authenticated revocation-status mechanism with a documented maximum revocation delay.

If FORTRESS or its revocation service is unavailable, protected AllSport operations fail closed. Public read-only catalogue content may remain available only where it contains no private/customer data and its independent policy permits it.

Session refresh rotates refresh credentials atomically, detects reuse and revokes the affected session family. Password reset, account suspension, tenant removal and credential compromise revoke relevant sessions. All refresh material is opaque, high-entropy and stored only as a one-way digest.

## Required native issuer controls

The issuer must be implemented and tested inside the approved IZAKHONO runtime boundary, not by copying a provider-specific Worker configuration. Before release it must provide:
1. Vetted password hashing (Argon2id or an independently approved equivalent) with calibrated parameters; generic public login failures.
2. Shared atomic account/source rate limits, bounded request sizes and abuse telemetry.
3. MFA enrollment, challenge, recovery and enforcement where policy requires it; no MFA policy may be claimed before it is implemented.
4. One-time owner bootstrap and controlled invitation/role provisioning; no reusable public bootstrap route.
5. Short-lived RS256 access tokens, trusted public-key/JWKS rotation and per-environment keys.
6. Durable sessions, refresh rotation, replay detection, live revocation and account-status checks.
7. Tenant membership and application provisioning derived from server-side records only.
8. Append-only audit events that exclude passwords, raw access/refresh tokens, MFA secrets and unnecessary personal data.
9. Restricted PostgreSQL roles with RLS/NOBYPASSRLS where applicable; no superuser/schema-owner runtime credential.
10. Secret handling through the approved FORTRESS/runtime secret facility; no secrets in Git, logs, browser storage or customer-visible output.

## AllSport changes required after issuer approval

The current AllSport verifier requires an RS256 token with a role claim, then compares that claim with the AllSport `app_users` row. Before connecting the native issuer, refactor the relying-party boundary so:
- the cryptographic verifier returns only validated principal/session claims;
- session activity is checked against FORTRESS;
- AllSport resolves `auth_subject` + `tenant_id` to one active application membership;
- AllSport role and permission checks use the database membership, not a token-supplied business role;
- tenant context is set transaction-locally before every tenant query;
- the same transaction verifies actor membership and reads/writes tenant-owned records;
- revocation or membership lookup failure denies access.

This refactor must be covered by unit, integration and PostgreSQL RLS tests before any runtime binding is configured.

## Acceptance evidence required

- [ ] Native issuer source reviewed and independent security review completed.
- [ ] Exact HOST/Software NODE runtime identity and private service route recorded.
- [ ] Dedicated PostgreSQL database, restricted role, TLS and ordered migrations verified.
- [ ] Encrypted backup and isolated restore test passed.
- [ ] RS256 signature, `kid`, issuer, audience, expiry, `nbf`, malformed-token and key-rotation tests passed.
- [ ] Wrong-tenant, inactive-user, disabled-membership and role-change tests denied access.
- [ ] Logout, suspension, refresh reuse and JTI revocation tests passed across multiple API instances.
- [ ] MFA and recovery controls tested where required by policy.
- [ ] Shared rate-limit and abuse tests passed across multiple instances.
- [ ] AllSport application roles are resolved from authoritative tenant membership, not generic FORTRESS claims.
- [ ] PostgreSQL RLS cross-tenant tests pass using the restricted runtime role.
- [ ] Security audit, monitoring, incident and rollback evidence recorded.
- [ ] Privacy notice and legal operator/contact details approved separately.

## Current operating posture

Until the above evidence exists, AllSport staff authentication is source-only, and protected operations are not production-enabled. Public booking, customer accounts, document uploads and payments remain disabled. Passing CI is source validation, not proof of a live issuer, database, route, key service or production acceptance.

No DNS, production data, identity credentials, payment settings or public traffic are changed by this ADR.
