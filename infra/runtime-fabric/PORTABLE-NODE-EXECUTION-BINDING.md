# Portable NODE Execution Binding — Implementation Contract

## Objective

Allow NODE01–NODE04 software identities to run on any approved IZAKHONO-controlled execution host. Replacing a laptop, VPS, server, or container host must not change the logical NODE identity or require an application redesign.

**NODE01 is software. It is not a machine.** The physical/virtual host has its own immutable provider resource ID and hostname.

## Contract files

- Host ownership and capacity binding: `infra/runtime-fabric/execution-host-binding.schema.json`
- Runtime heartbeat: `infra/runtime-fabric/node-runtime-heartbeat.schema.json`
- Example runtime binding: `infra/app-fabric-runtime/runtime-binding.example.json`

A heartbeat is operational evidence only. It is not proof of ownership, approval, or permission to deploy. A valid binding must already exist and be approved.

## Enrollment and binding sequence

1. **Discover** resources from the authoritative IZAKHONO-owned inventory and every connected management adapter. Do not use an offline agent list as the complete infrastructure inventory.
2. **Identify** each host by immutable provider resource ID, hostname, owner/account reference, region, operating system, architecture and capacity. Never use a logical NODE name as the host identifier.
3. **Verify authority** through an owner-controlled account or management plane. Record evidence and the approving authority; do not infer ownership from a hostname, IP address, SSH reachability or agent registration.
4. **Preflight** the host without changing it: OS support, CPU/RAM/disk, OCI runtime, persistent volumes, time synchronisation, outbound image access, firewall posture and available health endpoints.
5. **Bind** one logical NODE identity to the approved host resource using the existing execution-host binding schema. Reject placeholder resource IDs, missing approval, duplicate active bindings and incompatible capacity.
6. **Enroll the agent** with a one-time enrollment challenge. The host generates or receives a unique signing identity; private signing material stays on the host or in the approved secret manager. Never commit it to Git or expose it in logs.
7. **Heartbeat** over authenticated TLS. Sign the canonical heartbeat payload using Ed25519. The receiver validates the signature, binding ID, host resource ID, monotonically increasing sequence and freshness window.
8. **Deploy** only an immutable, verified artifact digest after a separate release authorization. Heartbeat success never triggers deployment by itself.
9. **Promote** only after local health, external HTTPS, DNS, application smoke tests, backup/restore and failover acceptance have passed.

## Heartbeat acceptance policy

- Suggested heartbeat interval: 30 seconds.
- Suggested freshness limit: 120 seconds; configurable by environment.
- Reject timestamps outside the allowed clock-skew window.
- Reject duplicate or decreasing sequence numbers.
- Reject a heartbeat whose binding ID, logical node ID or host resource ID does not match the active approved binding.
- Any failed required check means the node is not READY.
- Missing or stale heartbeat means UNKNOWN/UNAVAILABLE, never READY.
- Heartbeat reports do not contain secrets, environment variables, customer data, IP credentials or private keys.
- The receiver records the payload digest, key ID, observed time, decision and rejection reason in an append-only audit log.

## Prototype implementation boundary

The current receiver/sender implementation is a tested prototype and is deliberately narrower than the target contract above:

- Request authentication currently uses a unique per-binding HMAC-SHA256 secret, not Ed25519 agent certificates.
- Replay protection currently uses a local fsynced nonce JSONL ledger with restart reload; it does not yet enforce a monotonic per-binding sequence and is not a multi-instance shared store.
- The approved binding registry's host resource ID is an owner-verified assertion. The receiver does not yet obtain cloud-provider attestation proving that the sender is running on that resource.
- The existing heartbeat payload reports the hostname and runtime checks; those values are not cryptographic host identity.
- The receiver is not yet deployed on an approved owned host, and no production binding is active.

Therefore the receiver's acceptance response means only that a correctly authenticated report matched a manually approved registry entry and passed the prototype validation. It does not certify physical-host identity, production readiness, or deployment authority. Do not promote a NODE based on this prototype response alone.

The remaining steps to reach the target protocol are: host-bound enrollment or provider attestation, asymmetric signing, monotonic sequence enforcement, shared atomic replay protection for clustered receivers, key rotation/revocation, receiver deployment on an approved host, and independent external health/failover certification.

## Required adapter operations

Every provider/host adapter exposes the following operations with explicit results:

- `inventory`: enumerate resources visible to the authorised account.
- `inspect(resourceId)`: return immutable identity and observed capacity.
- `preflight(resourceId)`: read-only readiness assessment.
- `enroll(resourceId, challenge)`: establish authenticated agent identity.
- `bind(logicalNodeId, resourceId, approval)`: create an approved binding.
- `heartbeat(bindingId)`: accept signed runtime status.
- `deploy(bindingId, artifactDigest, releaseApproval)`: deploy an immutable artifact.
- `health(bindingId)`: return local and external health evidence.
- `drain(bindingId)`: stop new work and safely evacuate workloads.
- `recover(bindingId, recoveryApproval)`: execute an approved recovery procedure.
- `unbind(bindingId, decommissionApproval)`: retire the binding without deleting audit evidence.

Unsupported operations return an explicit `unsupported` result. The adapter must not silently switch providers or create billable infrastructure.

## Failover and portability

- Logical node identity and workload state are independent of a host.
- Persistent data must use the approved IZAKHONO data service or replicated storage, not an unbacked local container volume.
- A replacement host is preflighted and approved before binding.
- The old binding is drained and retired only after state integrity and recovery are verified.
- Do not run two active writers for a singleton workload unless its lease/consensus mechanism explicitly supports that topology.
- A disconnected host does not cause a new host to be provisioned automatically.

## Security boundaries

- Host enrollment, owner approval, release approval and production promotion are separate authorities.
- Use short-lived, scoped credentials and a secret manager. No credentials in repository files, workflow outputs, chat messages or diagnostic logs.
- Pin host keys/certificates; do not disable SSH host-key checking in production deployment paths.
- Apply least-privilege network policy and FORTRESS audit controls.
- Revoke enrollment credentials immediately when a host is retired or compromised.

## Current implementation status

This document and schema establish the portable protocol contract. They do not claim that a heartbeat receiver, host agent, signed enrollment flow or production host binding is deployed. Those components must be implemented and tested against a non-production host before production activation.

No cloud instance, paid resource, DNS record, production service or customer data is changed by this contract.
