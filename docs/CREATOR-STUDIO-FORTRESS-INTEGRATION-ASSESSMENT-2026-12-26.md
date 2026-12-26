# Creator Studio — FORTRESS Integration Assessment

**Date:** 2026-12-26  
**Status:** Architecture assessment only; no deployment or production changes  
**Scope:** `apps/izakhono-creator-studio`, `products/izakhono-creator`, `products/fortress-identity`

## Executive finding

The standalone Creator Studio is not currently connected to the production-capable Creator workflow. Its browser calls `POST /api/generate`; that Vercel function returns deterministic template copy and does not authenticate a user, create a Creator project, submit provider work, or publish anything. The Vercel project is currently protected by Vercel SSO, which remains an important security boundary.

The repository already contains a stronger foundation: the Creator Worker imports and invokes `handleFortressCinematicGateway` before its internal cinematic API, and binds a FORTRESS Identity service. The gateway verifies signed sessions, checks live session state through the identity service, enforces tenant and role permissions, requires CSRF protection for cookie-authenticated mutations, and fails closed if the identity authority is unavailable.

**Recommendation:** integrate the Studio experience with the existing Creator Worker and FORTRESS boundary. Do not create a second identity system, do not expose the Vercel template API, and do not remove SSO or attach a custom domain to the current Vercel project as a shortcut.

## Verified source facts

### 1. Standalone Studio is a template generator

- `apps/izakhono-creator-studio/index.html` sends its two actions to same-origin `POST /api/generate`.
- The page sends a brief, brand, channel list and mode. It does not first obtain or validate a FORTRESS session.
- `apps/izakhono-creator-studio/api/generate.js` generates fixed campaign structures and text from keyword checks. It does not call the Creator Worker or a model/provider.
- `apps/izakhono-creator-studio/server.js` contains a second local deterministic implementation of the same concept.
- The API handler has no app-level user/tenant authorization. Current Vercel SSO is therefore not to be weakened or bypassed.

### 2. Creator Worker already has a FORTRESS-protected API boundary

- `products/izakhono-creator/src/index.ts` routes `/api/fortress/*` to the bound `FORTRESS_IDENTITY` service.
- The same entrypoint calls `handleFortressCinematicGateway` before passing requests to the internal cinematic API.
- `GET /api/cinematic/session` validates the current session and returns the authenticated principal and CSRF requirement.
- Protected Creator routes include `/api/cinematic/*` and `/api/wugga/*`.
- The gateway checks JWT algorithm, issuer, audience, subject, tenant, role, active status, JTI, issue/expiry time and signature. It then introspects the token against the live FORTRESS Identity service on every authenticated request.
- The gateway enforces role permissions and tenant isolation. Cookie-authenticated mutations require a matching CSRF cookie/header and same-origin request.
- The internal Creator API receives a server-side generation credential and trusted principal/tenant headers; browser cookies, bearer authorization and CSRF headers are removed before forwarding.
- If the identity binding or authority is unavailable, the gateway fails closed.

### 3. FORTRESS Identity is source code, not an accepted live service

- `products/fortress-identity/wrangler.toml` still contains `REPLACE_WITH_CREATED_D1_DATABASE_ID`.
- The Worker configuration specifies `workers_dev = false`.
- The README requires D1 provisioning/migrations, secret configuration, exact allowed origins, same-host routing, one-time owner bootstrap and end-to-end verification.
- The README explicitly says MFA, recovery codes, password reset, invitations and administrative credential/role management are not implemented in this milestone.
- The Creator Worker already declares a service binding named `FORTRESS_IDENTITY`, but the source binding is not evidence that a live identity service is deployed, correctly configured or accepted.

## Required target topology

Use one public Creator application origin for the Studio UI, FORTRESS login/session cookies, session introspection route and protected Creator APIs. The preferred target is to serve or securely route the Studio UI through the Creator Worker itself, so the `__Host-` cookies remain host-only and same-origin.

The standalone Vercel project may remain an SSO-protected preview/reference until the Worker-hosted integration has passed acceptance. Do not attach a custom domain to that Vercel project: its current `all_except_custom_domains` SSO mode means custom domains are outside that SSO protection boundary.

A separate identity hostname is not an acceptable substitute for the same-origin topology because the host-only session and refresh cookies cannot be shared across hosts.

## Proposed implementation sequence

