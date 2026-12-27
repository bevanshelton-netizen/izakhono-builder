# IZAKHONO Creator Studio — Identity Boundary Design

**Status:** design-only proposal; not an implementation or release approval  
**Date:** 2026-12-27  
**Scope:** `apps/izakhono-creator-studio` in `bevanshelton-netizen/izakhono-builder`

## Current verified boundary

- The Creator Studio API handler at `api/generate.js` accepts POST requests and generates template-based campaign output.
- The handler does not perform an application-level identity or account-ownership check before processing a request.
- The Vercel project was previously inspected read-only: Vercel deployment protection is enabled with `all_except_custom_domains`; only the Vercel project hostname was attached; no environment variables were configured; project metadata reported `live=false`.
- Deployment protection is therefore the current access boundary. Do not remove it, attach a public/custom domain, or claim a public launch until application-level authentication is implemented and accepted.

## Reuse the existing IZAKHONO identity authority

The existing IZAKHONO ONE owner resolver provides a verified, reusable security contract. Its source is:

`products/izakhono-one/supabase/functions/izakhono-one-api/_shared/owner-auth.mjs`

The resolver:
1. validates the supplied access token by asking the configured Supabase Auth `/auth/v1/user` endpoint;
2. requires a user ID, email, and `email_confirmed_at`;
3. resolves an existing `iz_core_vf_one_links` mapping by authenticated user ID;
4. if no mapping exists, permits recovery only with an existing active owner credential whose stored owner email matches the verified email, then uses the atomic `iz_one_owner_recover` RPC to rotate that credential;
5. confirms the linked account remains active and its owner email still matches the verified identity.

Creator Studio must not invent a second owner registry, trust a client-supplied account ID/email, or bypass the existing owner-link/recovery safeguards.

## Proposed request flow

1. Keep Vercel deployment protection enabled throughout implementation and testing.
2. Establish which Supabase Auth project is the approved identity authority for Creator Studio. Do not infer project selection from a frontend URL or copy secrets from another project.
3. The browser obtains a current Supabase user session through the already-approved IZAKHONO sign-in flow. The browser sends only its short-lived user access token as a bearer credential to the Creator Studio server endpoint over HTTPS.
4. The server validates that token against the approved Supabase Auth `/auth/v1/user` endpoint (or a reviewed shared resolver). It must require a verified email and stable user ID.
5. The server resolves the existing IZAKHONO account link using the authenticated user ID, then re-checks active account status and email ownership. Do not accept owner email, account ID, legacy token, role, or permissions from request JSON as proof.
6. Only after authentication and authorization succeed may the generator process the brief. The current generator is template-based; identity integration must not be represented as an AI model integration or publishing integration.
7. Return generic 401 for missing/invalid session and 403 for verified but unauthorized identity. Do not expose raw Supabase/database errors, credentials, tokens, or account records.
8. Apply request-size limits, method/content-type validation, abuse/rate controls, and no-store response headers. Never log bearer tokens, cookies, email addresses, prompts, or generated private campaign content. Log only a request ID, safe result code, route/action and timestamp.
9. Re-check authorization on every server endpoint that reads or changes private assets, brand kits, drafts, approvals, publishing, billing or account settings. A protected page or hidden UI control is not authorization.
10. Preserve server-side secret isolation. No Supabase service-role/secret key, signing key, or legacy owner token may be sent to the browser.

## Implementation gates

Before coding:
- inspect the complete Creator Studio source tree, package manifest/lockfile, all API routes and deployment configuration;
- confirm the approved Auth project and its existing session-client integration from source/configuration, without printing secret values;
- confirm whether a reviewed reusable resolver can be imported safely by this app's actual runtime and module format;
- document exact endpoints and data ownership for all private operations.

Required tests before any public-domain or SSO change:
- unauthenticated request rejected;
- malformed, expired, revoked and invalid JWT rejected;
- unverified email rejected;
- verified user without an IZAKHONO account link rejected;
- mismatched owner email and inactive account rejected;
- linked active owner accepted;
- account/role fields supplied by a client cannot elevate access;
- every private API route independently enforces authorization;
- no-store, safe error responses and redacted logs verified;
- session expiry/revocation and cross-origin/CSRF behavior tested for the actual deployment topology.

## Explicit non-actions

This proposal does not install an identity vendor, create credentials, change Supabase configuration, add Vercel environment variables, change deployment protection, attach domains, deploy, publish, or alter customer data. No production cutover is authorised by this document.

## Acceptance sequence

