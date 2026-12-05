# IZAKHONO ONE — Owner Migration Baseline

**Date:** 2026-12-04  
**Status:** PREPARATION — NOT LIVE  
**Parent platform:** IZAKHONO  
**Foundation:** NODE01 (software platform identity; not a hardware specification)  
**Existing workspace:** IZAKHONO WORK 1.0.0

## Mission

Make IZAKHONO ONE the owner's primary command environment for the IZAKHONO ecosystem. It must provide a unified control surface without forcing the portfolio into one legal entity, one database, one vendor, one runtime, or one cloud.

**Operating principle:** No artificial limits. No avoidable dependencies. No surrender of ownership.

## Non-negotiable design requirements

1. **Owned-first:** inspect and use IZAKHONO-owned infrastructure before considering external hosting.
2. **Reversible dependencies:** external services may be used as replaceable execution or distribution adapters; preserve export paths and documented fallbacks.
3. **No artificial usage gates:** no arbitrary message, project, workspace or build quotas imposed by IZAKHONO. Transparently expose physical capacity, cost, provider limits and safety limits.
4. **Owner control:** the owner controls identity, permissions, data export, backups, recovery, model selection and release approval.
5. **NODE01 identity:** NODE01 remains the software workload/platform identity. A laptop, VM, server or cloud host is only a replaceable execution substrate.
6. **Privacy and security:** private-by-default, least privilege, encrypted transport, auditable administrative actions, tested backups and recovery. Never expose the local WORK port directly to the public internet.
7. **Portfolio boundaries:** separate ventures retain their own operational, financial, data and regulatory boundaries. IZAKHONO ONE provides shared orchestration, not forced commingling.
8. **No silent spending:** do not provision paid infrastructure, activate recurring charges, buy domains or increase service tiers without approval of the exact cost.
9. **No unverified claims:** label each component DESIGNED, INTEGRATED, VERIFIED or LIVE. A source change or document is not a deployment.
10. **Safe release:** no production merge, DNS change, runtime activation or traffic cutover until the relevant tests and owner release gates pass.

## Target architecture

- **IZAKHONO ONE:** owner-facing command centre, portfolio registry, operational dashboard and controlled orchestration.
- **IZAKHONO WORK:** existing owner AI workspace and CHAT/BUILD experience; preserve its SQLite conversations, local files and model data during migration.
- **IZAKHONO BUILDER:** software creation, validation, preview, checkpoints and export.
- **NODE01:** stable software identity and workload boundary, independent of execution host.
- **IZAKHONO HOST:** owned-first execution and infrastructure control plane; external substrates are adapters, not the platform identity.
- **FORTRESS:** identity protection, trust, security telemetry, fraud controls and auditable policy enforcement. Do not represent Alpha as production-certified.
- **Portfolio registry:** each venture has its own owner, status, repository/source, data boundary, operational contact, dependencies, risks, evidence and release gates.

## Capacity and independence model

The platform must not promise infinite compute. It must instead avoid artificial vendor throttles and make real constraints visible and expandable:

- AI: local and owner-controlled inference first; pluggable model runtimes; optional external inference only through explicit policy and cost controls.
- Compute: multiple replaceable execution hosts; workload scheduling and health checks; capacity alerts and graceful degradation.
- Storage: owner-controlled data, versioned backups, restore tests and export formats.
- Connectivity: secure authenticated access paths with documented fallback routes.
- Portability: export projects, records, configurations and audit evidence without proprietary lock-in.
- Payments and regulated services: adapters to authorised providers; do not imply IZAKHONO is licensed to perform regulated activities before authorisation.

## Migration sequence and release gates

### Stage 0 — Baseline and preserve (current)
- [x] Read the current IZAKHONO WORK 1.0.0 operating instructions.
- [x] Confirm SentinelX host inventory.
- [x] Record that the enrolled owner laptop is currently offline.
- [x] Record that there are no connected execution hosts and one available free-plan slot.
- [ ] Capture and verify a recoverable backup of existing WORK data before any upgrade or migration.
- [ ] Inventory existing portfolio registry, control-centre code and HOST/NODE01 interfaces before creating duplicate systems.

### Stage 1 — Design the ONE control plane
- [ ] Map existing command-centre and portfolio-registry components; reuse rather than duplicate.
- [ ] Define typed service adapters and explicit permission scopes for WORK, BUILDER, HOST, NODE01 and FORTRESS.
- [ ] Define venture-level data and financial boundaries.
- [ ] Build a read-only portfolio/status view before enabling write actions.
- [ ] Add event/audit records for every administrative action.

