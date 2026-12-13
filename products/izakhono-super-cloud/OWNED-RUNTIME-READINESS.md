# IZAKHONO One — owned runtime readiness

## NODE01 capacity telemetry and dispatch gate

The authenticated NODE01 heartbeat now includes a point-in-time resource sample from the agent-visible operating-system view: agent-visible parallelism, effective CPU quota, one-minute host load average (explicitly labelled `host-load-average`), scaled against effective CPU quota as a conservative admission heuristic, effective total/free memory, available-memory percentage, persistent data-volume total/available bytes, available-disk percentage, and sample timestamp. When cgroup v2 controls are mounted, NODE01 reads `cpu.max`, `memory.max`, and `memory.current` and constrains effective CPU/memory capacity to those limits. Unlimited cgroup controls are reported as unlimited, not guessed. When cgroup v2 is absent, the sample explicitly reports that no cgroup-v2 limits were detected. This is telemetry, not a claim about dedicated physical host specifications or guaranteed workload capacity. Cgroup v2 limits are applied when observable; unsupported or malformed cgroup data fails the sample closed. Disk telemetry describes the filesystem backing the agent data directory, which may be a container volume rather than the whole host disk; accelerator capacity is not yet certified.

The scheduler validates effective CPU cores and checks the explicitly scoped host load average against the effective quota (not just the host-visible CPU count). This is a conservative host-load proxy, not a per-container CPU-usage counter; container CPU usage accounting remains a separate verification item. It requires a structurally valid capacity sample no older than 30 seconds, rejects future-dated samples beyond clock tolerance, and applies conservative admission thresholds: load per CPU must not exceed 1.5 and available memory must be at least 20%, and the agent data volume must have at least 10% available space. Missing, malformed, stale, overloaded, or memory-starved samples block both scheduling and dispatch. The accepted sample is recorded with the plan for later audit.

A responsive heartbeat alone is not sufficient for work assignment. Capacity is only established operationally when NODE01 runs on a commissioned host and its reported metrics have been validated against that host's actual resource limits. No host has been commissioned by this code change, and no production capacity is being claimed.

## NODE01 liveness and readiness probes

- `GET /health` is a liveness probe: it confirms that the HTTP process responds. It intentionally does not certify state recovery, capacity, or workload execution.
- `GET /ready` is a readiness probe: it requires configured admin authentication, successfully loaded workload state, and a fresh, structurally valid agent-visible capacity sample. It returns `503` when any dependency is unavailable.
- The readiness response exposes check outcomes, not raw resource totals. The scheduler independently validates the authenticated heartbeat and applies its stricter capacity-admission thresholds before scheduling or dispatch.
- Neither probe establishes that NODE01 is enrolled on a commissioned host or that OCI workloads are executing.

## Purpose

This document governs the transition from repository code to a real, IZAKHONO-controlled Linux execution environment. It is a readiness checklist, not evidence that a cloud server has been purchased, provisioned, or connected.

## Operating decisions

- Canonical first execution-node identity: **NODE01**.
- Intended initial OS: **Ubuntu Server 24.04 LTS**.
- Runtime packaging: OCI containers / Docker Compose initially; keep workloads portable to other OCI-compatible runtimes.
- Source of truth: IZAKHONO-controlled Git repositories, configuration, database exports, object data, DNS records, and deployment procedures.
- No Vercel dependency in the production path.
- No server, subscription, domain, or paid service may be purchased or activated without an explicit budget/approval.
- Managed services may be temporary adapters, never silently treated as IZAKHONO-owned infrastructure.

## Current verified position

- NODE01 is a real IZAKHONO software component and canonical execution-node identity; its Agent Fabric source, tests, and optional OCI runtime adapter are version-controlled.
- IZAKHONO Super Cloud control-plane source and Compose definition exist.
- The Docker OCI execution adapter is opt-in (`OCI_RUNTIME_ENABLED=false` by default); the standard Compose stack does not mount the host Docker socket or activate workload execution.
- The Super Cloud Compose stack has not been certified on a commissioned host.
- The management registry previously returned zero enrolled hosts. This means no host is connected to that management plane; it does not prove that no cloud account or server exists elsewhere. It does not diminish NODE01's status as a real software component.
- No production endpoint, public DNS/TLS route, backup/restore drill, or failover drill is certified by this document.

## Encrypted state backup and restore tooling

Operator scripts are provided under `products/izakhono-super-cloud/ops`:

