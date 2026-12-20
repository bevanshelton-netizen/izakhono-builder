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
- FORTRESS RSA-PSS/SHA-256 signed command-envelope primitive with short expiry, tenant/device binding and payload-integrity checks.
- Android envelope-verification component and durable SQLite replay ledger; neither is yet connected to a live transport or action dispatcher.
- Audit-event contract.
- Node.js test suite authored for protected packages, approval gates, API access and action-state transitions; execution remains a release gate.

## Product architecture

1. **DEVICE COMMAND Console** — responsive web/PWA for device fleet, inventory, health, recommendations and approvals.
2. **Android Companion** — Kotlin prototype for local inventory and user-confirmed uninstall requests; secure pairing and signed remote tasks remain future milestones.
3. **Policy Engine** — risk classification, protected-package rules, approval and dual-control checks.
4. **FORTRESS Identity** — authenticated owner/admin identity, short-lived device credentials, key rotation, rate limits and revocation.
5. **NODE01 Control Plane** — logical software identity hosting the control-plane services on the currently approved IZAKHONO runtime substrate.
6. **Event/Audit Store** — tenant-isolated devices, inventories, proposals, approvals, action results and append-only audit events.
7. **Adapter Layer** — Android public APIs first; optional Shizuku adapter for advanced personally owned devices; Android Enterprise Device Owner / Managed Google Play for enrolled business devices.

## Android capability boundaries

Android's security model remains authoritative. A normal consumer app cannot silently uninstall or disable arbitrary system packages, grant itself privileged permissions, or bypass the user's consent. The companion uses public Android APIs and user-mediated system screens where required. Advanced operations require the relevant OS-granted capability or a properly provisioned Android Enterprise device-owner deployment. Shizuku is an optional adapter, not a hidden privilege bypass and not a required platform dependency.

## Approval lifecycle

`proposed → pending_approval → approved → dispatched → succeeded | failed | cancelled | user_declined`

Read-only operations such as inventory refresh may be queued without destructive approval. Any app disable/uninstall is separately approved by the owner/admin, then confirmed through the Android system UI or an authorised enterprise policy. Personal devices allow the owner to approve their own actions; commercial organisations can enforce a separate approver through dual-control policy. Every transition is auditable.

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
- `PAIRING-PROTOCOL.md`: secure enrolment sequence and remaining production gates.
- `migrations/0001_initial.sql`: PostgreSQL reference schema; not yet applied to a live database.

## Not yet claimed

No Android APK, successful Android build, live API, production database, public URL, NODE01 worker registration, complete device pairing, remote execution or commercial fleet is claimed as deployed. Each requires implementation and separate acceptance evidence.

## Local verification

Tests are authored but have not been executed in a verified build environment. Run:

```sh
node --test products/izakhono-device-command/test/core.test.mjs
```

## Durable command delivery foundation

- migrations/0005_device_command_queue.sql adds tenant/device-bound durable command records, expiry, delivery leases and one-command-per-proposal enforcement.
- src/storage/postgres-command-queue.mjs signs and enqueues approved commands transactionally, leases commands to the matching active device, retries bounded deliveries and atomically records acknowledgements, proposal outcomes and audit events.
- API routes expose authenticated device polling and acknowledgements; the Android client signs those requests and verifies the FORTRESS envelope before handing it to a future action adapter.
- Delivery and execution remain separate. The Android action dispatcher, real PostgreSQL integration, key provisioning/rotation and live runtime composition remain release gates.

## Android action boundary

AndroidCommandActionAdapter accepts only verified envelopes and prepares read-only work or a user-mediated Android uninstall confirmation. It blocks protected packages, incorrect system-app targeting and APP_DISABLE until verified Android Enterprise Device Owner provisioning exists. It does not launch intents or silently change packages.

## Trust and build gates

The Android companion includes a manual owner-confirmed FORTRESS public-key pinning screen and a runtime assembler that refuses command polling until the device is paired and a trust key is pinned. A dedicated GitHub Actions Android debug-build workflow has been added. Its run is queued; no successful Android build or APK artifact has yet been verified.
