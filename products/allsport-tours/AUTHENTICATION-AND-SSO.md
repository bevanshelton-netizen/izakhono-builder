# ALLSPORT TOURS — FORTRESS authentication and SSO acceptance

**State:** REQUIRED BEFORE CUSTOMER, SUPPLIER OR OPERATIONS ACCESS  
**Identity authority:** IZAKHONO FORTRESS  
**Application audience:** `allsport-tours-api`  
**Application tenant:** dedicated ALLSPORT tenant identifier

## Required request path

The browser must authenticate through a same-origin IZAKHONO EDGE route on the ALLSPORT origin:

`https://<approved-allsport-origin>/auth/*` → IZAKHONO-owned FORTRESS Identity service.

The API remains on the same origin:

`https://<approved-allsport-origin>/api/v1/*` → ALLSPORT Node API on IZAKHONO HOST.

The API calls the internal FORTRESS session-introspection endpoint server-to-server using the session token presented by the browser. FORTRESS verifies signature, issuer, dedicated audience, expiry, revocation/JTI, active account and MFA state. The API then binds the FORTRESS subject to an active `app_principals` record and explicit ALLSPORT role grants.

## Cookie and browser rules

- FORTRESS session cookies use the `__Host-` prefix and are host-only. They cannot be shared from a separate `fortress.*` hostname to an ALLSPORT subdomain.
- The same-origin `/auth/*` reverse proxy is therefore required so the browser receives host-only cookies for the ALLSPORT origin.
- Preserve Secure, HttpOnly, SameSite=Strict and Path=/ attributes on session and refresh cookies. The CSRF cookie is non-HttpOnly and must be paired with the exact `x-csrf-token` header.
- `APP_PUBLIC_ORIGIN` must exactly match the browser origin. No wildcard origins or permissive CORS.
- Never place access tokens in URLs, localStorage, sessionStorage, page markup or analytics.
- Never trust identity headers supplied by the browser. Only server-to-server FORTRESS introspection is authoritative.
- The API does not create the first OWNER, issue FORTRESS credentials or assign roles.

## Required FORTRESS capabilities

1. IZAKHONO-owned runtime and data store; no production dependency on the current third-party Worker/D1 deployment.
2. Dedicated `allsport-tours-api` audience, separate from Creator and other relying parties.
3. MFA enforced for every privileged staff session; step-up authentication for owner approvals and package release.
4. Short-lived access tokens, refresh rotation, revocation/JTI checks, active-account checks and tenant binding.
5. Exact allowed-origin registry for the approved ALLSPORT origin.
6. Audited owner bootstrap and role-grant procedure.
7. Introspection response includes stable principal ID, tenant ID, role, active state and verified MFA context.
8. Tests prove that Creator-only tokens, wrong-tenant tokens, expired/revoked sessions, missing MFA, suspended principals and ungranted ALLSPORT users are rejected.

## Application configuration gate

The API remains unready unless all of these are configured:

- `FORTRESS_IDENTITY_URL` — IZAKHONO-internal HTTPS service.
- `FORTRESS_TENANT_ID` — exact ALLSPORT tenant.
- `FORTRESS_AUDIENCE=allsport-tours-api`.
- `FORTRESS_INTEGRATION_ACCEPTED=true` — only after the relying-party tests pass.
- `FORTRESS_MFA_ENFORCED=true` — only after MFA enforcement is independently verified.
- `APP_PUBLIC_ORIGIN` — exact approved browser origin.

These environment flags are release gates, not substitutes for the FORTRESS tests. They must not be set merely to make the readiness endpoint green.

## Current blocker

The current FORTRESS Identity source in the repository uses a Creator-specific default audience and does not implement MFA enforcement. It is not accepted for ALLSPORT production authentication as-is. It must be hardened and moved to IZAKHONO-owned runtime, or replaced by an equivalent native FORTRESS service, before any customer, supplier or staff session can be enabled.

Until then, the ALLSPORT UI remains a source preview, protected API requests fail closed, payments remain disabled and no booking or supplier portal activation is permitted.