1. **Keep the boundary closed.** Preserve Vercel SSO and do not expose `/api/generate` as a public production endpoint.
2. **Complete identity deployment prerequisites through the authorised Cloudflare path.** Provision the D1 database, apply migrations, configure secrets and exact allowed origins, configure the service binding, and complete one-time owner bootstrap through a trusted administrative client. Never place secrets in source, chat, or browser code.
3. **Serve the Studio UI on the Creator Worker origin.** Add a dedicated Studio route or asset bundle to the Creator Worker. Keep the existing cinematic and Wugga routes intact.
4. **Connect sign-in and session state.** Use the existing `/api/fortress/login`, `/api/fortress/refresh`, `/api/fortress/logout` and `/api/cinematic/session` contracts. Do not store passwords, refresh tokens or signing secrets in browser storage.
5. **Replace the template call.** Convert the UI into a real Creator workflow client. First create/list a project through the protected cinematic API, then use the existing creative treatment, approval and generation workflow. A brief submission must not itself imply paid provider generation or publishing.
6. **Preserve explicit approvals and cost controls.** Keep creative approval, generation approval and publishing approval as distinct gates. Generation must remain disabled unless provider configuration, cost/billing ownership and user approval have been reviewed.
7. **Enforce ownership in every route.** Confirm that all project, asset, render, approval and Wugga operations are protected by the FORTRESS gateway or an equally strong tested control. Do not assume the cinematic gateway protects unrelated `/api/assets` or `/api/renders` routes merely because they share a Worker.
8. **Add end-to-end tests and operational evidence.** Only after all acceptance checks pass should an owner consider moving users from the SSO-protected preview to the FORTRESS-controlled application.

## Acceptance test matrix

| Area | Required evidence |
|---|---|
| Anonymous access | Studio protected APIs return 401; no project or asset data leaks |
| Login | Valid credentials issue secure host-only cookies; invalid credentials are rate-limited and rejected |
| Session authority | Revoked, expired, tampered and wrong-audience tokens are rejected; identity outage fails closed |
| CSRF and origin | Cookie-authenticated writes reject missing/mismatched CSRF tokens and foreign origins |
| Roles | Viewer cannot write, generate, approve or publish; each allowed role is tested against its explicit permissions |
| Tenant isolation | A principal cannot list, read, update, approve, generate or retrieve another tenant's projects/assets/renders |
| Project lifecycle | Brief → project → treatment → approval → generation request → status/poll → asset selection is traceable |
| Generation control | No provider job is submitted unless generation is enabled and the required generation approval is present |
| Publishing | No publishing action occurs without its separate approval and an audited destination |
| Browser security | No secrets in HTML/JS, local storage, URLs, logs or error messages; cookies use Secure, HttpOnly and SameSite protections as designed |
| Regression | Existing Creator, Wugga, ONE workflow, health and identity routes continue to pass their own suites |
| Production readiness | Live D1 readiness, Worker bindings, routing, logs/audit events and rollback procedure are verified by an authorised owner |

## Open blockers / decisions

- Identity issuer has not been shown to be deployed or accepted.
- D1 database ID is still a placeholder in the checked-in Wrangler configuration.
- The exact production Creator hostname and same-origin routing arrangement are not established in this assessment.
- The Vercel project currently relies on Vercel SSO and must remain protected until the replacement boundary is independently accepted.
- MFA and account recovery capabilities are absent from this identity milestone; any security policy requiring them must wait for implementation.
- Provider credentials, provider costs and live billing/usage controls require owner review before generation is enabled.
- The current Studio's template output and the Creator Worker cinematic production workflow are materially different products; UI/API mapping and user acceptance are required rather than a blind endpoint substitution.

## Change and release boundary

This assessment changes documentation only. It does not deploy FORTRESS Identity, provision D1, alter secrets, change domains, remove SSO, enable generation, submit provider jobs, publish content, migrate customer data, or promote a production release. Any such action requires separate explicit approval and recorded acceptance evidence.


## Follow-up route audit — 2026-12-26

A deeper read of the Creator Worker entrypoint, gateway, cinematic API and project store found an additional release blocker: **the FORTRESS gateway is prefix-scoped, not a universal Creator API boundary.** It only intercepts `/api/cinematic/*` and `/api/wugga/*` (plus the session endpoint). The Worker exposes other API families directly and they rely on the internal `CREATOR_GENERATION_SECRET` check, or in some cases have no such check.

### Route coverage from the inspected Worker entrypoint

