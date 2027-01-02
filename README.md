# IZAKHONO BUILDER

Visual, credits-free application factory and owned-first infrastructure control plane for IZAKHONO projects.

## Architecture

**GOAL → IZAKHONO AI AGENT → IZAKHONO BUILDER → SOFTWARE NODE → BUILD → TEST → EVIDENCE → DEPLOY**

IZAKHONO owns the source-of-truth state, validated source snapshots, provisioning workflow and preferred production runtime. **NODE01 IS SOFTWARE.** Software NODE identities are logical software identities, never physical infrastructure. Separately managed execution environments (physical, virtual, containerised or distributed) are replaceable substrates and must never be named or treated as NODE01. External infrastructure is replaceable and reversible, not the assumed foundation.

## Hercules replacement

**IZAKHONO-native Builder is the replacement for Hercules.** It is the sole built-in Builder execution provider. Application planning, scaffolding, validation, security checks, testing and packaging run through IZAKHONO-owned code and control-plane workflows.

- No Hercules account or Hercules credits are required.
- No artificial IZAKHONO AI credits, per-prompt charges, per-build charges, or pay-per-action meter.
- Legacy external-builder endpoint settings are ignored by the native adapter.
- Execution is governed by authorization, dependencies, evidence, security and actual infrastructure capacity.
- Customer commercial access follows IZAKHONO flat-rate plans; no proprietary AI-credit wallet.

The native Builder now includes a provider-neutral local-model adapter (Ollama-compatible chat endpoint) for website content generation, with a deterministic native fallback when a model runtime is not configured or reachable. The default model endpoint is loopback; non-private hosts are rejected unless explicitly trusted by the owner. Generated pages are rendered by IZAKHONO-owned code and HTML-escaped. This creates real website artifacts without a hosted AI-credit dependency. Full arbitrary application/code generation remains a separate capability and is not claimed as complete until model-backed code generation, broader project templates, deployment execution and end-to-end customer acceptance pass their tests.

## Core capabilities

- register applications and reusable product modules
- curriculum-aware Global Campus institution, qualification and module discovery with rights-gated learning-resource alignment
- generate build recipes and release candidates
- deterministic validation and internal source snapshots
- one-sentence Build Anything workflow
- PWA and multi-channel release manifests
- typed provisioning: customer → domain → DNS → site → SSL → mail → billing → acceptance
- owned-first hosting through **IZAKHONO HOST**
- reusable **IZAKHONO Visual Engine** for liquid-glass, 3D, shader-gradient and liquid-brand experiences
- customer/domain/site/invoice/job/audit control plane
- native containerized runtime with Caddy, CoreDNS, PostgreSQL, MinIO and Valkey baseline
- FORTRESS security and owner-gated operations

## Sovereign platform stack


The D1 store persists the complete job payload, including its platform plan. The native queue now passes that plan to the worker and refuses to execute a production job whose platform readiness is `blocked`; it records the failed readiness check as execution evidence. Preview/build jobs can still proceed while non-blocking adapters are completed. `npm run native-builder:test` covers the core, planner and queue gate; `npm run native-builder:typecheck` checks the core and persistence/queue adapters.

The native Builder now attaches a tenant-scoped sovereign platform plan to build jobs when `tenantId` and `applicationKind` are supplied. Requested services, dependency order, security defaults, blockers and readiness travel with the job. Payment gateway readiness is deliberately resolved only by trusted server-side adapters; customer request data cannot assert that a gateway is configured. See `npm run native-builder:test` and `npm run native-builder:typecheck`.

**The customer builds the application. IZAKHONO provides the governed platform underneath it.** Every generated application is composed from a standard service contract covering application runtime, edge and domains, database, identity, private file storage, payments, FORTRESS security, AI, notifications, search, monitoring and backup/recovery.

- tenant isolation, private files, least privilege and audit are default controls
- payment capability stays disabled until an approved gateway adapter is configured
- services are provider-neutral and replaceable; IZAKHONO-owned services are preferred
- service dependencies are planned in a deterministic order and release readiness is explicit
- a plan is not proof of operational deployment; adapters and production evidence remain required

See [Sovereign Platform Stack](products/izakhono-native-builder/SOVEREIGN-PLATFORM-STACK.md), the executable [platform stack planner](products/izakhono-native-builder/src/platform-stack.ts), and run `npm run platform-stack:test`.


### Native application factory

