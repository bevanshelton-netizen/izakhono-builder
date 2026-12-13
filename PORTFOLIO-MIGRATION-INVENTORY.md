# IZAKHONO ONE — Portfolio Migration Inventory

**Snapshot:** 2026-12-13  
**Purpose:** Establish a non-destructive source-of-truth inventory before project integration and data migration.

## Migration policy

- IZAKHONO ONE is the portfolio control plane and operator workspace; it does not absorb every product engine into one monolith.
- Each project retains its independent engine, product identity, domain, data ownership, payment boundaries, regulated permissions and operational controls.
- Shared IZAKHONO services are accessed through versioned adapters and explicit contracts.
- No production database, domain/DNS record, payment credential, customer file or deployment is changed by this inventory.
- A repository being present in the ONE monorepo is not proof that its external source, production data, integrations or live deployment have been migrated.
- Preserve excluded/discontinued projects as excluded; do not reactivate them by inference.

## Confirmed GitHub repositories

| Repository | Visibility | Role / evidence from source |
|---|---|---|
| `bevanshelton-netizen/izakhono-builder` | Public | ONE control plane, product source tree, apps and products directories |
| `bevanshelton-netizen/Downloads` | Public | KORA Network, KORA TV and related KORA domain modules; FAISReady source tree |
| `bevanshelton-netizen/allegro-vibez` | Public | Independent music and creator platform; Creator OS and ALLEGRO Live |
| `bevanshelton-netizen/edubuild-ecd360` | Private | Independent ECD360 multi-centre education platform |
| `bevanshelton-netizen/SHELTON-FORTRESS` | Private | FORTRESS security, identity, host and control-plane engines |
| `bevanshelton-netizen/the-chancellor` | Public | Chancellor business growth and client operations platform |
| `bevanshelton-netizen/bevanshelton-netizen-legacymart` | Public | LegacyMart Makers marketplace |
| `bevanshelton-netizen/nextradefinx` | Public | Financial-market education and paper-trading platform; customer-money activation is held pending scope review |

## Existing source already present in the ONE monorepo

The current `izakhono-builder` default branch contains 4,459 tree entries at this snapshot, including:

### Application roots

- `apps/allegro-vibez`
- `apps/business-of-music`
- `apps/creator-studio`
- `apps/edubuild-public`
- `apps/growth-leads`
- `apps/izakhono-create`
- `apps/izakhono-creator-studio`
- `apps/izakhono-crm-factory`
- `apps/izakhono-digital-finance`
- `apps/izakhono-domains`
- `apps/izakhono-forge`
- `apps/izakhono-nav`
- `apps/izakhono-pdf-reader`
- `apps/izakhono-shorts`
- `apps/ott`

### Product roots

The monorepo also contains independent product directories for `products/izakhono-one`, `products/izakhono-flow`, `products/izakhono-pay`, `products/izakhono-nav`, `products/fortress`, `products/cashflow-guardian`, `products/faisready-v1`, `products/worknow`, `products/the-business-of-music-site`, `products/venture-factory`, and numerous additional platform engines.

This is evidence of source staging and shared control-plane work only. It does not establish that each directory is complete, current, deployed, or reconciled with its separate canonical repository.

## First-pass project reconciliation

| Project | Canonical source found | ONE source footprint | Migration state |
|---|---|---|---|
| ALLEGRO-VIBEZ | `allegro-vibez` | `apps/allegro-vibez` and related product roots | Source present; reconcile commits, data, auth, domains and deployment |
| EDU-BUILD / ECD360 | `edubuild-ecd360` | `apps/edubuild-public` | Source present; preserve separate education entity, accreditation and student-data boundaries |
| FORTRESS | `SHELTON-FORTRESS` | `products/fortress*` and infrastructure roots | Source present; preserve security and identity control boundaries |
| The Chancellor | `the-chancellor` | Related app/product roots to reconcile | Canonical source found; full path mapping pending |
| LegacyMart Makers | `bevanshelton-netizen-legacymart` | Related commerce roots to reconcile | Canonical source found; reconcile marketplace data and payment controls |
| NexTradeFinX | `nextradefinx` | Related finance/learning roots to reconcile | Source found; retain customer-money activation hold |
| FAISReady | Canonical repository not established in this snapshot | `products/faisready-v1`, `products/examready` | Locate canonical source and verify payment/readiness state |
| KORA | Canonical repository not established in this snapshot | `apps/ott` and related media roots may be relevant | Confirm canonical source and media/data boundaries |
| IZAKHONO NAV | Canonical repository not established in this snapshot | `apps/izakhono-nav`, `products/izakhono-nav` | Reconcile canonical source, route data and owned runtime |
| CashFlow Guardian | Canonical repository not established in this snapshot | `products/cashflow-guardian` | Reconcile source, financial data and access boundaries |
| The Business of Music | Canonical repository not established in this snapshot | `apps/business-of-music`, `products/the-business-of-music-site` | Reconcile book/site assets and commerce; keep separate from ALLEGRO-VIBEZ |