- `bash backup-state.sh` temporarily stops NODE01 and the scheduler for a consistent snapshot, stages their state volumes on the configured backup filesystem through the isolated Compose `state-ops` service (avoiding the 64 MiB `/tmp` memory limit), validates the archive with the strict Python tar-member validator, encrypts it with age, writes a SHA-256 sidecar, and restores only the services that were running before the backup.
- `bash restore-state.sh` verifies the checksum, decrypts and validates archive paths and member types before destructive changes, creates a fresh encrypted safety backup of the current state, stops the two state-writing engines, restores both volumes from disk-backed staging, fixes their ownership to UID/GID 10001, and restarts only the engines that were running before a successful restore. If restore fails after the engines stop, they remain stopped for operator recovery.
- Python 3 and `age` must be installed on the operator host. Set `AGE_RECIPIENT` to the age public recipient key for backups. For restore, also set `AGE_IDENTITY` to a readable private identity file, `BACKUP_FILE` to the encrypted archive basename, and `CONFIRM_RESTORE=YES`. The restore script also requires `AGE_RECIPIENT` so it can make the pre-restore safety backup.
- Keep the private age identity outside the repository and outside the backed-up volumes. Store encrypted backups off-host using an independently controlled destination and retention policy.
- The Compose `state-ops` service is operator-invoked under the `ops` profile, has no network, and mounts only the two state volumes and the configured backup directory. It is not a continuously running service.

These scripts are code-ready and syntax-checked in CI. They do not prove an off-host backup exists or that a restore has succeeded on a commissioned host. A production release still requires an actual encrypted backup, off-host copy, restore drill, and recorded recovery evidence.

## Host acceptance checklist

Before installing production workloads, record and verify:

1. Provider/account ownership and billing owner.
2. Host ID, region, instance type, vCPU, RAM, disk, network limits, and monthly cost.
3. Ubuntu release and kernel; supported security-update channel.
4. SSH key-only administration, MFA on provider account, least-privilege operator access.
5. Firewall default-deny inbound policy; only approved ingress and administration paths opened.
6. Time synchronisation, hostname, stable addressing strategy, and DNS authority.
7. Docker/OCI runtime version and daemon security configuration.
8. Encrypted secret delivery; no credentials committed to Git or embedded in images.
9. Persistent-volume layout, capacity thresholds, and disk monitoring and verified cgroup v2 CPU/memory limits where applicable.
10. Encrypted off-host backups, retention, restore test, and recovery-point objective.
11. Health monitoring, alert routing, audit log retention, and incident owner.
12. Deployment rollback and a tested recovery procedure.

## Compose safety baseline

The local Super Cloud Compose file deliberately:
- binds the control-plane port to host loopback only;
- keeps PostgreSQL, object storage, and cache off published host ports;
- requires explicit secrets through environment variables;
- persists application and data directories in named volumes;
- runs the control-plane container as a non-root user (Dockerfile) with a read-only root filesystem, dropped Linux capabilities, and no-new-privileges.

Named volumes are persistence, **not backups**. Do not expose the control-plane port directly to the public internet. A future IZAKHONO EDGE ingress must use an authenticated, private route and terminate TLS at the approved edge.

## Release gates

A node or workload may be labelled **LIVE** only after:
- host identity and ownership are recorded;
- the deployment is installed on that host;
- the health endpoint is reachable through the intended route;
- authentication, tenant isolation, and firewall checks pass;
- logs and metrics are visible;
- an encrypted backup is completed and a restore is demonstrated;
- rollback is demonstrated;
- DNS and TLS are verified where public access is required.

Until then use **CODE READY**, **HOST NOT CONNECTED**, or **BLOCKED** as appropriate. Never infer production readiness from a successful build or a running local container.

## No-cost work that can continue before a host exists

- Unit/integration tests and static checks.
- Container build validation in CI.
- Deployment manifests, systemd units, and documented rollback.
- Threat modelling and configuration review.
- Backup/restore scripts tested against disposable local volumes.
- Provider-neutral adapters and migration/export tooling.

Do not generate a real enrollment token until the actual target host and OS are confirmed and the operator is ready to run the installer.

## NODE01 lease and scheduler recovery controls

- The scheduler reads the authenticated `/v1/heartbeat` endpoint before either scheduling or dispatching a workload.
- NODE01 renews its process-liveness timestamp every 10 seconds and reports a 30-second lease. The scheduler rejects a missing, expired, wrong-node, wrong-region, or non-owned lease with `node_capacity_unavailable`.
- A successful lease proves the agent process is responsive; it does **not** prove spare CPU/RAM, OCI execution is enabled, or that a workload has completed.
- Scheduler plans and node-agent workload records are written atomically to separate persistent named volumes. The Compose initialization service assigns those volumes to the non-root engine UID before the services start.
- Restart recovery restores plan and workload records from those volumes. These local records are not off-host backups, and a single JSON-file store is a single-instance baseline—not a multi-scheduler HA database.
- When OCI execution is explicitly enabled, NODE01 inspects persisted workload containers during state recovery and refreshes recorded status. Missing containers are marked `not-found`; the agent does not silently recreate them. This recovery path is covered with a fake runtime in CI, not certified against a commissioned host. OCI execution remains opt-in and must be verified on a commissioned host before any execution claim.


- If the scheduler restarts while a plan is in `dispatching`, it marks that plan `dispatch-outcome-unknown` and does not automatically replay the request. An operator must reconcile the node-agent workload record before retrying, avoiding duplicate workload execution after an ambiguous network/process failure.

## Read-only NODE01 host preflight

Run the repository preflight on the intended Ubuntu host before enrolling the node:

```bash
bash products/izakhono-super-cloud/scripts/node01-host-preflight.sh
```

