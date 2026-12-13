# IZAKHONO HOST — Incus adapter security and certification plan

**Status:** Design and acceptance criteria only. The runtime adapter remains disabled.

This document defines the gates for a future Incus-backed execution adapter. It does not implement a client, load credentials, discover hosts, open network connections, or provision infrastructure.

## 1. Non-negotiable activation boundary

The adapter must remain disabled unless every gate in this document is evidenced and an authorised operator explicitly approves activation for a named, certified host. A provider selector, environment variable, successful health check, or CI result is not activation approval.

Until then:
- `none` and `incus` resolve to the disabled adapter.
- Runtime inspect/list/create/delete calls fail closed.
- No host address, certificate, token, or secret is accepted or used.
- No public routing, customer workloads, billing, or launch capability is enabled.

## 2. Trust boundaries

1. **Control plane:** authenticates operators, validates project/tenant scope, records decisions, and issues narrowly scoped runtime requests.
2. **Runtime gateway:** the only component permitted to communicate with Incus. It must not be reachable from customer networks.
3. **Incus host:** a separately certified execution host with its own OS hardening, storage, network and recovery evidence.
4. **Tenant workload:** untrusted relative to the control plane and to every other tenant.
5. **Evidence store:** append-only records of approvals, host identity, release digests, actions, and verification outcomes.

The control plane must never expose raw Incus credentials or unrestricted Incus API access to a browser, tenant, or workload.

## 3. Authentication and transport

Before implementation is enabled:
- Use mutually authenticated TLS between the runtime gateway and the certified Incus API endpoint.
- Pin/validate the expected host certificate identity; reject expired, mismatched, self-signed-untrusted, or rotated certificates until an approved rotation is recorded.
- Store credentials only in a dedicated secret manager; never in source, images, logs, environment dumps, tenant metadata, or support output.
- Use a dedicated least-privilege Incus identity. Do not use the host administrator identity for application traffic.
- Separate read-only inventory permissions from lifecycle permissions. Lifecycle permissions must be unavailable until the corresponding approval workflow exists.
- Support immediate credential revocation and certificate rotation with an auditable operator action.
- Enforce request timeouts, bounded response sizes, and safe handling of malformed or unexpected API responses.

## 4. Host certification record

Each host must have a signed, versioned certification record containing:
- Stable host ID, provider/account ownership evidence, region/site, and approved purpose.
- OS and Incus versions, supported security updates, and hardening baseline.
- API endpoint identity and certificate fingerprint (never private keys).
- Storage layout, encryption status, capacity thresholds, and backup target.
- Network segmentation, ingress/egress policy, firewall evidence, and management access path.
- Monitoring/alerting, time synchronisation, log retention, and incident contact.
- Backup restore test, workload recovery test, and host rebuild/replacement procedure.
- Data residency and applicable privacy/security review.
- Certification expiry, reviewer, approval reference, and change history.

A host with missing, expired, revoked, or mismatched evidence is not eligible for runtime use.

## 5. Tenant and workload isolation

- Tenant and project identifiers must come from verified server-side identity and database membership, never from an untrusted request body alone.
- Resolve every requested workload to an active tenant membership and project before reaching the runtime gateway.
- Use dedicated project boundaries and explicit resource quotas for CPU, memory, storage, process count, and network.
- Deny privileged containers, host filesystem mounts, host device access, arbitrary raw LXC configuration, and host namespace sharing by default.
- Prefer unprivileged containers with user namespaces; use VMs when the workload's isolation requirements cannot be met by the container profile.
- Apply default-deny network policy. Tenant workloads must not reach the control plane, runtime management API, metadata endpoints, or other tenants.
- Prevent cross-tenant volume, snapshot, image, console, and backup access.
- Do not expose console/exec access in the initial release.
- Test isolation using adversarial cross-tenant access cases before any customer workload is permitted.

## 6. Lifecycle approval model

Initial runtime release should be read-only. The later lifecycle sequence is:

1. **Plan:** generate an immutable plan showing host, tenant, project, image digest, resource limits, network policy, storage and expected cost.
2. **Review:** require a separate authorised operator approval bound to the exact plan digest and expiry.
3. **Execute:** accept only the approved plan; use idempotency keys and bounded operations.
4. **Verify:** inspect the resulting instance and compare actual configuration with the approved plan.
5. **Record:** append actor, approval, plan digest, request ID, host ID, runtime result, timestamps and verification evidence.
6. **Reconcile:** detect drift and block further changes until reviewed.

No create, delete, resize, snapshot restore, image import, or network mutation may be enabled until its own negative and positive test suite passes. Destructive actions require explicit confirmation and recovery evidence.

## 7. Audit, observability and incident response

- Record authentication decisions, scope decisions, approvals, runtime calls, denials, failures, drift, and recovery operations.
- Use immutable or append-only audit storage with restricted write/read roles and tested retention.
- Never log bearer tokens, private keys, passwords, or full secret-bearing request bodies.
- Correlate each operation with request ID, operator, tenant/project, host, plan digest and outcome.
- Alert on repeated denials, unusual lifecycle activity, certificate changes, host drift, quota breaches and failed backups.
- Define a kill switch that disables all runtime operations without depending on the Incus host.
- Document incident containment, credential revocation, workload isolation, evidence preservation, notification and recovery.

## 8. Required automated acceptance tests

The adapter must pass, at minimum:
- Disabled by default for absent, empty, and Incus provider settings.
- Unknown providers rejected; environment flags cannot bypass the disabled state.
- No outbound connection attempted during module import, health checks, or overview requests.
- Invalid/missing/expired/mismatched host certificate rejected.
- Invalid/revoked credentials rejected; no secret values appear in logs or errors.
- Tenant/project scope missing, suspended, or mismatched is denied before any runtime request.
- Cross-tenant instance, image, volume, snapshot, console and backup access denied.
- Privileged profile, host mount, host device, unsafe config and unrestricted networking denied.
- Quotas and request/response limits enforced.
- Every lifecycle call requires a valid unexpired approval bound to the exact plan digest.
- Duplicate idempotency key does not create duplicate resources.
- Timeout, partial failure, drift and host unavailability leave the system blocked and reconcilable.
- Audit events are written for success, denial and failure without secrets.
- Kill switch blocks new operations and is independently tested.
- Backup restore and host rebuild tests are evidenced.

## 9. Release stages and gates

| Stage | Capability | Exit evidence |
|---|---|---|
| A | Disabled adapter and contract tests | CI proves no connection or side effects |
| B | Read-only host identity/inventory in isolated test lab | mTLS, least privilege, audit, certificate and failure tests |
| C | Plan-only workload requests | Tenant scope, quotas, policy validation and approval digest tests |
| D | Approved non-production lifecycle | Isolation, idempotency, rollback, backup/restore and recovery tests |
| E | Production eligibility review | Independent security review, host certification, operational runbooks and explicit owner approval |

Passing a stage does not automatically authorise the next stage. Production remains blocked until the owner explicitly approves the named host and release.

## 10. Current decision

**NO-GO for live runtime connection and provisioning.** The current repository contains only a disabled adapter. This plan is a review artefact, not evidence that an Incus host exists, is certified, or is connected.