| Route family | Current control observed | FORTRESS gateway? | Required disposition |
|---|---|---:|---|
| `/api/fortress/*` | Forwarded to Identity service binding | Identity service itself | Keep same-origin; verify issuer and allowed origins before exposure |
| `/api/cinematic/session` | FORTRESS session verification + live introspection | Yes | Keep; add tests for missing authority and revoked sessions |
| `/api/cinematic/*` | FORTRESS session, role permission, CSRF for cookie writes, tenant check for project/episode IDs | Yes | Audit every route against a strict allowlist and ownership contract |
| `/api/wugga/*` | FORTRESS session, role permission, CSRF and episode tenant filtering | Yes | Verify each episode sub-route and related project references |
| `/api/assets/:id/content` | Internal generation-secret check; reads/writes R2 | **No** | Route through FORTRESS; resolve asset → project → tenant before read/write |
| `/api/assets/:id/select` and `regenerate` | Internal generation-secret check; select/regenerate asset | **No** | Route through FORTRESS; enforce tenant and distinct write/generate permissions |
| `/api/jobs/:provider/:externalId` | Generation enabled + internal generation-secret check | **No** | Route through FORTRESS; bind polling to an owned asset/project and read/generate policy |
| `/api/projects/*` | Mixed: some routes check internal secret; plan/package routes do not | **No** | Split public-safe planning from tenant data; protect all project, asset and render reads/writes |
| `/api/projects/:id/renders`, `master`, `master-factory` | Internal generation-secret check | **No** | Route through FORTRESS; verify project tenant before render/master operations |
| `/api/renders/:id` and `complete` | Internal generation-secret check | **No** | Route through FORTRESS; resolve render → project → tenant; restrict completion to trusted worker role |
| `/api/plan`, `/api/production-package` | Input validation; no identity requirement observed | **No** | Decide whether these are intentionally anonymous, rate-limited planning-only endpoints; never allow provider spend |
| `/api/generate` | Generation disabled unless configured; internal secret, explicit approved flag, and cinematic generation approval if a cinematic graph exists | **No** | Route through FORTRESS; require tenant ownership and explicit generation permission/approval on every production path |
| `/api/providers`, `/api/skills*`, `/health` | Read-only metadata/health responses | **No** | Explicitly classify as public-safe or protect; avoid exposing internal provider/configuration details |

### Important implementation observations

1. The internal `authorized()` helper validates only the shared Creator generation secret. It does not independently establish the browser user's identity, role or tenant.
2. The project store schema contains project, asset and render identifiers but does not have a dedicated tenant column. Tenant ownership is currently inferred from `packageData` metadata for cinematic projects. The new integration must validate that metadata consistently, including legacy/missing metadata cases.
3. The generic `/api/projects/:id/assets` and `/api/projects/:id/renders` read paths use the internal secret check at the top-level route, but do not themselves resolve and compare the project's tenant. A valid service credential therefore must not be treated as sufficient user-level authorization.
4. Asset content reads and writes, asset selection/regeneration, render completion and provider polling mutate or expose stored data outside the FORTRESS prefix. They need a single authenticated route boundary and ownership check before any storage/provider action.
5. `/api/plan` and `/api/production-package` appear to be planning/compilation-only routes. They may remain anonymous only if explicitly classified as non-sensitive, rate-limited, and incapable of accessing tenant data or submitting provider work.
6. `/api/providers` reports which provider adapters are enabled. Decide whether this operational detail is public; default to authenticated access or a deliberately minimal public capability response.

### Revised security architecture requirement

Before connecting the standalone Studio, implement a **single route-level FORTRESS enforcement boundary** for every API route that can read or mutate tenant data, upload/download assets, select or regenerate media, poll provider jobs, queue renders, complete renders, assemble masters, or submit generation.

For each such request, the boundary must:
- Verify the FORTRESS session and live identity status.
- Resolve the referenced resource to its parent project before any access or mutation.
- Derive the tenant from trusted stored ownership metadata and compare it to the session tenant; fail closed for missing or inconsistent ownership.
- Apply an explicit permission such as read, write, approve, generate, render, or trusted-worker completion.
- Enforce CSRF and same-origin checks for cookie-authenticated mutations.
- Strip browser credentials and pass only server-generated principal, tenant and service-authentication context to internal handlers.
- Keep provider credentials and service secrets server-side.
- Prevent a browser principal from invoking trusted worker callbacks such as render completion.
- Audit sensitive actions without recording credentials, tokens or private media payloads.

The gateway should use an explicit method/path route table rather than treating every unknown path under a protected prefix as an implicitly permitted read or write. Unknown routes must fail closed.

### New mandatory acceptance tests

- Every protected route rejects anonymous, expired, revoked, tampered and wrong-tenant sessions.
- Every asset and render ID is resolved to its parent project and tenant before data is returned or changed.
- Missing, malformed or inconsistent tenant metadata denies access.
- A viewer cannot upload, select, regenerate, render, complete or generate.
- A normal creator cannot invoke trusted render-worker completion callbacks.
- Provider polling cannot query or update another tenant's external job.
- No route bypasses the FORTRESS boundary by using an alternate URL or HTTP method.
- Unknown route/method combinations return 404/405 without reaching internal handlers.
- Anonymous planning endpoints, if retained, are proven not to read/write tenant records or submit provider work and have rate limiting.
- Direct calls to internal service-secret routes are not exposed to the browser and cannot be used as a substitute for user authorization.

**Release consequence:** the previous integration sequence is now gated by this route-wide authorization work. The current cinematic gateway is a useful foundation, but it is not yet proof that the entire Creator Worker is FORTRESS-protected. No standalone Studio integration, SSO removal, domain attachment, provider enablement or production promotion should occur until the route-wide boundary and tests pass.