The Native Builder now compiles scoped natural-language briefs into a structured `izakhono.application-blueprint/v1` before provisioning. Initial blueprints cover websites, mobile apps, business systems, marketplaces, education, commerce and enterprise systems. Each includes routes/access rules, tenant-scoped data entities, roles, workflows, inferred platform services, security defaults and acceptance criteria. The blueprint is attached to the build job and carried to the queue worker. Build Anything now invokes the native factory after its controlled autopilot build, persists the blueprint and preview artifact bundle with the project recipe, and exposes them through the owner-authorized `GET /api/projects/:id/application-artifacts` endpoint. The endpoint returns the structured blueprint and static preview files; the owner workspace now includes a **Preview generated app** action that opens a self-contained, multi-page static preview and a **Download schema draft** action for the unapplied tenant-scoped SQL migration. These remain reviewable preview artifacts, not active forms or production services; database, identity, integrations and runtime provisioning remain separate verified stages. Customer text is treated as data, never executable code. The compiler also emits an unapplied SQLite/D1 migration draft with reserved `tenant_id` columns and tenant indexes; it is not automatically executed and requires review plus a verified tenant-aware database adapter.

Run `npm run native-builder:test` and `npm run native-builder:typecheck` to validate the native application factory, platform planner, build lifecycle and queue gate.

## IZAKHONO Visual Engine

The Visual Engine is a first-class reusable presentation capability rather than a one-off website effect. It provides replaceable adapters for React Three Fiber, shader-gradient rendering, liquid-glass surfaces and liquid-logo motion, with progressive fallbacks for constrained devices and reduced-motion users.

The first standard profile is `cinematic-glass`. See `design-system/IZAKHONO-VISUAL-ENGINE.md` and `design-system/izakhono-visual-engine.json`.

## IZAKHONO HOST

The current HOST implementation lives at `products/izakhono-host`.

The production target is the **native IZAKHONO runtime**. No external web-hosting platform is required for the core system.

Owned runtime baseline:

- `runtime/control-plane` — native site provisioning control plane
- `runtime/authoritative-dns` — CoreDNS authoritative-DNS baseline
- `edge/Caddyfile` — owned edge/TLS routing baseline
- `docker-compose.owned.yml` — native runtime, edge, DNS, PostgreSQL, MinIO and Valkey

See `products/izakhono-host/OWNED-RUNTIME-V1.md`.

## Internal repositories

Validated generated applications are canonicalized, content-hashed and stored in IZAKHONO's internal repository layer. GitHub is an optional mirror/export target rather than the source of truth.

## Safety and readiness

- no production secrets committed to source control
- no arbitrary owner-mode shell execution
- private-by-default internal source history
- provider credentials remain server-side
- public-live status is evidence-gated
- CI is not treated as proof of public hosting, DNS/TLS, disaster recovery, physical-device testing, security review or customer acceptance

## Deployment principle

**OWNED-FIRST. EXTERNALLY REVERSIBLE. NO HOSTAGE PLATFORM.**

Production activation requires an eligible Software NODE, public network reachability, DNS delegation, TLS validation, backups/restore testing and end-to-end acceptance evidence. A physical server is not a prerequisite for Software NODE instantiation or software-level build execution.


## Mandatory NODE01 identity standard

The system-wide rule is **NODE01 IS SOFTWARE**. NODE01 is a stable logical software/runtime identity, never a server, computer, VM, host, container host or other physical/virtual infrastructure resource. Execution environments are separately managed, explicitly bound and replaceable. This standard applies to every product, repository, workflow, agent, API, installer and deployment:

- [NODE01 Identity Standard](architecture/NODE01-IDENTITY-STANDARD.md)

## FounderOS — Portfolio Operating System

FounderOS is the shared founder-intelligence, portfolio-governance and execution layer for the IZAKHONO alternative business universe. It preserves independent legal entities, customer records, financial books, intellectual property and permissions while providing one founder command environment. The architecture baseline and rollout gates are documented in [FounderOS — Portfolio Operating System](docs/FOUNDEROS-PORTFOLIO-OPERATING-SYSTEM.md). The initial read-only infrastructure assessment is recorded in [FounderOS — Discovery Baseline](docs/FOUNDEROS-DISCOVERY-BASELINE-2027-01-01.md).

FounderOS is owned-first, mobile-first and evidence-gated. It uses IZAKHONO-native identity, Builder, HOST, FORTRESS and workflow capabilities where available; external providers remain optional and replaceable.

## IZAKHONO Resilience Operations

The portfolio-wide recovery architecture is defined in [IZAKHONO Resilience Operations — Software-First Architecture](docs/IZAKHONO-RESILIENCE-OPERATIONS-SOFTWARE-FIRST.md). It covers asset inventory, versioned recovery manifests, provider-neutral storage adapters, integrity verification, isolated restoration, AI-specific recovery, evidence and release gates. The document is an architecture baseline; operational recovery claims require independently recorded backup, restore and acceptance evidence.