1. Confirm the authoritative identity project and the approved browser sign-in path.
2. Implement a server-side adapter that reuses the verified owner-link contract without weakening it.
3. Add route-level authorization and negative/positive security tests.
4. Obtain independent review and run the complete test suite.
5. Test behind the existing Vercel protection.
6. Only after owner acceptance, plan a separate change for public domain/access posture.


## Additional source review — 2026-12-27

The following observations were confirmed by reading the current Creator Studio source files on the repository default branch:

- `apps/izakhono-creator-studio/api/generate.js` exposes a POST-only generator. It creates campaign text and a strategic-view response from local deterministic templates; it does not call an AI provider, persist campaign records, publish content, or verify payment. This is a template generator, not a connected production AI/publishing engine.
- The generator accepts caller-supplied `brand`, `channels`, and `mode` values without an application identity or account-ownership check. The current template endpoint does not itself demonstrate private account data access, but it is still an unauthenticated compute/abuse surface if deployment protection is ever removed.
- `apps/izakhono-creator-studio/index.html` calls `/api/generate` directly from the browser without attaching a user access token. It displays an “ENGINE READY” status and uses “EXECUTE” / “Instruction executed” language even though the endpoint only returns generated template output; these labels must not be treated as evidence of real execution, publishing, or durable campaign creation.
- The visible navigation controls for Campaigns, Brand Kit, Assets, Publish and Analytics are presentation-only in the inspected page; no corresponding interaction or persistence flow is implemented in this file. The page does not currently provide a verified user sign-in/session flow.
- The inspected API route returns JSON and has a generic server-error response, but does not add explicit `Cache-Control: no-store`, request-size enforcement, or rate/abuse controls in this handler. These remain implementation requirements before any exposure beyond the existing deployment protection.

### Scope and verification limits

This review confirms the above two source files only. A complete recursive application-tree inventory, all-route inventory, package/runtime manifest and lockfile review have not yet been established; do not infer that no other routes or private data operations exist. Before implementation, obtain a complete tree and inspect every API route, build/deployment configuration, dependency manifest and lockfile. Keep Vercel deployment protection unchanged until that inventory, the authoritative Supabase Auth project and the approved browser sign-in integration are confirmed.

### Product-truth requirements

Until real execution, persistence, asset storage, publishing integrations and analytics are implemented and independently tested, describe this surface as a template-based campaign drafting prototype. Do not represent it as an operational command centre that executes business instructions or publishes campaigns. The UI status and success messages should eventually be changed to accurately describe “draft generated” and distinguish draft generation from any separately authorised action.


## Further verification — 2026-12-27

- The separate `apps/izakhono-creator-studio/api/health.js` handler returns static metadata (`ok`, service name, control-plane label, deployment model and version). The inspected handler does not perform a dependency, database, queue, model-provider, storage or publishing health check. Its HTTP 200 response therefore confirms only that the handler responded; it does not establish that those systems are connected or healthy.
- The shared `owner-auth.mjs` resolver is not a drop-in route handler: it requires a configured Supabase URL, server-side credential, database adapter and WebCrypto implementation. Its caller must provide the database adapter and safely map the existing account/link/RPC operations. Any integration must review this adapter contract, ensure secrets remain server-side, and preserve the verified-email, active-account, identity-match and atomic recovery checks. Do not pass a legacy owner credential from the browser as a substitute for the current signed-in user session.
- The documentation-only commit `8096822dda1ef0d1463d4e65f44648f2bfb5f901` was checked after push. The associated IZAKHONO Builder CI, NODE01 Architecture Invariant and Application Manifest Validation workflows all completed successfully. The branch is two commits ahead of `main`, zero commits behind, with the identity-boundary document as the only changed file. These checks validate repository/documentation constraints, not Creator Studio runtime authentication or deployment behaviour.

## Additional non-claims

A successful static health response is not proof of a healthy control plane. A green documentation/architecture CI run is not proof of a tested Creator Studio auth integration. No runtime implementation, app exposure, deployment protection change, domain attachment, or production deployment has occurred as part of this review.


## Complete application-tree and owned-runtime review — 2026-12-27

A recursive Git tree query against commit `c66be4e377bda19281776b5b35f9b96b8012888d` completed without truncation. The complete `apps/izakhono-creator-studio/` subtree contains six entries:

- `Dockerfile`
- `server.js`
- `index.html`
- `api/generate.js`
- `api/health.js`
- the `api/` directory

No package manifest, lockfile, or app-local Vercel configuration appears in this application subtree at that commit. This is a scoped source-tree finding, not proof that no root-level or externally managed build configuration exists.

