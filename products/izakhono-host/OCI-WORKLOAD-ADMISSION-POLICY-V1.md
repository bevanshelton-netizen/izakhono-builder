# HOST OCI Workload Admission Policy v1

## Scope

This is the first CI-only implementation step for issue #815. It adds a fail-closed admission policy for a future trusted OCI executor. It does **not** launch containers, call a provider, select a runtime, configure credentials, or activate HOST/NAV workers.

## Admission rules

- Workload classes, immutable SHA-256 image digests and network profiles must be explicitly allow-listed by trusted server-side configuration.
- A trusted provenance-verification callback must positively verify the image digest and its provenance. Missing verifier or any non-true result rejects admission.
- The request schema is closed. Unknown fields—including commands, entrypoints, provider URLs, credentials and arbitrary runtime options—are rejected.
- Rootless execution is mandatory. Privileged mode, host network/PID/IPC namespaces, host paths and Docker socket access are rejected.
- CPU, memory and disk limits are positive integers bounded by configured ceilings.
- Persistent data uses a separate named volume at the fixed workload-data mount path. Retention is explicit; deletion requires the separate owner-approved workflow.
- The result is a frozen, provider-neutral admission record. It is not evidence that an executor or workload has started.

## Integration boundary

The policy must be called by a future trusted server-side executor before provisioning. It must not be exposed as a browser-configurable policy API. The existing HOST fixed-task compute worker remains unchanged. No shell execution, Docker socket, provider credentials, production target, DNS/TLS change or public activation is introduced.

## Verification

The test suite exercises allow-list enforcement, provenance fail-closed behavior, closed request fields, isolation requirements, resource ceilings, network policy and persistent-volume retention. CI is required before any follow-on executor integration.


## Signed provenance verifier

The follow-on verifier uses Node.js built-in Ed25519 verification. It accepts only a server-configured trusted-key map and issuer allow-list. The signature covers the exact base64url payload bytes; the parsed statement must bind the expected immutable image digest and workload class, carry a trusted issuer, and fall within the configured age/expiry window. Unknown keys, malformed payloads, invalid signatures, mismatched subjects, expired/future statements and verifier errors all reject. Private signing keys are not stored in this repository.

## Rootless OCI runtime adapter boundary

`runtime/provisioner/oci-runtime-adapter.mjs` adds the HOST-facing adapter implementation. It requires a trusted server-side admission resolver, a fail-closed policy, explicitly configured runtime-target/image/network allow-lists, and an injected OCI engine implementing the documented engine interface.

Before creating a workload, it verifies engine capabilities for rootless operation, cgroup v2 resource enforcement, disk quotas, network isolation and no-new-privileges. It then constructs the container configuration itself:

- immutable image reference pinned to the admitted SHA-256 digest;
- non-root UID/GID, read-only root filesystem, all Linux capabilities dropped and no-new-privileges;
- no privileged mode, host namespaces, host paths, published ports, browser-supplied command or entrypoint;
- bounded CPU, memory, PID and persistent-volume disk quota;
- preconfigured network with an explicit egress policy;
- a separate named persistent volume at the fixed workload-data mount path;
- health check derived from the validated workload record;
- stop/remove operations preserve persistent data; backup/restore are explicit adapter operations with checksum and size validation.

The trusted admission resolver is mandatory. The adapter never reads provenance, image references, provider settings, credentials or container options from browser-controlled workload fields.

## Verification boundary and remaining work

The adapter tests use a deterministic fake engine to verify the configuration sent across the engine boundary and fail-closed behavior. They do **not** prove a real OCI engine enforces these settings. A production-ready engine implementation still needs to be integrated and tested against an approved rootless Podman/OCI runtime with cgroup, quota, network policy and persistent-volume enforcement. The runtime target, registry trust anchors, provider credentials and network policy remain server-side owner-approved configuration. No engine is connected and no production workload is launched by this change.
