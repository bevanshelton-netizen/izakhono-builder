# NODE01–HOST Execution Contract v1

Status: normative architecture contract; implementation is incremental and production activation remains disabled.

## 1. Identity

NODE01 is the stable logical identity of IZAKHONO software. It is not a machine, VM, server, hostname, cloud instance, container host or hardware asset. The identity persists when execution environments are replaced, migrated, scaled or retired.

## 2. Responsibility boundary

- NODE01 identifies the software node and its governed capabilities.
- IZAKHONO HOST is the control plane responsible for workload admission, runtime binding, execution lifecycle, health evidence, persistent-data lifecycle, backup/restore and controlled activation.
- A runtime provider supplies an execution environment behind a trusted HOST adapter. Provider-specific identifiers remain runtime metadata and never become NODE01 identity.
- NAV is a HOST-managed workload assigned to logical_node_id NODE01.

## 3. Required workload record

Every workload record must retain distinct fields:

- `logical_node_id`: stable software identity (for NAV, `NODE01`).
- `runtime_target_id`: optional opaque identifier for an approved HOST runtime binding; never `NODE01`.
- `release_digest`: immutable SHA-256 release identity.
- `state`: durable lifecycle state, defaulting to `REQUESTED`.
- `public_live`: false until all required acceptance evidence and owner approvals exist.

A workload may be planned before a runtime target is configured. It must remain queued and non-live until a trusted server-side binding is approved and resolves successfully.

## 4. HOST execution lifecycle

1. Admit only a validated workload class, immutable release digest and closed request schema.
2. Resolve the runtime target only from trusted server-side configuration; never from browser-supplied provider URLs, commands, credentials or runtime options.
3. Require an adapter implementing `resolveTarget`, `provision`, `deploy`, `inspect`, `stop`, `destroy`, `backup` and `restore`.
4. Use bounded requests, replay-safe idempotency keys, durable workload records, lease-fenced workers and bounded retries.
5. Verify the deployed release digest and independent health state after deployment.
6. Preserve persistent workload data independently from disposable runtime resources.
7. Verify backup checksums and sizes; require restore verification before declaring recovery acceptance.
8. Keep public activation blocked until runtime, NAV data, routing, search, map tiles, persistence, backup/restore, HTTPS, DNS and acceptance evidence are verified.

## 5. Security boundary

- Workload admission is default-deny and server-side.
- Only owner-approved workload classes, signed immutable OCI digests, issuers, signing keys, network profiles and resource ceilings may be accepted.
- Rootless execution is mandatory; privileged mode, host namespaces, host paths and Docker socket mounts are prohibited.
- Secrets are never accepted in workload request bodies or committed to source control.
- Provider selection, credentials, runtime endpoints and activation switches are controlled through owner-approved deployment configuration.
- Destructive data deletion, production cutover, infrastructure spend and public activation require explicit owner approval.

## 6. Current implementation status

Implemented in the repository: durable workload records and lifecycle state machine; lease-fenced worker orchestration; provider-neutral adapter interface; an HTTP runtime adapter; immutable release and health inspection flow; NAV data import workers; OCI admission policy and Ed25519 provenance verification; CI coverage.

Not yet established by these code artifacts alone: a connected, owner-approved execution provider; a production OCI executor enforcing the admission policy at the actual container boundary; configured trust anchors and provider credentials; verified persistent-volume and backup/restore behavior against a real provider; production NAV service health; DNS/TLS and public activation.

Therefore the software architecture is defined and its safety gates are testable, but NODE01/NAV must not be represented as live or deployed until those external execution and acceptance conditions are met.

## 7. Non-negotiable rule

**HOST runs NODE01 software. NODE01 is never the HOST, the host machine, or the provider resource.**