The additional `server.js` and `Dockerfile` were inspected:

- The Dockerfile uses `node:22-alpine`, copies the application directory, exposes port 3000 and starts `node server.js`.
- The standalone Node HTTP server serves the same static page and implements `GET /api/health` and `POST /api/generate`. The generator again produces deterministic template output; the `view` mode returns a fixed strategic response. No AI provider, durable campaign store, publishing adapter, payment entitlement or analytics integration is present in this handler.
- The standalone `POST /api/generate` route has no application-level authentication or account-ownership check. Its `readBody` helper concatenates request chunks into an unbounded string before JSON parsing; no explicit request-body limit, rate/abuse control, or `Cache-Control: no-store` header is implemented in this server.
- The standalone server's health route returns static metadata, not dependency health. Its error response is generic, but that alone does not establish broader security controls.

The repository tree shows both the Vercel-style `api/` handlers and this Docker/Node server entry point. The tree and source inspection do not establish which runtime is currently selected by each deployment target, or whether the Docker server is currently exposed. Do not assume either is live. Before implementation, map each deployment target to its actual entry point and test the selected runtime independently.

### Updated implementation gates

1. Map the Vercel deployment and any owned/container deployment to their actual build root, entry point, route inventory and access boundary.
2. Apply the same server-side identity contract to every reachable generator route; do not secure one entry point while leaving a parallel route unprotected.
3. Enforce bounded request bodies before buffering/parsing, method and content-type validation, abuse controls and no-store responses in the actual selected runtime.
4. Add positive and negative auth tests for each reachable route and test the runtime actually used by each deployment target.
5. Keep Vercel protection and any existing private deployment boundary unchanged until independent security review and owner acceptance.

These findings are source-level only. No runtime code, credentials, project settings, deployment, domain, or customer data was changed.


## Deployment mapping check — 2026-12-27

Read-only Vercel inspection of project `izakhono-creator-studio` confirmed:

- The project is linked to `bevanshelton-netizen/izakhono-builder`.
- Its latest deployment record is a Git-sourced production-target deployment from branch `main`, commit `35096608a2218c1c04d8f5efcc1db5abaceff45c`.
- Vercel reports deployment type `LAMBDAS`, state `READY`, and project framework `null`.
- The project has three Vercel hostnames and SSO protection remains enabled with deployment type `all_except_custom_domains`; project metadata reports `live=false`.
- The latest deployment's source file-tree endpoint returned 404 `File tree not found`. Therefore the deployment bundle's exact included files and selected routing/build root could not be independently enumerated from that endpoint.

This establishes that the inspected latest Vercel deployment is Git-sourced and uses Vercel's Lambda deployment type. It does not establish whether the Vercel `api/` handlers are the only deployed routes, whether the root directory is the app subdirectory, or whether the standalone Docker/Node server is separately deployed elsewhere. No matching separate container deployment has yet been identified from the available evidence.

The new documentation commit `037c13d0211bc9671f7214b265fb17427b4f2659` currently has successful NODE01 Architecture Invariant, IZAKHONO Application Manifest Validation and IZAKHONO Continuous Execution workflows; IZAKHONO Builder CI is still in progress at the time of this check. The PR remains draft. These checks are not runtime or security acceptance.

### Remaining deployment gate

Do not assume the Docker/Node server is unreachable merely because the Vercel deployment type is LAMBDAS. Identify any separate container deployment through the authoritative deployment inventory and map its URL, target, source commit, build root and network exposure. If none exists, record the evidence for that conclusion. Until then, treat both generator implementations as security-relevant source and keep all existing deployment protection unchanged.


## Follow-up Vercel project inventory — 2026-12-27

A read-only search of the connected Vercel team for project names matching `creator`, `studio` and `container` returned:

- `izakhono-creator-studio`: one matching Creator Studio project. Its latest 20 deployment records are Vercel production-target deployments sourced from the Builder Git repository; the latest is the Lambda deployment described above.
- `izakhono-containers-alpha`: one project matching the container name search. Its only deployment record is `READY`, production-target, and reports deployment type `LAMBDAS`, not a container runtime. Its deployment file tree contains exactly one file, `src/index.html`, with no Git source metadata in the deployment record. Its project also has SSO protection enabled and reports no custom domain.
- The inspected `izakhono-containers-alpha` deployment is therefore a static Vercel/Lambda-hosted page, not evidence that the Creator Studio Dockerfile or standalone Node server is running as a container service.

