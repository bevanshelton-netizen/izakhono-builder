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

## Integrated technology ecosystem strategy

IZAKHONO's strategic direction is an integrated technology company, not a collection of disconnected service labels. The ecosystem combines AI and intelligent automation, cloud and infrastructure engineering, software development, cybersecurity, networking and customer-facing business solutions while preserving each existing product's identity and release lifecycle.

The strategy, product boundaries, capability map, delivery model, commercial presentation and phased implementation are documented in [IZAKHONO Technology Ecosystem Strategy](architecture/IZAKHONO-TECHNOLOGY-ECOSYSTEM-STRATEGY.md). The customer-facing service catalogue, delivery lifecycle, client workspace principles, managed-service boundaries, ownership commitments and evidence-led case-study rules are specified in [IZAKHONO Customer Solutions and Delivery Model](architecture/IZAKHONO-CUSTOMER-SOLUTIONS-AND-DELIVERY.md).

## IZAKHONO Corporate Website

The corporate website is served separately from the Builder interface at `public/izakhono/index.html` (`/izakhono/`). It presents IZAKHONO Products and IZAKHONO Business Solutions as two connected but distinct business lines. Its project enquiry currently generates a local brief for the visitor; it does not transmit leads or upload attachments. See [IZAKHONO Corporate Website](architecture/IZAKHONO-CORPORATE-WEBSITE.md) for route, privacy, content-governance and release boundaries.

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
