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