The team search is a name-based Vercel project inventory, not a complete inventory of external infrastructure providers or arbitrary project names. It does not prove that no separately named or externally hosted Node/Docker deployment exists. The exact deployment of `apps/izakhono-creator-studio/Dockerfile` and `server.js` remains unverified.

### Updated conclusion and gate

The available Vercel evidence does not identify a separate running container deployment for Creator Studio. It identifies a separate project named `izakhono-containers-alpha`, but that project's only inspected deployment is a single-file Lambda/static page and is not mapped to the Creator Studio repository or Docker runtime. Do not treat it as the Creator Studio runtime, and do not conclude that external container hosting is absent.

Before any auth implementation or exposure change, continue to treat both source entry points as security-relevant. The Docker/Node server must receive equivalent server-side identity, request-size, abuse-control and no-store protections if it is deployed or otherwise reachable. Keep Creator Studio's current Vercel SSO protection enabled. No project settings, domains, deployment, credentials, or customer data were changed by this inventory.


## Latest Creator Studio build-entrypoint evidence — 2026-12-27

The Vercel build-event log for deployment `dpl_6xShCJvasGYA4g5Svtp159FcM83y` records:

- Build entrypoint: `.` (repository root).
- Source clone: `bevanshelton-netizen/izakhono-builder`, branch `main`, commit `35096608a2218c1c04d8f5efcc1db5abaceff45c`.
- Vercel ran `vercel build`; the log reports `Build Completed in /vercel/output [90ms]`, then deployed outputs.
- The build log does not report a Docker build, Docker image, container startup, Node server process, API route discovery, or application subdirectory selection.

This is stronger evidence that the inspected Vercel deployment was built from the repository root rather than by selecting `apps/izakhono-creator-studio` as its root directory. It does not, by itself, reveal the exact files in `/vercel/output` or prove which routes are reachable. The Vercel deployment file-tree endpoint for this Git deployment remains unavailable (404), so the output route inventory is still unresolved.

### Updated runtime conclusion

The inspected Vercel deployment does not provide evidence that the nested Creator Studio Dockerfile or standalone `server.js` was built or started. The separate `izakhono-containers-alpha` project is a one-file Lambda/static deployment, not a mapped Creator Studio container. No verified deployment of the Creator Studio Docker/Node runtime has been identified in the available Vercel inventory.

Do not claim that the Creator Studio Docker runtime is deployed, or that the Vercel API routes are live, based on the current evidence. The remaining unknown is whether the nested app is reachable through another separately configured host or deployment provider. Keep the Vercel SSO boundary enabled and continue to treat both source entry points as security-relevant until that external deployment question is resolved.


## Root-directory deployment configuration verification — 2026-12-28

A direct read of the repository root at the Vercel deployment's exact source commit confirms:

- The root contains `wrangler.jsonc`, which declares a Cloudflare Workers application with `main: src/sovereign.ts` and a `public/` asset directory. This is the repository's Wrangler deployment configuration, not a Vercel Creator Studio app configuration.
- The root has no `vercel.json`, no `.vercelignore`, no root `api/` directory, and no root `package-lock.json`.
- The root `package.json` identifies the package as `izakhono-builder`, uses `wrangler dev` as its development command, and has no `build` or `start` script. Its Creator-related scripts target `products/izakhono-creator`, not `apps/izakhono-creator-studio`.
- The nested `apps/izakhono-creator-studio/` directory contains its own `Dockerfile`, `server.js`, `index.html` and nested `api/` handlers, but no app-local `package.json`, lockfile, `vercel.json` or `.vercelignore`.

Combined with the Vercel build event showing entrypoint `.` and framework `null`, this means the inspected Vercel deployment is configured from the Builder repository root, while the Creator Studio-specific server and API handlers are nested below that root and are not selected by an app-specific Vercel root/build configuration in the inspected source commit. The repository root also has no `api/` directory for Vercel's conventional root-level function discovery.

The exact contents of the Vercel deployment output and its public routes remain unverified because the deployment file-tree endpoint returned 404. Therefore this evidence does not justify a categorical claim that no file or route from the nested app could be present in the deployed output. It does establish that the current source configuration does not select the nested Creator Studio application as the Vercel project root, and the deployment must not be represented as a verified Creator Studio application deployment.

### Updated conclusion

The Vercel project currently named `izakhono-creator-studio` is linked to the Builder repository, but the inspected production deployment is built from the repository root with no Creator Studio-specific Vercel build configuration. The nested Creator Studio app is not shown to be deployed by this configuration. No verified public Creator Studio runtime or deployed generator endpoint has been established. Keep SSO protection enabled; do not remove protection or announce a launch based on the READY deployment state.