The script reports OS release, CPU architecture, kernel, systemd state, Node.js version, visible memory and filesystem capacity. It checks Docker daemon access only when `OCI_RUNTIME_ENABLED=true`; registry-only mode does not require Docker access. It performs no installation, account creation, firewall changes, secret handling, or provisioning. A successful result is **preflight passed**, not host acceptance or production readiness.

The preflight deliberately leaves ownership, provider billing, firewall review, secret delivery, persistent-volume selection, encrypted off-host backup, restore evidence, monitoring, DNS/TLS and rollback as documented operator sign-offs. Capture those separately in the host acceptance record. Do not paste secret values or private keys into that record.

## Tenant authorization policy foundation — code only

A provider-neutral policy module now exists at `engines/tenant-authorization.mjs`. It accepts only a principal returned by an injected trusted identity resolver; the resolver contract requires live session validation, signature/issuer/audience/expiry checks, revocation checks, and an explicit verified result. The policy never derives tenant identity from request-body fields. Workload creation takes its tenant scope from the verified principal; resource actions compare the tenant on a resource loaded from trusted persistence.

The policy defines role permissions for OWNER, SECURITY_ADMIN, ANALYST and VIEWER, and covers workload create/read/stop/cancel/logs plus plan lookup. Cross-tenant resources are returned as not-found and audited. Audit persistence failure blocks both allow and deny decisions. Automated tests cover forged body tenant IDs, invalid identity context, role restrictions, all resource action boundaries, cross-tenant denials, identity-provider outage and audit-store outage. The Super Cloud CI workflow runs these tests.

**This is a tested policy primitive, not yet a tenant-facing gateway.** No production identity adapter, token exchange for the `izakhono-super-cloud` audience, durable tenant-resource ownership store, tenant API routes, or end-to-end gateway integration is included by this change. The existing FORTRESS issuer is configured for its current Creator audience; do not reuse Creator access tokens for Super Cloud or change the shared audience in a way that breaks Creator. A dedicated service-audience token exchange or equivalent trusted FORTRESS integration must be implemented before this policy can be wired into production routes. Until then, scheduler and NODE01 admin APIs remain internal-only and multi-tenant production is blocked.

## Tenant authorization boundary — production blocker

The current scheduler and NODE01 APIs are **trusted internal control-plane interfaces**, authenticated with a shared service/admin bearer token. They are not tenant-facing APIs and do not implement per-tenant authorization. The workload ID format may include a tenant prefix, but that prefix is an identifier only; it is not an authorization boundary.

Until a tenant-aware gateway and scoped authorization layer are implemented and tested:

- Never expose scheduler or node-agent admin endpoints directly to customers or the public internet.
- Never issue the shared control-plane token to a tenant, customer application, or browser.
- Tenant identity must be established by the trusted identity layer, not accepted as an unverified request-body claim.
- The gateway must enforce tenant ownership for workload create, read, stop/cancel, logs and plan lookup; cross-tenant access must be denied and audited.
- The node-agent service token must remain limited to trusted internal services on the private network.

Per-tenant authorization, cross-tenant isolation tests, and audit evidence are mandatory release gates before any multi-tenant production use or LIVE designation. The current internal admin-token checks do not satisfy that gate.


## Container CPU accounting

When cgroup v2 `cpu.stat` is available, NODE01 reports cumulative `usage_usec`, `throttled_usec`, `nr_periods`, and `nr_throttled` counters under `containerLimits`. These are monotonic counters since the cgroup was created; they are not instantaneous percentages. CPU utilization and throttling rates must be computed from differences between two valid samples with their timestamps, and a counter reset or cgroup replacement invalidates the interval. Host load average remains a separate host-level proxy. The scheduler does not yet treat these counters as a per-container utilization admission gate; that requires interval-based sampling and reset-safe validation.


### Interval CPU utilization and throttling

The node agent derives interval telemetry from successive cgroup v2 `cpu.stat` samples. `cpuCoresUsed` is the change in cumulative CPU usage divided by elapsed wall time (so values may exceed one core when multiple CPUs are available). `throttledPeriodPercent` is the fraction of scheduling periods in the interval that experienced throttling. The first sample establishes a baseline and returns no interval; non-increasing timestamps, missing counters, or any counter reset also return no interval and establish a fresh baseline. These rates are diagnostic telemetry only: scheduler admission does not yet gate on them. Host load average remains separately labelled and is not represented as container utilization.


### Scheduler CPU-pressure admission gate

When a fresh cgroup v2 interval is available, the scheduler additionally requires a well-formed interval between 250 ms and 120 seconds, measured CPU consumption no greater than 90% of effective CPU quota, and throttled scheduling periods no greater than 20%. If any supplied interval is malformed or exceeds a threshold, both schedule and dispatch are refused. The first sample (no interval yet) may use the existing host-load, memory, and disk gates; this preserves first-contact operation while avoiding treating host load as container CPU usage. The interval is diagnostic/admission telemetry, not a performance guarantee. Thresholds are conservative defaults and should be reviewed against measured workload profiles before production use.
