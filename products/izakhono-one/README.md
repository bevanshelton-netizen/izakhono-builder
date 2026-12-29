# IZAKHONO ONE — SUPER APP

Canonical source for the IZAKHONO ONE access layer and owned control plane.

## Parallel core

IZAKHONO ONE exposes seven controlled pillars:

1. IZAKHONO SEARCH — discovery
2. CONNECTA — community/social
3. ONE AI — intelligence
4. ONE CLOUD — workspace
5. ONE COMMERCE — commerce
6. IZAKHONO NAV — mobility & safety
7. FORTRESS — security/trust

Each pillar has a versioned service contract, replaceable adapter boundary, runtime state and FORTRESS policy gate.

## Security and execution boundary

The platform deliberately distinguishes:

`REGISTERED -> FOUNDATION -> STAGING -> VERIFIED -> EXECUTABLE`

A service is never treated as executable merely because it exists in the registry. Runtime execution requires `verified + healthy`. Sensitive actions are evaluated through the policy/action gate, payment actions can require human review, and every prepared action receives an audit correlation ID.

Current service adapters are **foundation / prepare-only**. They are provider-neutral and replaceable. No adapter is allowed to create side effects until its runtime and policy gates are satisfied.

## Core endpoints

- `GET /health` — engine health and control-plane readiness.
- `GET /api/contracts` — seven service contracts.
- `GET /api/adapters` — provider-neutral adapter registry (prepare-only).
- `GET /api/adapters/:slug` — one adapter's capabilities and execution boundaries.
- `GET /api/runtime` — public runtime state for all seven pillars.
- `GET /api/runtime/:slug` — one pillar runtime state.
- `GET /api/notifications/capabilities` — supported notification channels.
- `POST /api/action` — policy/action preparation only.
- `POST /api/dispatch` — capability + policy + runtime dispatch preparation only.
- `GET /api/policy/:slug?action=...` — policy decision preview.
- `GET /api/resolve/:slug` — service, contract and runtime resolution.
- `GET /api/route/:slug` — controlled route resolution.

## Flagship capabilities

IZAKHONO BUILDER is built into IZAKHONO ONE as the SUPER APP build capability. It remains its own independently deployable engine and source-of-truth service. IZAKHONO ONE exposes the capability through an owned service bridge rather than absorbing the Builder engine.

Builder promise:

`DESCRIBE -> GENERATE -> VALIDATE -> PUBLISH`

IZAKHONO FLOW is the SUPER APP workflow-orchestration capability. It remains independently deployable and coordinates approved commercial events across owned services:

`LEAD -> QUALIFY -> QUOTE -> PAY -> FULFIL -> INVOICE -> SUPPORT -> RETAIN -> REPORT`

Venture Factory remains independently deployable and keeps its own execution gates. IZAKHONO SUPER AI is provider-neutral.

## Owned service bridges

- `GET /api/builder` — Builder integration descriptor.
- `GET /api/builder/health` — health proxy when an owned internal Builder URL is configured.
- `GET /api/flow` — FLOW integration descriptor.
- `GET /api/flow/health` — health proxy when an owned internal FLOW URL is configured.

The bridges never copy administrator secrets into IZAKHONO ONE and never convert an unverified internal route into a public-live claim.

## Static resilience

`public/` is independently publishable on GitHub Pages or another static provider. The browser shell provides search, discovery, routing and health without telemetry or third-party runtime dependencies.

## Owned runtime architecture

Production execution is **node-oriented**:

`IZAKHONO CONTROL -> IZAKHONO NODE -> IZAKHONO ONE`

CONTROL supplies node authorization, deployment intent and audit correlation. An authorized IZAKHONO NODE executes the portable workload and reports health/evidence. Multiple owned nodes are supported; a single workstation is not the production dependency.

See `OWNED-NODE-CONTROL.md` for the node/control contract.

## Bootstrap compatibility

The repository-root `RUN-IZAKHONO-ONE-NODE01.cmd` and `START-APP-FABRIC-NODE01.cmd` remain available for operator/bootstrap compatibility and diagnostics. Their local Windows/Docker execution is not equivalent to production node-fabric validation.

