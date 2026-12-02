# Contabo-First Provisioning Gate — 2026-12-02

## Existing owned-first target discovered
The repository already defines `CONTABO-VPS-01` as a replaceable external-resilience execution target:
- Provider: Contabo
- Profile: `plus8` / product `V161`
- Expected capacity: 8 vCPU, 24 GB RAM, 450 GB NVMe, 1 Gbit/s
- OS: Ubuntu 24.04 LTS
- Status: `PROVISIONABLE`
- Public traffic: disabled
- Data source of truth: false

This is a **provisionable profile**, not evidence that a VPS exists or is running. Read-only account inventory must run before provisioning to avoid creating a duplicate.

## Existing bootstrap
- `infra/contabo/inventory.sh`: OAuth + paginated GET-only instance inventory.
- `infra/contabo/provision.sh`: creates the selected VPS profile after credentials, image ID, SSH key IDs, region and period are supplied; it checks for an existing instance by display name first.
- `infra/contabo/cloud-init.yaml`: Ubuntu hardening, Docker/Compose, UFW, fail2ban, unattended security updates and runtime directories.
- `infra/contabo/deploy-stack.sh`: immutable release directories, digest-pinned images, preflight, atomic current-release pointer and rollback attempt.

## Required owner-controlled inputs
Contabo API credentials, verified Ubuntu 24.04 image ID, SSH key IDs, region and billing period are not present in the repository inventory. They must be supplied from the owner's secure secret store. Never place them in source, migration CSVs or ChatGPT.

## Provisioning gate
Do not create a paid instance until:
1. The read-only account inventory is complete.
2. The owner confirms the account and billing period.
3. The selected product/price is shown and approved.
4. The image and SSH keys are verified.
5. The create request is run once, then the returned instance ID/IP are recorded.

## Runtime deployment gate
A VPS creation is not a live IZAKHONO deployment. After provisioning:
- Verify SSH and OS identity.
- Verify Docker/Compose, host health endpoint and storage.
- Configure root-only runtime secrets.
- Pin and verify every image digest.
- Deploy an immutable release and verify health/rollback.
- Bind NODE01 (software identity) to the actual runtime host via the runtime-binding contract.
- Keep public traffic disabled until EDGE/TLS/DNS and app acceptance tests pass.

## Migration wave plan
1. Repository Fabric + object storage + metadata service.
2. Deployment runtime and release registry.
3. Small static/non-critical project pilot.
4. Applications sharing `izakhono-builder` source.
5. Projects sourced from `Downloads` and `SHELTON-FORTRESS`.
6. Projects with unknown/no Git source after source archive and configuration recovery.
7. Supabase data and auth/storage migration only after per-project data inventory and backup verification.

Do not delete GitHub/Vercel sources or switch production domains until each project has a verified owned deployment and tested rollback.
