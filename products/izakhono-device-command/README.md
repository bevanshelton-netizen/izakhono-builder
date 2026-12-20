# IZAKHONO DEVICE COMMAND

**Product:** IZAKHONO DEVICE COMMAND  
**Version:** 0.1.0 architecture and policy-engine foundation  
**Portfolio:** IZAKHONO AFRICA  
**Operating model:** personal devices first; commercial multi-tenant management next  
**Control model:** analyse automatically; require owner approval before changes

## Purpose

A privacy-first Android device-management platform with an IZAKHONO-owned control plane, an Android companion prototype, a device inventory and recommendation engine, an approval queue, and an append-only audit design.

NODE01 is the software-defined IZAKHONO infrastructure identity. It is not a physical device, server, laptop or VM. Runtime substrates are separately named, replaceable execution environments.

## v0.1 implemented in this repository

- A deterministic action catalogue; arbitrary shell commands are not supported.
- Package classification that defaults unknown/system packages to review, not removal.
- A conservative protected-package denylist for critical Android, Google and Samsung components.
- Owner approval for destructive actions; optional organisation-wide dual control for commercial fleets.
- Device-bound dispatch and explicit completion outcomes, including `user_declined`.
- Audit-event contract.
- Node.js test suite authored for protected packages, approval gates, API access and action-state transitions; execution remains a release gate.

## Product architecture

1. **DEVICE COMMAND Console** — responsive web/PWA for device fleet, inventory, health, recommendations and approvals.
2. **Android Companion** — Kotlin prototype for local inventory and user-confirmed uninstall requests; secure pairing and signed remote tasks remain future milestones.
3. **Policy Engine** — risk classification, protected-package rules, approval and dual-control checks.
4. **FORTRESS Identity** — authenticated owner/admin identity, short-lived device credentials, key rotation, rate limits and revocation.
5. **NODE01 Control Plane** — logical software identity hosting the control-plane services on the currently approved IZAKHONO runtime substrate.
6. **Event/Audit Store** — tenant-isolated devices, inventories, proposals, approvals, action results and append-only audit events.
7. **Adapter Layer** — Android public APIs first; optional Shizuku/Sui UserService adapter for owner-authorised package actions; Android Enterprise Device Owner / Managed Google Play for enrolled business devices.
8. **Package-management experience** — Canta-inspired installed-app inventory, protected-package rules, review queue, owner-approved disable/enable and user-mediated uninstall. IZAKHONO uses its own product identity, policy and interface; no Canta branding or assets are copied.

## Android capability boundaries

Android's security model remains authoritative. A normal consumer app cannot silently uninstall or disable arbitrary system packages, grant itself privileged permissions, or bypass the user's consent. The companion uses public Android APIs and user-mediated system screens where required. Advanced operations require the relevant OS-granted capability or a properly provisioned Android Enterprise device-owner deployment. Shizuku is an optional adapter, not a hidden privilege bypass and not a required platform dependency.

## Approval lifecycle

`proposed → pending_approval → approved → dispatched → succeeded | failed | cancelled | user_declined`

Read-only operations such as inventory refresh may be queued without destructive approval. Any app disable/uninstall is separately approved by the owner/admin, then confirmed through the Android system UI or an authorised enterprise policy. Personal devices allow the owner to approve their own actions; commercial organisations can enforce a separate approver through dual-control policy. Every transition is auditable.

## Shizuku and Canta capability scope

DEVICE COMMAND combines the package-management workflow users value in Canta with an optional Shizuku/Sui execution adapter. The standard Android path remains available without Shizuku. Advanced package actions require the owner to start Shizuku/Sui, grant DEVICE COMMAND permission, review the exact package and approve the operation. The adapter will use a typed Shizuku UserService contract rather than the deprecated text-oriented newProcess interface; no arbitrary shell input or command strings are accepted. Shizuku's effective authority depends on whether its server is running with ADB or root/Sui privileges, and some operations may be unavailable under ADB. On Android 11+, the owner can start Shizuku using on-device Wireless Debugging; the app will not require an external computer.

Canta-inspired functions are implemented as IZAKHONO-owned features: app inventory, package classification, protected-component exclusions, review/recommendation, owner-approved disable/enable, user-mediated uninstall, bulk selection with a per-package approval preview, and recovery guidance. Remote execution remains blocked until device authentication, signed command envelopes, replay protection and audit-backed dispatch are accepted.

## Phased delivery

- **P0 — policy foundation:** source implemented; automated test execution pending.
- **P1 — secure control plane:** FORTRESS authentication integration, tenant-aware persistence, pairing, revocation, audit API.
- **P2 — Android companion:** device enrolment, inventory, package metadata, battery/storage diagnostics, local confirmation UI.
- **P3 — approval and execution:** owner approval console, signed action envelope, allow-listed Android adapters, rollback/recovery guidance.
- **P4 — commercial fleet:** organisation tenancy, roles, policy templates, fleet reporting, billing and support.

## Additional source scaffolds

- `console/`: mobile-first command-centre shell; disconnected until FORTRESS authentication and the API endpoint are configured.
- `android/`: native Kotlin companion prototype for local inventory and Android-confirmed uninstall requests. It is not yet paired or remotely managed.
- `src/api/handler.mjs`: framework-neutral API handler requiring injected production authentication and persistence adapters.
- `src/security/pairing.mjs`: one-time challenge and RSA-PSS proof-of-possession primitives.
- `src/postgres-store.mjs`: injected PostgreSQL adapter for tenant-scoped device registration, one-time challenge storage, atomic pairing completion, hashed credential persistence and append-only hash-chained audit events.
- `test/postgres-store.test.mjs`: transaction, replay, state-mismatch and tenant-bound challenge tests.
- `PAIRING-PROTOCOL.md`: secure enrolment sequence and remaining production gates.
- `migrations/0001_initial.sql`: PostgreSQL reference schema; not yet applied to a live database.

## Not yet claimed

A debug APK has been built and published as a short-lived CI artifact; it is not release-signed or installed on a device. The Android build and unit/API tests have passed on the earlier Shizuku read-only increment. The current package enable/disable increment is awaiting its own CI acceptance. No live API, production database, public URL, NODE01 worker registration, complete device pairing, remote execution or commercial fleet is claimed as deployed. Each requires implementation and separate acceptance evidence.

## Local verification

Automated policy and API tests run in GitHub Actions. For a local source checkout, run:

```sh
node --test products/izakhono-device-command/test/core.test.mjs
```


## Durable pairing increment — 2026-12-19

The `src/postgres-store.mjs` adapter now implements organisation-scoped device reads/registration, pending-device challenge insertion, and pairing completion in one PostgreSQL transaction. Completion atomically consumes the one-time challenge, locks and rechecks the pending device, inserts only the credential hash plus public key, transitions the device to `paired_pending_activation`, and appends a hash-chained audit event. Invalid, expired, replayed or state-mismatched pairing attempts roll back. Tests are included in the Device Command CI suite. This remains an adapter implementation: no production database has been provisioned or migrated, no live FORTRESS identity is connected, and the Android app is not yet wired to the API.


## Local action audit increment — 2026-12-20

The Android companion now records owner-confirmed package enable/disable attempts in an app-private AES-GCM encrypted event file. The encryption key is generated and retained by Android Keystore. Events include timestamp, action, package, Shizuku runtime identity, package state before/after and the operation result. A local audit viewer displays recent entries. This provides encrypted local evidence, not a tamper-proof log or central FORTRESS audit. Remote audit ingestion remains disabled until authenticated NODE01 services are implemented and accepted.