## Promotion ladder

`SOURCE VERIFIED -> CONTROL READY -> NODE READY -> DEPLOYMENT VERIFIED -> PUBLIC EDGE/TLS VERIFIED -> OWNED LIVE`

External routes remain reversible fallbacks throughout. Vercel is not an architectural dependency.

## Owner Command Centre

The browser shell includes a responsive Command Centre at `/command.html`. It now requests its overview from the authenticated `izakhono-one-api` Edge Function using the current Supabase owner session; it no longer depends on local relative `/api/*` routes. The backend reads the seven core service contracts and runtime states through the service-role-only `public.iz_one_node_control` RPC proposal and displays only the status actually stored. It does not elevate foundation services to ready or executable. The standalone bundle is generated as a single HTML file with CSP hashes for its inline scripts and stylesheet. The existing owned `izakhono-public` Storage bucket accepts HTML up to 1 MiB; the publisher targets `one/command.html` and is dry-run by default. It requires the explicit environment gate `IZAKHONO_ONE_PUBLISH_APPROVED=true` plus the matching server-only service key before changing the public bucket. The static publication bundle and HTTPS origin are still pending.

The first Command Centre release is **read-only**. Owner sign-in, session/device management, persistent audit, authoritative runtime state, verified NODE execution, public HTTPS and recovery remain explicit release gates. The overview cannot change infrastructure, payment settings, DNS or production services.

Run its focused acceptance test with:

```sh
node test-command-centre.mjs
```

The page is responsive and its shell is included in the service-worker cache. Installing it on a phone or computer becomes possible once the application is served from a verified HTTPS origin; this repository change alone does not publish a public URL.


## Verified owner access

The Command Centre uses Supabase email OTP for existing owner identities. The browser sends a sign-in request with account creation disabled, verifies the six-digit email code, and holds the short-lived access/refresh session in the current browser session. No service-role key or NODE control credential is sent to the browser.

The Edge Function source snapshot at `supabase/functions/izakhono-one-api/index.ts` adds a server-side owner-session action. It validates the bearer access token against Supabase Auth, requires a confirmed email, and resolves the owner through `public.iz_core_vf_one_links`. If no link exists, the first link requires both the confirmed email and the existing ONE owner access token, whose hash must resolve to one active account with the same email. Email matching alone is never sufficient. The first successful link now uses the atomic `public.iz_one_owner_recover` transaction to bind the verified Supabase user and rotate the legacy owner token hash across the ONE, CashForge, MarginForge and ProofForge account records. This invalidates the presented legacy token rather than leaving it as a parallel credential. The SQL contract is documented in `database/proposals/izakhono-one-backend-rpc.sql`; it is a proposal only and has not been applied to the live database. Unverified, inactive, mismatched or conflicting accounts fail closed. New owner sign-up is disabled in this path.

**Email configuration gate:** the Supabase Auth email template must contain `{{ .Token }}` for the six-digit OTP experience. If the project sends only a magic link, the OTP screen must not be used until the template is configured and tested. Requesting an OTP is a user-initiated action; no email is sent by CI or by this source change.

The Edge Function source snapshot was taken from deployed function version 16 and hardened in this branch only. It has **not** been deployed. The active function remains unchanged until a reviewed release is explicitly approved.

## NODE audit and deployment evidence

The reviewed source records each control-plane event before its corresponding state mutation and refuses the mutation if event persistence fails. A node's own deployment report is recorded as a report only; it does not set `deployment_verified=true` or mark an independent deployment check as complete. Actual workload verification must come from separate health and revision evidence.

Run the owner-path tests with:

```sh
npm run owner-auth:test
npm run owner-api:test
```

The owner sign-in UI is not operational until the reviewed Edge Function update is released and the email OTP template is verified. The first account link also requires the existing owner access token; if that credential is unavailable, a separately approved owner recovery procedure is required. Legacy owner tokens remain a transition credential and must be rotated/retired before the old token-based API is considered fully closed. The current branch does not alter live Auth settings, account rows, database grants, schema exposure, function deployments, DNS or production services.


