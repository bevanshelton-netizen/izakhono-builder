# IZAKHONO CORE OS — Mainline Architecture and Execution Plan

**Status:** Architecture baseline for implementation. Not a claim that an installable or production OS is complete.

## 1. Mission

Build an IZAKHONO-owned operating-system family that can progressively replace the everyday roles currently served by Windows, macOS, ChromeOS, Android and (where device access permits) iOS.

The product is not a reskinned desktop or a web dashboard. It must own the user experience, system services, application model, security policy, update/recovery process, device management and developer interfaces. Hardware support and upstream kernel components may be reused under their licences while IZAKHONO builds and controls its own integrated platform.

## 2. Product family

1. **IZAKHONO OS Desktop** — first delivery target; 64-bit PC first, with ARM64 support after hardware qualification.
2. **IZAKHONO OS Server** — headless, immutable-by-default host profile using the same Core services, security and update model.
3. **IZAKHONO Mobile** — Android/AOSP-derived first compatibility path for supported devices; device-specific bootloader, firmware, radio, certification and app-compatibility constraints must be qualified individually.
4. **IZAKHONO Core** — shared system contracts and services, versioned independently from each product shell.
5. **IZAKHONO Distributed Fabric** — optional, consent-based use of participating devices as execution, cache and encrypted-storage resources. It is not a prerequisite for booting or using the OS.

## 3. Ownership boundary

IZAKHONO owns and maintains:
- the product architecture, release engineering, branding and user experience;
- system API contracts, service policy, application catalogue and package integration;
- identity, permissions, privacy controls, audit and device-owner consent;
- update orchestration, rollback, recovery and support tooling;
- the desktop shell, Easy Center, settings, migration assistant and first-party applications;
- build manifests, signed release metadata, provenance, SBOM and hardware qualification records.

Reused upstream components (initially Linux kernel, Debian packages, KDE/Wayland components and selected open-source drivers) remain attributed and governed by their respective licences. No upstream project is represented as IZAKHONO-owned. The long-term objective is to replace or maintain critical components where engineering capacity and hardware support justify it; a from-scratch kernel is a separate multi-year research programme, not a shortcut to a usable first release.

## 4. Core architecture

| Layer | IZAKHONO-owned responsibility | Initial implementation boundary |
|---|---|---|
| Boot and trust | Verified boot policy, signed boot artifacts, recovery entry and device identity | UEFI/Secure Boot-compatible Linux boot chain; signing and key custody must be designed before release |
| Kernel and drivers | Hardware abstraction, kernel configuration, driver qualification | Supported upstream Linux kernel and licensed drivers; maintain a controlled patch set |
| System base | Immutable system image, service definitions, user/session model | Debian-derived base initially; evaluate image-based atomic updates before choosing the stable format |
| Service supervisor | Start/stop, dependency graph, health, restart limits, safe mode | systemd integration with IZAKHONO policy and service catalogue |
| Storage | User data layout, encryption policy, snapshots, recovery and migration | Existing mature filesystems and LUKS encryption first; IZFS is a future compatibility/API and management layer, not a premature filesystem rewrite |
| Networking | Wi-Fi, Ethernet, VPN, firewall, DNS and privacy-visible network ledger | NetworkManager/systemd-networkd adapters with IZAKHONO policy and UI |
| Application platform | Signed packages, app permissions, install/update/uninstall and compatibility | Native packages + Flatpak + web apps behind one IZAKHONO catalogue; no arbitrary privileged app installs |
| Desktop shell | Easy Center, launcher, settings, notifications, accessibility and localisation | KDE/Wayland foundation with IZAKHONO shell and design system |
| Identity and security | Local-first accounts, least privilege, device trust, FORTRESS integration | Local use without cloud identity; FORTRESS is optional for managed/connected features and must not be a boot dependency |
| Update and recovery | Signed updates, staged rollout, rollback, recovery image and restore | Build immutable release artifacts and verify rollback before automatic updates |
| Developer platform | SDK, system APIs, app packaging, emulator/VM and test harness | Versioned IZAKHONO APIs and reproducible development images |
| Distributed fabric | Optional node agent, workload consent, quotas, revocation and isolation | Disabled by default; only explicitly approved workloads/resources may be contributed |

## 5. Operating principles

- **Local-first:** core boot, login, files, settings and basic apps work without an IZAKHONO cloud account or internet connection.
- **Privacy guarantee:** no behavioural telemetry, ad IDs, profiling, hidden analytics or silent diagnostic uploads. Any necessary network destination is documented and user-visible.
- **Owner control:** the device owner can inspect, limit, pause and revoke every optional background task and distributed-resource contribution.
- **No lock-in:** user data export, documented formats, reversible migration and recovery are mandatory.
- **Accessibility and global reach:** keyboard-first navigation, screen-reader support, high contrast, scalable UI, RTL, Unicode and localisation are release requirements.
- **Security by default:** least privilege, sandboxed apps, signed artifacts, vulnerability response, encrypted user data and auditable updates.
- **Evidence-led claims:** source tests, ISO creation, VM boot, hardware support, installation, update/rollback and public release are separate acceptance states.

