# Owner identity integration contract

**Status: integration contract only — no owner identity provider is currently verified or connected.**

The Control Centre must not infer owner authority from a customer account, a product-level administrator flag, a repository collaborator role, or possession of the HOST runtime token. The BFF remains closed until a real identity provider and server-side session resolver are wired and independently tested.

## Required trust boundary

The owner portal must authenticate through an IZAKHONO/FORTRESS-controlled identity provider or another explicitly approved provider. The BFF receives only an opaque, high-entropy session cookie and asks a server-side resolver to validate it. The browser never receives the HOST runtime token, policy-service credentials, signing keys, or provider secrets.

Resolver contract:

```js
async function resolveOwnerSession(sessionToken) {
  // Validate against the authoritative session store/provider.
  // Return only a minimal, verified identity projection.
  return { status: 'active', role: 'owner', subject: 'stable-owner-subject', sessionId: 'opaque-session-id', expiresAt: '2026-01-01T00:00:00.000Z' };
}
```

The sample values are illustrative, not credentials or a provisioned account. The current BFF additionally requires the cookie value to be 64 hexadecimal characters; adapt that constraint only alongside a reviewed session-minting design.

## Mandatory provider and session properties

- Server-side validation against the authoritative issuer/session store; never trust role or identity claims supplied by the browser.
- Stable subject identifier, explicit owner role mapping, active/revoked state, expiry and issuer/audience validation.
- High-entropy opaque session identifiers; store only a cryptographic hash at rest where supported.
- Secure, HttpOnly, SameSite=Strict cookie; narrow path and appropriate expiry. HTTPS only outside local development.
- Session rotation after authentication and privilege changes; revocation on logout, compromise and owner-role removal.
- Short, bounded session lifetime with reauthentication for high-risk approvals.
- Origin/CSRF validation on state-changing routes; the current overview route is read-only and enforces strict Origin equality.
- Rate limiting and generic authentication errors; no token or session values in logs.
- Audit events for authentication, failed access, role changes, approval and revocation without recording secrets.
- Independent tests for expired, revoked, malformed, wrong-audience, non-owner and unavailable-provider cases.

## Owner bootstrap

No default password, seeded owner, shared secret, or automatic promotion is permitted. Bootstrap must be performed through the chosen provider's verified administrative process, with explicit owner confirmation and an auditable record. If no owner exists, access remains unavailable; do not weaken authorization to make the dashboard appear operational.

## Integration sequence

1. Select and verify the authoritative identity provider and its administrative ownership.
2. Confirm the owner subject and role source; document account recovery and revocation.
3. Implement the server-side resolver and cookie lifecycle in the owner portal.
4. Connect the resolver to createOwnerOverviewBff; keep the HOST token server-side.
5. Run negative and positive integration tests in a non-production environment.
6. Obtain owner approval before enabling any state-changing endpoint.

## Current state

- BFF authentication hook: implemented, dependency-injected and fail-closed.
- Verified provider, owner account, session store and resolver: **not connected / not verified**.
- Owner bootstrap or credential creation: **not performed**.
- Production owner access: **not enabled**.