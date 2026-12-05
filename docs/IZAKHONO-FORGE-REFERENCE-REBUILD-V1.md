# IZAKHONO FORGE — Reference Rebuild v1

Status: **Alpha intake implemented; capture/build/compare workers not yet certified live**  
Branch: `forge-reference-rebuild-alpha-20261130`  
Product: IZAKHONO FORGE ×20

## Objective

Add a first-party workflow that can study a website or application the owner is authorized to inspect, derive a structured specification, rebuild an original implementation, and verify it against the reference. This extends the existing IZAKHONO Builder; it is not a separate builder product.

## User flow

1. Choose **Rebuild from reference** in FORGE.
2. Enter a public HTTPS reference URL and describe the intended outcome.
3. FORGE validates the intake and creates a reference-rebuild job.
4. The job stages are: study reference → extract specification → build → visual comparison → functional test → security → package.
5. A release candidate is eligible only after each required worker returns evidence. Public deployment remains a separate approval and release gate.

## Implemented in this alpha

- UI mode switch and reference URL input.
- Server-side HTTPS URL validation; reject URL credentials, localhost/local/internal hostnames, private/reserved IPv4 ranges and non-standard ports.
- Typed queue intent `REFERENCE_REBUILD`.
- Explicit queued stages for study, specification, build, visual comparison, functional testing, security and packaging.
- Response marks reference work `INTAKE_ONLY`; no claim that a page was captured, rebuilt, tested or deployed.
- Reference URL is included in the persisted job prompt when the existing Supabase queue is configured; local fallback remains available.
- A reference-study worker is registered in the existing supervisor and is now eligible for execution by the scheduled worker pump.
- FORGE can optionally dispatch reference-study work to the existing worker API when `FORGE_WORKER_API_URL` and `FORGE_WORKER_API_TOKEN` are configured.
- The registry worker adapter accepts a fixed, administrator-configured HTTPS `REFERENCE_CAPTURE_ENDPOINT` plus `REFERENCE_CAPTURE_TOKEN`; it never accepts a provider endpoint from the user request. The capture provider must return policy attestations and screenshot evidence.

## Not yet implemented / release blockers

- Actual isolated browser-capture provider is not yet provisioned or configured. The adapter and evidence contract exist, but there is no verified capture endpoint yet.
- Screenshot, DOM/accessibility tree and asset inventory capture, beyond the initial screenshot-evidence contract.
- Provider-side SSRF-safe DNS resolution and network egress policy at capture time, including DNS rebinding protection and blocking private IPv4/IPv6, metadata endpoints and redirects to prohibited destinations. The registry adapter's HTTPS allow-check is not a substitute for provider-side egress enforcement.
- Clean-room spec compiler and generated source workspace.
- Screenshot/layout comparison with measurable acceptance thresholds.
- Real interaction tests and test evidence.
- Project artifact/version persistence, diff review and rollback.
- End-to-end verification on a preview deployment.

## Security and rights

- Only study references the customer owns or has permission to recreate.
- Do not bypass authentication, paywalls, CAPTCHAs, access controls or rate limits.
- Do not copy protected logos, text, media or proprietary assets without rights; use original or licensed replacements.
- The current intake validator does not fetch the URL. Any future browser worker must enforce network-level SSRF controls and safe redirect handling; hostname validation alone is not sufficient.
- No secrets in browser code or prompts. No public deployment, paid spend, payment activation or external legal commitment without the existing IZAKHONO approval gates.

## Acceptance criteria for a release

- Reference page capture is reproducible and source-attributed.
- Required pages and viewport sizes are captured.
- Generated specification identifies observed facts, inferred behaviour and unknowns separately.
- Build runs in an isolated workspace with bounded capabilities.
- Visual and functional checks produce stored evidence.
- Critical user flows pass; security and dependency gates pass.
- Preview URL is HTTPS and content matches the intended project.
- Owner can inspect the diff, approve, export source and roll back.
- Only verified release evidence may change status to READY or LIVE.

## Competitive benchmark

Benchmark against Craft Anything and leading prompt-to-app builders using the same authorized reference targets. Score:
- time to first usable preview;
- reference coverage;
- visual similarity;
- working interactions;
- accessibility and responsive behaviour;
- security findings;
- source portability;
- successful verification and rollback.

Do not claim superiority until the same test set is run and results are recorded.


## Runtime wiring contract

The Forge web application may be configured with:
- `FORGE_WORKER_API_URL`: base HTTPS URL of the existing IZAKHONO registry worker API.
- `FORGE_WORKER_API_TOKEN`: bearer token for that API.

The registry worker runtime may be configured with:
- `REFERENCE_CAPTURE_ENDPOINT`: fixed HTTPS endpoint of the isolated browser service.
- `REFERENCE_CAPTURE_TOKEN`: secret used only for server-to-server authentication.

Do not put these secrets in browser code, repository files, or user-visible responses. Do not create a paid external browser account or a new VM just to satisfy this integration without explicit cost approval. The currently enrolled owner laptop was offline during the latest infrastructure check, so no local browser service could be provisioned or verified in this pass.