## Owner Command Centre — release entry

The owner Command Centre is served by the existing IZAKHONO ONE API Edge Function:

- Entry URL: `https://izakhono-one.vercel.app/command.html`
- API backend: `https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-api`
- Authentication: confirmed Supabase email OTP; new account creation is disabled in the owner sign-in flow.
- First-time account linking requires the existing ONE owner access token and a matching confirmed owner email. Email-only account claiming is rejected.
- Operational controls remain read-only / prepare-only until their independent NODE01, FORTRESS and runtime verification gates pass.

The standalone HTML bundle is generated by `npm run command-centre:build` and stored at `public/command-standalone.html`. The verified public Vercel route serves this bundle from the IZAKHONO-owned Supabase Storage object; Vercel is a reversible edge-delivery fallback while the owned public-object MIME/sandbox behaviour is reviewed.

## Portfolio project registry

`project-registry.json` is the source-controlled portfolio catalogue for Command Centre integration. It records canonical source locations, independent-engine boundaries, current evidence state, migration scope and blocking gates. It is deliberately separate from the seven-pillar service registry.

The registry is an inventory/control input, not an execution grant. Project records default to `reconciliation_required`; held projects remain `hold`. A project must not be promoted to `staging`, `verified` or `owned_live` until its own source parity, backup/restore, data, runtime, security and deployment evidence has been recorded. Cutover requires explicit owner approval. Unknown or missing evidence fails closed.

Run `npm run project-registry` to validate unique project IDs, canonical source references, independent engine boundaries, legal/product identity boundaries and protected holds. The test is included in `npm test`.


## Canonical runtime-state persistence

The service runtime view is read-only and sourced from the canonical
`one.service_runtime_state` table through the public RPC
`public.iz_one_service_runtime_read()`. The RPC is `SECURITY INVOKER`,
uses an empty search path, checks for `service_role`, and is executable only
by `service_role`. It returns service slug, state, health, version and
last-check time only; private metadata and event payloads are not returned.
The `one` schema is not added to PostgREST's exposed-schema list.

If Supabase credentials are absent or the RPC read fails, IZAKHONO ONE uses
the explicit `foundation-fallback` snapshot. A read failure never upgrades
service health or enables execution. This adapter does not perform deployments,
mutate runtime state, or claim that a service is publicly live.

## ONE AI availability

The main assistant uses the approved IZAKHONO local model runtime and fails closed when that runtime is unavailable; it does not silently send prompts to an external provider. For immediate phone use, the interface now links to **ONE AI · Device Mode**, a browser-local WebGPU assistant. Prompts and generated answers stay on the device, while model files are downloaded from WebLLM/Hugging Face on first load. WebGPU and sufficient device memory are required. Device Mode is a fallback and does not satisfy the separate owned-server AI completion gate.

## Seven-pillar workspaces

The main IZAKHONO ONE interface exposes dedicated workspaces at
`/search`, `/connecta`, `/ai`, `/cloud`, `/commerce`, `/nav` and
`/fortress`. Each page reads the pillar contract and runtime state from the
main API. The Search workspace provides an internal IZAKHONO service-directory
search; it does not claim that full public web search is live. ONE AI links to
the browser-local Device Mode while the sovereign server model remains gated.
FORTRESS links to the owner Command Centre and reports the audit persistence
state. Other pillars show their registered capabilities and remaining
verification gates. Foundation or unknown states never enable production
actions.

## Public pillar-status read

The main app can read the seven sanitized pillar statuses through
`public.iz_one_public_runtime_status()` using the Supabase publishable key.
This is a separate, read-only `SECURITY DEFINER` RPC with a fixed search path.
It returns only service slug, state, health, version and last-check timestamp
for the seven named pillars. It exposes no private metadata, job payloads,
owner data, credentials or write operations. The private service-role runtime
RPC remains the preferred privileged server-side path when explicitly
configured; the public RPC is read-only and does not grant execution.