## Infrastructure blocker — current observation

SentinelX reports zero connected hosts. The enrolled host `LAPTOP-EM9PHP6R` is offline; last connection recorded at 2026-12-11T14:48:06Z. It cannot currently be used for remote inspection or workload execution. No claim is made that it is a production runtime.

ONE AI currently defaults to a loopback Ollama endpoint (`127.0.0.1:11434`) when no approved runtime URL is configured. In a hosted deployment that loopback address does not reach the user's own node. No approved HTTPS model endpoint was present in the reviewed configuration. Do not silently route prompts to another provider.

## Required migration sequence

1. **Inventory and reconcile:** map every canonical repo, branch/commit, source directory, domain/DNS zone, hosting target, database, storage bucket, auth provider, payment path, integration and owner.
2. **Backup and prove restore:** export schemas/data/object manifests; record checksums; test restore before any production cutover.
3. **Create project records:** register each product in ONE with canonical source, owner entity, engine boundary, environment, domain, dependencies, risk classification and migration state.
4. **Connect shared services:** use scoped adapters for identity, data, AI, payments, communications and observability; never expose service secrets to browsers.
5. **Migrate one project at a time:** build and test in staging, reconcile data, verify public HTTPS and health, then obtain explicit cutover approval.
6. **Retain rollback:** keep the previous deployment and data export until acceptance and recovery tests pass.

## Evidence labels

- `SOURCE_FOUND`: repository or source directory exists.
- `SOURCE_RECONCILED`: canonical commit and monorepo copy are compared.
- `STAGING_VERIFIED`: build, tests, integrations and staging acceptance pass.
- `DATA_RECONCILED`: backup, import, row/object counts and checksums reconcile.
- `DEPLOYMENT_VERIFIED`: target runtime reports the expected immutable revision and independent health checks pass.
- `CUTOVER_APPROVED`: owner-approved production cutover completed with rollback retained.

**Current portfolio status:** source repositories and substantial ONE monorepo foundations are identified. Portfolio-wide source reconciliation, production data migration and cutover are not yet evidenced.

## Second-pass source reconciliation — 2026-12-13

### Confirmed corrections and boundaries

- **ALLEGRO VIBEZ:** the independent `allegro-vibez` repository describes a music, creator and culture platform. The ONE monorepo's `apps/allegro-vibez/README.md` incorrectly described it as a musician's business manual and referenced a non-existent ALLEGRO manual. That README has now been corrected in commit `b50a261dfa4eb3f1f5b721133bbfa38a11fdf498`. The corrected copy explicitly separates THE BUSINESS OF MUSIC as a distinct publication. This is a documentation correction, not a source-code or data migration.
- **EDU-BUILD / ECD360:** the independent `edubuild-ecd360` repository is a multi-centre ECD operating platform with child/family, safeguarding, finance, guardian, tenant and privacy controls. The ONE monorepo's `apps/edubuild-public` is a public programme/admissions gateway, not evidence that the complete ECD360 application or learner database has been migrated. Keep Edu-Build's legal, accreditation and student-data boundaries separate.
- **FORTRESS:** the independent `SHELTON-FORTRESS` repository contains API, Windows agent, simulator, deployment and security-control components. The ONE monorepo contains several distinct FORTRESS-related roots (`products/fortress`, `products/fortress-identity`, `products/fortress-intelligence`, `products/fortress-security`, plus integrations). Treat these as a mapping exercise, not as proof that all standalone components or their operational evidence have been reconciled.
- **ALLEGRO / EDU-BUILD / FORTRESS:** independent default-branch trees were inspected. The inspection confirms source footprints, but no file-by-file parity, production database transfer, domain cutover, or deployment cutover has been established.

### ONE AI runtime reconciliation

- The repository contains an owner-controlled Ollama runtime definition at `products/izakhono-ai-runtime`. Its Compose file binds port 11434 to loopback only and provisions `qwen2.5-coder:3b`; the provisioning script requires a real Docker runtime and a successful `/api/tags` model check.
- The ONE chat service also defaults to `http://127.0.0.1:11434/api/chat` and `qwen2.5-coder:3b`. That loopback default is not a reachable hosted model endpoint unless the model runtime runs in the same execution environment.
- The separate SUPER AI gateway documentation names `qwen3:4b` as its default chat model. The model/runtime selection therefore needs one explicit, tested configuration before ONE AI can be considered connected. Do not silently substitute a third-party provider.
- The local runtime README documents that a separate Software NODE must use an authenticated private overlay and explicit host allowlisting; the Ollama port must not be exposed directly to public ingress.
- No successful live model health check, generated response, or production node commissioning is evidenced by this source review. Repository configuration and mock tests are not runtime proof.

