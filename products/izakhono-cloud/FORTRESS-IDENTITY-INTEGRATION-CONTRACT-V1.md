# IZAKHONO CLOUD — FORTRESS Identity Integration Contract V1

**Status:** Implemented verifier adapter and offline tests; not wired to customer routes and not connected to a live FORTRESS deployment.

## Trust boundary

FORTRESS is the authentication/session authority. CLOUD remains the authority for cloud tenant/project membership, cloud roles, resource ownership, quotas, approvals and billing permissions.

The adapter at `products/izakhono-super-cloud/control-plane/fortress-introspection.mjs` calls the FORTRESS `GET /api/fortress/session` introspection endpoint over HTTPS using a bearer access token. FORTRESS validates token signature, issuer, audience, expiry and live session revocation against its D1 session registry.

The adapter:
- accepts only the exact HTTPS introspection path, without URL credentials, query or fragment;
- sends the token only in the Authorization header and rejects redirects;
- enforces a short timeout and bounded response size;
- requires a successful JSON response with `valid: true`;
- requires a stable principal ID, tenant ID and a non-expired, bounded session expiry;
- can enforce an expected tenant ID;
- returns a frozen identity assertion with the configured issuer/audience and verification timestamp;
- returns `null` on every verification/configuration/network/response failure.

## Important separation

The adapter does **not** trust or map FORTRESS's `OWNER`, `SECURITY_ADMIN`, `ANALYST` or `VIEWER` role into a CLOUD role. FORTRESS roles govern identity/security administration; CLOUD permissions must be loaded from CLOUD's own PostgreSQL membership records and evaluated using the CLOUD authorization contract.

A successful introspection response proves only that FORTRESS currently recognizes the principal/session. It does not prove that the principal belongs to the requested CLOUD tenant or project.

## Not yet connected

The adapter is not yet wired into the HTTP server. Before that is safe, implementation must add:
1. PostgreSQL-backed tenant/project membership lookup with composite tenant/project constraints.
2. An authenticated server-to-server network path and secret delivery for the FORTRESS endpoint/token verifier configuration.
3. Route middleware that obtains the bearer token, calls the adapter, resolves membership and authorizes the exact action.
4. Request-body identity fields ignored or rejected; tenant/project IDs must be checked against database membership.
5. Fail-closed behavior on identity outage, stale session, malformed claims, membership lookup failure and revoked session.
6. Integration tests for cross-tenant access, project isolation, role/action matrix, revocation and unavailable FORTRESS.

No FORTRESS signing key, bootstrap secret or production credential is included in this repository.

## Control-plane operating mode

SUPER CLOUD mutating HTTP methods are disabled by default. The opt-in environment variable `CONTROL_PLANE_MUTATIONS_ENABLED=true` is not a production enablement switch: it must remain unset/false until the complete authorization, PostgreSQL transaction, policy, quota and audit boundary above is implemented and independently reviewed.
