# FORTRESS Authorization Integration — HOST Client

## Implemented client boundary

`runtime/control-plane/fortress-authz.mjs` implements the FORTRESS authorization contract v1 client. It:

- requires a FORTRESS URL and server-side workload API key;
- requires HTTPS except loopback development addresses;
- sends contract v1 decision requests with a fresh UUID request ID and verifies the exact signed response echo to prevent cross-request decision replay;
- bounds the response size and request timeout;
- verifies the HMAC-SHA256 decision signature with a timing-safe comparison;
- checks contract and policy versions;
- checks the exact requested action and resource;
- checks the FORTRESS-mapped HOST tenant against the caller's expected tenant ID;
- checks issue/expiry timestamps and rejects excessive decision lifetimes;
- rejects every deny response and all malformed, mismatched, stale, unsigned or unavailable responses.

Unit tests cover successful authorization, invalid signatures, tenant mismatch, resource mismatch, expiry, policy denial, service outage, TLS enforcement, missing request context and international resource identifiers.

## Configuration (not provisioned)

- `FORTRESS_AUTHZ_URL`: HTTPS base URL of the FORTRESS API.
- `FORTRESS_HOST_API_KEY`: server-side `ft_live_` credential with only the `host:authorize` scope.

Never place the key in browser code, public site files, logs, source control, chat, or customer-visible configuration. Do not create or rotate the production key until the owner approves controlled provisioning.

## Activation boundary

The client is implemented and independently testable, but is **not yet wired into HOST request authorization**. This is intentional. Current HOST routes still use the restricted owner/admin token and do not yet have complete verified human-principal identity, tenant-scoped repository access, or PostgreSQL row-level security.

Before route enforcement is enabled:

1. Provision the FORTRESS workload client and explicit tenant mappings/grants through FORTRESS administrator workflows.
2. Implement and verify HOST's own human/user authentication; the v1 FORTRESS contract authorizes the HOST service principal, not an end user.
3. Derive the expected HOST tenant ID only from trusted HOST authentication and a controlled mapping, never from arbitrary request JSON, query parameters or headers.
4. Apply FORTRESS action/resource checks to each protected route and pass the same tenant scope into every repository transaction.
5. Add PostgreSQL RLS with a dedicated least-privilege runtime role.
6. Pass positive, negative and cross-tenant integration tests with FORTRESS unavailable, credentials revoked, stale/forged decisions and policy denials all failing closed.

No FORTRESS credentials have been provisioned. No live tenant mappings or grants have been created. No production route behavior has changed.

The signature canonicalization is cross-language deterministic: UTF-8 JSON, object keys sorted by Unicode code point, compact separators, unescaped UTF-8 characters, and the signature field excluded from the signed payload. The client uses the same ordering and UTF-8 JSON representation before HMAC verification.

FORTRESS persists each decision and enforces per-workload request-ID idempotency. Reusing the same request ID and identical payload returns the original decision; reusing it with a different payload returns HTTP 409. HOST generates a new UUID for every decision call and does not cache decisions. The 15-second expiry is the maximum validity window, including after a grant is revoked.