## 6. Delivery sequence

### Phase 0 — Recover and reconcile the existing alpha

The earlier OS alpha exists on branch `feat/izakhono-os-alpha` and PR #132. Its branch is substantially behind and diverged from current `main` (65 commits ahead, 4,761 behind at the time this baseline was created). Do not merge that branch or rebase it blindly. Review its source and history, then selectively port reviewed components into a fresh mainline-based implementation. Preserve its privacy, Easy Center and migration work where it passes current checks.

### Phase 1 — Desktop bootable engineering alpha

- Create a current-mainline OS source tree and pinned build environment.
- Keep security repositories enabled; never disable security updates to make an image build pass.
- Produce an amd64 live ISO with checksum, SBOM, source manifest and signed release metadata.
- Run automated source/privacy/licence checks and ISO structural checks.
- Boot the ISO in a disposable VM; verify login, desktop, storage, networking, audio, app catalogue, shutdown and reboot.
- Test on real hardware only after VM acceptance; installation must be non-destructive by default.

**Exit gate:** reproducible build record, verified ISO checksum, successful VM boot and recovery, privacy gate pass, no critical/high unresolved security issue.

### Phase 2 — Installer, storage and recovery

- Guided install with explicit target-disk confirmation and a clear destructive-action warning.
- Optional full-disk encryption and documented recovery-key handling.
- Safe dual-boot detection; no partition changes without explicit confirmation.
- Snapshot/rollback or equivalent atomic update strategy.
- Recovery environment and tested restore procedure.
- Migration assistant with dry-run, conflict report, copy verification and rollback; never delete source data automatically.

### Phase 3 — First-party Core and desktop experience

- IZAKHONO service catalogue and supervisor policy.
- Unified app catalogue and permission prompts.
- Settings, network ledger, update center, privacy center and accessibility controls.
- Local SDK, system API compatibility rules and app packaging.
- Local help and optional on-device AI, with cloud processing clearly identified and explicitly invoked.

### Phase 4 — Server edition and distributed fabric

- Headless profile using the same signed Core release.
- Hardened enrollment and FORTRESS trust integration.
- Optional distributed agent for explicitly opted-in devices, with resource quotas, isolation, revocation, workload receipts and failure recovery.
- Keep NODE01 as a logical software identity; physical/virtual execution hosts are separate resources.

### Phase 5 — Mobile edition

- Start with a supported AOSP-derived build and a short, named device compatibility matrix.
- Verify bootloader unlockability, verified boot, firmware availability, radio/camera/GPU/audio support, security patch process and recovery before naming any device supported.
- Build IZAKHONO mobile shell, permissions, app distribution, privacy and sync.
- Do not claim iOS replacement on locked Apple hardware; that requires platform-owner cooperation or a different hardware strategy.

### Phase 6 — Reduce upstream dependence

Replace selected userland and platform components only when there is a demonstrated product/security benefit and a tested migration path. Maintain a controlled kernel patch set and upstream driver compatibility. A new kernel is pursued as a distinct research track with its own hardware, driver, security and maintenance budget.

## 7. Immediate implementation backlog

P0:
1. Reconcile PR #132 source against current main without merging its stale branch.
2. Add current-mainline build scripts and source/privacy/licence validation.
3. Build the first ISO in CI or an authorized build environment.
4. Add VM boot acceptance and artifact hashing.
5. Fix any disabled security repository or unpinned dependency in the inherited build recipe before calling the build releasable.

P1:
1. Installer and non-destructive disk preflight.
2. Encryption and recovery-key workflow.
3. Signed update channel, staged deployment and rollback.
4. Hardware compatibility inventory and test matrix.

P2:
1. IZAKHONO Core APIs and service policy.
2. Server profile.
3. Mobile device feasibility matrix and AOSP prototype.
4. Distributed Fabric opt-in agent and consent controls.

## 8. Release status vocabulary

- **DESIGNED:** architecture and contracts documented.
- **SOURCE BUILT:** source and build scripts exist.
- **IMAGE BUILT:** an ISO artifact exists and its digest is recorded.
- **VM VERIFIED:** image boots and passes the defined virtual hardware suite.
- **HARDWARE VERIFIED:** named physical devices pass the published test matrix.
- **INSTALLER VERIFIED:** install, dual boot and recovery pass on named devices.
- **BETA:** signed updates, rollback, support, accessibility, localisation and security review pass.
- **RELEASED:** signed public artifacts, published compatibility matrix, support/recovery documentation and release approval exist.

No stage implies the next. A successful CI run is not proof of an installable or production-ready operating system.

## 9. Safety and authorization

This architecture work authorizes source, tests, documentation and CI-only implementation. It does not authorize paid infrastructure, device purchases, production DNS changes, remote disk operations, firmware flashing, bootloader unlocking, destructive installation, customer-data migration or public release. Those actions require a separate explicit owner approval and a recoverable test plan.
