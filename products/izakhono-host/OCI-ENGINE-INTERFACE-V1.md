# HOST OCI Engine Interface v1

## Purpose

This document defines the trusted engine boundary consumed by `runtime/provisioner/oci-runtime-adapter.mjs`. The engine is a server-side implementation detail. It is not selected by a browser request, and it is not NODE01. NODE01 remains the persistent logical software identity; the engine is a replaceable execution mechanism managed by HOST.

The interface is intentionally provider-neutral. A concrete implementation may use a rootless Podman API or another OCI runtime, but it must pass the same security and lifecycle tests.

## Required engine methods

The engine object must implement every method below. Methods must be asynchronous, idempotent where indicated, and must reject if the underlying runtime cannot enforce the requested controls. Every target-scoped operation receives a server-resolved opaque `targetRef`; it must not accept a provider URL or target selection from a workload request.

### inspectHostCapabilities()

Returns a trusted capability record. The OCI adapter fails closed unless all are exactly true:

- `rootless`: runtime operates in an unprivileged user namespace;
- `cgroupV2`: CPU, memory and PID controls are enforceable;
- `diskQuota`: persistent volume quota is actually enforced, not merely recorded;
- `networkIsolation`: the selected pre-created network and egress policy are enforced;
- `noNewPrivileges`: the runtime can enforce no-new-privileges.

A configuration flag or static claim is not proof. The concrete engine implementation must inspect the actual runtime and backing filesystem/network setup.

### ensurePersistentVolume({ name, labels, quotaBytes, idempotencyKey })

Creates or resolves a named persistent data volume for `targetRef` with the exact byte quota. It must not silently ignore or round the quota upward. A repeated idempotency key must resolve to the same volume and configuration. It must not delete an existing volume on retry.

### createContainer(config)

Creates a stopped container for `targetRef` with the exact adapter-generated configuration. Required properties include:

- digest-pinned image reference;
- fixed non-root UID/GID;
- read-only root filesystem;
- all capabilities dropped;
- no-new-privileges;
- privileged=false and host network/PID/IPC disabled;
- bounded CPU, memory and PID count;
- an allow-listed pre-created network and its enforced egress policy;
- no published host ports;
- no host path or engine socket mounts;
- only the dedicated persistent volume at the fixed workload-data path;
- bounded, noexec/nosuid/nodev temporary filesystem;
- health check from the validated workload contract;
- no user-controlled command, entrypoint, environment, mount or runtime option.

It must return an opaque container ID. It must not pull a mutable tag or substitute a different image digest.

### startContainer({ containerId, idempotencyKey })

Starts only the previously created container on `targetRef`. Must be replay-safe.

### inspectContainer({ containerId })

Returns `{ running, healthy, imageDigest }` for `targetRef`. `imageDigest` must be the digest observed from the runtime, not copied from the create request. Health must be an independent runtime observation of the configured health check.

### stopContainer({ containerId, timeoutSeconds, idempotencyKey })

Stops the container on `targetRef` with a bounded timeout. Does not delete persistent data.

### removeContainer({ containerId, preserveVolumes, idempotencyKey })

Removes only the ephemeral container on `targetRef`. The adapter always requests `preserveVolumes: true`. Volume deletion is a separate owner-approved operation and is not implemented by this interface.

### backupVolume({ volumeName, idempotencyKey })

Creates an independently stored backup of the volume on `targetRef` and returns `{ backupId, sha256, bytes }`. The checksum and byte count must describe the actual stored backup. The backup must not reside solely inside the volume being backed up.

### restoreVolume({ volumeName, backupId, idempotencyKey })

Restores the named persistent volume on `targetRef` from an independently stored backup. The adapter supplies the expected SHA-256 and byte count from the approved backup record. The engine must validate backup identity and integrity before replacing data and return the actual restored SHA-256 and byte count; the adapter compares both values and fails if either differs. A restore must not silently overwrite unrelated volumes.

## Trust and configuration boundary

- The engine object is injected by trusted HOST server configuration.
- Runtime target IDs, image registry bases, digest allow-lists and network profiles are server-side configuration.
- The OCI adapter requires a trusted admission resolver. It never reads provenance or execution options from the workload request.
- Provider credentials, if a future engine needs them, must be stored outside source control and outside workload records; they must never be returned in errors or audit evidence.
- No browser-controlled value may select an engine binary, socket, endpoint, provider, command, image tag, network or mount.
- No provider enrollment, spend, production runtime binding, DNS/TLS change or public activation is implied by this interface.

## Required real-engine acceptance tests

A fake engine is suitable for deterministic unit tests but cannot satisfy engine acceptance. Before binding HOST to a real runtime, test on the actual rootless engine and backing filesystem/network:

1. prove rootless execution and absence of privileged/host namespace access;
2. demonstrate CPU, memory, PID and disk limits by exceeding each limit in a harmless test workload;
3. demonstrate network egress restrictions and absence of published host ports;
4. prove the root filesystem is read-only and only the dedicated persistent volume is writable;
5. verify the running image digest independently;
6. stop/remove the container and prove the data volume survives;
7. create an external backup, verify checksum/size, destroy the disposable runtime, restore and verify the data;
8. prove repeated operations are idempotent and interrupted operations recover safely;
9. verify audit records contain opaque resource IDs and evidence but no secrets.

Until all tests pass, the engine is not an approved NAV runtime provider and public activation remains disabled.

## Podman CLI bridge status

`runtime/provisioner/podman-cli-engine.mjs` is the first concrete transport implementation. It invokes a server-approved Podman connection through Node's `execFile` (no shell) and implements the OCI engine method boundary. The target connection name is server-configured and never supplied by the workload.

The bridge intentionally requires two additional trusted host services before it can be used for real workloads:

- `ensureQuotaVolume`: a host-side volume/quota provisioner that creates or verifies the exact volume quota and returns evidence `{ name, quotaBytes, enforced: true }`. Podman volume labels are metadata, not quota enforcement; the bridge does not treat them as proof.
- `backupProvider`: an independent backup/restore service that returns integrity evidence. A local Podman volume export alone is not considered a durable independent backup.

Before container creation, `verifyHostPolicy` must return verified, target-specific evidence for rootless operation, cgroup v2, exact volume quota, the configured network and matching egress policy, and no-new-privileges. The bridge rejects mismatched evidence.

The bridge and injected-runner tests validate argument construction and fail-closed behavior only. They do not constitute real Podman host acceptance. No approved HOST target connection, quota service, backup service, network policy, or production runtime binding is configured by this change.