### Stage 2 — Owner access and execution
- [ ] Restore an authorised owner execution host or approve a costed alternative.
- [ ] Verify host identity, operational status, storage, available memory/CPU, network and backup destination.
- [ ] Preserve WORK data and model cache; upgrade in place only after backup and rollback test.
- [ ] Design phone access through an authenticated IZAKHONO edge/access layer with TLS and explicit device trust.
- [ ] Never expose WORK's localhost service directly to the internet.

### Stage 3 — Integrate and test
- [ ] Integrate existing systems through narrow, documented APIs; no broad shared credentials.
- [ ] Test owner authentication, role boundaries, session expiry and recovery.
- [ ] Test backup restoration, data export, service restart and host replacement.
- [ ] Test no artificial application-level quotas; show physical capacity and any third-party limits honestly.
- [ ] Run security review and resolve critical/high findings before release.

### Stage 4 — Controlled migration
- [ ] Run a non-production pilot with representative portfolio projects.
- [ ] Compare records and verify completeness before any cutover.
- [ ] Obtain owner approval for production release and any external recurring costs.
- [ ] Cut over in reversible stages with rollback procedure and verified fallback.
- [ ] Mark LIVE only after real-world health checks and owner acceptance.

## Current verified blockers

- The enrolled owner laptop `LAPTOP-EM9PHP6R` is offline at the latest infrastructure check.
- SentinelX reported zero connected hosts and one available slot on the Free plan.
- Existing IZAKHONO WORK documentation describes a localhost-only service. It is not currently verified as remotely accessible from the owner's Samsung phone.
- No new paid compute has been provisioned as part of this baseline.
- This document is a migration baseline, not evidence that IZAKHONO ONE is deployed or that data has been migrated.

## Immediate next execution

1. Audit existing repository components for the command centre, portfolio registry, host control plane and security gates.
2. Reuse the best existing implementation and document the integration map.
3. Prepare a minimal read-only ONE shell and acceptance tests in a separate development branch.
4. Wait for an authorised execution host and verified backup before changing the existing WORK installation or enabling remote access.

## Definition of done

IZAKHONO ONE is accepted only when the owner can securely access the unified command centre, inspect and control the portfolio within explicit permissions, build and export projects, see real capacity and costs, recover data, replace execution hosts, and operate without artificial IZAKHONO-imposed usage ceilings — with evidence for every capability and a tested rollback path.


## Existing IZAKHONO ONE implementation discovered during repository audit

The repository already contains `products/izakhono-one/`. This migration therefore **must extend and activate the existing IZAKHONO ONE implementation**, not create a competing product or duplicate control plane.

The existing product documentation establishes:
- a seven-pillar SUPER APP access layer: IZAKHONO SEARCH, CONNECTA, ONE AI, ONE CLOUD, ONE COMMERCE, IZAKHONO NAV and FORTRESS;
- provider-neutral service contracts and prepare-only adapters;
- policy/action preparation, audit correlation IDs and fail-closed dispatch;
- an owned-node production architecture: `IZAKHONO CONTROL -> IZAKHONO NODE -> IZAKHONO ONE`;
- independently deployable BUILDER and FLOW engines connected through owned service bridges;
- a promotion ladder ending in independently verified OWNED LIVE status.

Relevant existing contracts:
- `products/izakhono-one/README.md`
- `products/izakhono-one/COMPLETION-GATES.md`
- `products/izakhono-one/INFRASTRUCTURE-POLICY.md`
- `products/izakhono-one/OWNED-NODE-CONTROL.md`
- `products/izakhono-one/NODE01-RUNBOOK.md`

### Revised execution direction

1. Preserve the existing IZAKHONO ONE architecture and seven-pillar service contracts.
2. Audit its current code, tests, CI results, data dependencies and control-plane integrations before changing implementation.
3. Reconcile the portfolio registry and owner command-centre requirements with the existing ONE service registry; reuse existing sources of truth.
4. Keep IZAKHONO WORK 1.0.0 as the existing owner workspace and integrate it through a narrow authenticated service boundary; do not silently replace its data store or model runtime.
5. Build and test the owner-facing migration path as a reversible, non-production change.
6. Do not claim a working owner interface, secure phone access, node readiness or deployment until each has real test evidence.

The existing product source establishes architecture and code presence, not live operation. Runtime, node-fabric, security, remote access and owner acceptance remain separate verification gates.
