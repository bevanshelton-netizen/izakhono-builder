# HOST Rootless OCI Engine Operator Acceptance Runbook v1

## Status and purpose

This runbook is the controlled hand-off between HOST's provider-neutral OCI adapter and a real rootless OCI execution service. It defines the evidence required before any runtime target can be enabled.

**This is not a NODE01 machine-enrolment procedure.** NODE01 is persistent software identity. The execution host is a separate, replaceable HOST-managed runtime substrate. A temporary CI Software NODE is not a production runtime.

No step in this document authorises provider enrolment, infrastructure expenditure, credential creation, production provisioning, DNS/TLS changes, or public activation.

## Acceptance sequence

### 1. Establish the execution substrate

The infrastructure owner must identify and approve the execution environment, operating account, region, capacity, cost ceiling, maintenance owner, backup destination, and recovery contact before provisioning.

The host must provide:

- Linux with cgroup v2 mounted and delegated to the rootless service account;
- a supported rootless Podman/OCI runtime and pinned runtime version;
- a dedicated unprivileged service identity (never root);
- a private local engine API socket with filesystem permissions limited to the HOST service identity; no unauthenticated TCP API;
- a backing filesystem whose project/user quota feature is enabled and independently measurable;
- an approved firewall/network policy mechanism capable of enforcing per-network egress restrictions;
- encrypted persistent storage and a separate backup destination;
- time synchronisation, security updates, monitoring, and auditable administrative access.

Record host image/version, kernel, cgroup mode, runtime version, filesystem type/options, quota mechanism, network backend, and operator approval reference. Do not record credentials or private keys in evidence.

### 2. Prove rootless execution

Run the runtime under the dedicated unprivileged account. Capture runtime inspection output showing rootless mode and the service UID. Verify the runtime cannot access host PID/network namespaces, privileged mode, host devices, host filesystem paths, or the engine socket from inside a workload.

A rootless=true configuration setting alone is insufficient. The acceptance record must include observed runtime and namespace evidence.

### 3. Prove kernel resource enforcement

On a disposable test workload, deliberately exceed each configured limit using bounded probes:

- CPU quota: demonstrate throttling at the configured ceiling;
- memory: demonstrate the cgroup memory ceiling and controlled OOM behaviour;
- process count: demonstrate the PID ceiling;
- persistent disk: write until the exact volume quota is reached and verify writes fail without consuming host filesystem capacity beyond the quota.

Capture cgroup values and before/after measurements. A value echoed from configuration is not evidence of enforcement. If the filesystem/runtime cannot enforce an exact quota, diskQuota must remain false and HOST must reject provisioning.

### 4. Prove network isolation

Use a disposable workload and controlled test destinations. Verify:

- no published host ports;
- no host network namespace;
- only the approved pre-created network is attached;
- approved destinations are reachable only where policy permits;
- prohibited destinations, metadata endpoints, lateral workload networks, and arbitrary internet egress are denied;
- DNS behaviour follows the approved policy;
- the effective firewall/routing rules match the policy version recorded by HOST.

Record the observed policy version and test results. A network name or policy label is not proof that firewall rules are active.

### 5. Prove filesystem and process isolation

From a disposable workload, verify:

- root filesystem writes fail;
- only /var/lib/izakhono/workload-data is writable as persistent storage;
- /tmp is bounded and mounted noexec, nosuid, and nodev;
- all Linux capabilities are dropped;
- no-new-privileges is active;
- the process runs as the fixed non-root UID/GID;
- no host paths, devices, namespaces, sockets, or credentials are visible.

### 6. Prove image identity

Pull only an allow-listed immutable digest. Inspect the created and running container independently and compare the observed content digest with the admission record and durable release digest. Any mismatch blocks start and marks the target unhealthy.

Do not accept mutable tags as workload identity. Do not let a workload request select a registry, image, command, entrypoint, or runtime option.

### 7. Prove persistent data and recovery

Using disposable data only:

1. create the named volume with its exact enforced quota;
2. write a known test dataset and calculate SHA-256 and byte count;
3. create a backup outside the source volume;
4. verify the stored backup checksum and size;
5. stop and remove the ephemeral container while preserving the volume;
6. prove the data remains present and unchanged;
7. restore into a clean disposable volume from the independent backup;
8. verify the restored checksum and byte count;
9. repeat operations with the same idempotency keys and prove no duplicate resources or destructive side effects.

A backup stored only inside the volume it protects is not an acceptable backup.

### 8. Run the HOST real-engine conformance suite

Run the OCI adapter and worker integration suites against the concrete engine implementation, then run the real-engine acceptance probes above on the actual target. Fake-engine tests remain unit tests and do not satisfy this gate.

The acceptance report must include:

- host and runtime identity (non-secret);
- exact runtime and kernel versions;
- cgroup, storage quota, and network enforcement evidence;
- image digest observed from the running container;
- persistent volume and backup evidence;
- test command/version, timestamps, pass/fail outcomes, and immutable log/artifact references;
- reviewer and owner approval references;
- unresolved exceptions and remediation.

Any missing, stale, unverifiable, or failed evidence leaves the target disabled.

### 9. Enable a HOST runtime target only after approval

Only after all acceptance tests pass may an authorised operator add a server-side runtime target mapping. The mapping must use an opaque target ID and a private engine reference. It must not expose socket paths, endpoints, credentials, or provider selection to browsers or workload records.

HOST must then perform a controlled non-production deployment and recovery rehearsal before any production NAV binding is considered.

Production binding, spending, provider enrolment, DNS/TLS changes, and public activation each require their own explicit owner approval. Passing this runbook does not grant those approvals.

## Required final decision

The target may be marked ACCEPTED FOR NON-PRODUCTION HOST TESTING only when every mandatory proof is attached and reviewed. It may not be described as production-ready or public/live until separate production acceptance and activation gates are satisfied.