### Status labels after second pass

| Workstream | Evidence state | Next gate |
|---|---|---|
| ALLEGRO identity documentation | Corrected and commit recorded | Reconcile source code, runtime, catalogue data and live services |
| EDU-BUILD source mapping | Independent source and public gateway distinguished | Map full ECD360 app and data services without crossing entity boundaries |
| FORTRESS source mapping | Independent source and multiple ONE product roots identified | Component-by-component source and evidence mapping |
| ONE AI model definition | Local runtime and gateway definitions located; model defaults differ | Select one owner runtime/model configuration and verify on a connected node |
| Portfolio-wide migration | Not complete | Per-project backup, parity, data reconciliation, deployment verification and approved cutover |


## Third-pass portfolio reconciliation — 2026-12-13

### Additional canonical sources identified

- **KORA Network / KORA TV:** the previously unlisted `bevanshelton-netizen/Downloads` repository is the canonical source location identified by the ONE workload manifest. Its `kora-network` directory contains the Next.js KORA Network application; `KORA-TV` and `KORA-AI` contain separate channel and intelligence contracts. The ONE monorepo contains a KORA workload manifest and KORA release/infrastructure assets, but the manifest still points to the external `Downloads/kora-network` source. This is not a completed source transfer or production cutover.
- **FAISReady:** the same `Downloads/FAISReady` source tree documents RE5 R299 direct iKhokha checkout, with RE1, RE3, RE4 and bundle routes gated as applicable. The ONE monorepo's `products/faisready-v1` is a separate launch build whose own payment contract also records RE5 direct checkout only and no automated entitlement. These are related source versions that need a controlled merge/reconciliation; do not overwrite the current verified payment handoff or open gated routes.
- **The Chancellor:** the independent repository contains the actual business-growth desk application, client portal and operations dashboard. The ONE monorepo currently exposes deployment profiles and runtime-fabric records, not an evidenced complete application-source copy. Its README still documents an OpenAI API key for genuine open-ended adviser conversation; that must be treated as a legacy external-provider dependency to review against IZAKHONO's owned-first AI policy before integration.
- **LegacyMart Makers:** the independent repository contains the marketplace foundation, while the ONE monorepo currently shows a public LegacyMart landing-page footprint and a Node01 deployment profile. That does not prove parity for marketplace data, seller moderation, authentication, orders or payout controls. Preserve the rule that third-party seller payouts remain blocked until full verification.
- **NexTradeFinX:** the standalone repository is public, while both its README and `SECURITY-HOLD.md` state that it must be made private before controlled-beta seed data is populated. This is an unresolved repository-visibility security hold. No visibility change has been made in this migration work. Keep secrets, production credentials, customer-money activation and live trading disabled; owner action is required to resolve repository visibility.
- **CashFlow Guardian:** the ONE monorepo contains the product launch checklist and interface, but its checklist explicitly leaves customer activation, payment, persistent tenant data, webhook verification and production HTTPS gates incomplete. No separate canonical repository was established in the repository set inspected.
- **KORA source boundary:** the `kora-workload.json` manifest points to `bevanshelton-netizen/Downloads` / `kora-network`, with `streamkoraafrica.com` and an owned-software-node target. The manifest is configuration evidence only; it is not proof of a healthy container, public route, trusted HTTPS or service connectivity.

### Updated reconciliation status

| Project | Canonical source / footprint | Current evidence state |
|---|---|---|
| KORA Network / KORA TV | `Downloads/kora-network`, `Downloads/KORA-TV`, `Downloads/KORA-AI`; ONE KORA workload/release assets | Canonical source located; full source transfer, runtime and domain cutover unverified |
| FAISReady | `Downloads/FAISReady` and `products/faisready-v1` | Two related source versions found; reconcile without changing verified RE5 handoff or gated routes |
| The Chancellor | Standalone repo complete source; ONE deployment profiles/runtime records | App-source parity not established; replace/review external AI dependency before integration |
| LegacyMart Makers | Standalone marketplace repo; ONE public landing page and deployment profile | Landing-page presence only; marketplace/auth/data/payout parity unverified |
| NexTradeFinX | Standalone public repository; no matching NexTrade source root found in ONE monorepo | Security hold unresolved; private visibility required before controlled-beta data |
| CashFlow Guardian | ONE product root and launch checklist | Product source footprint present; production activation gates remain open |

No repository visibility, customer data, payment configuration, domain routing or production deployment was changed in this pass.
