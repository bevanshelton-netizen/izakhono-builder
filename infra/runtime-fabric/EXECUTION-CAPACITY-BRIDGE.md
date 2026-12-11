# IZAKHONO Execution Capacity Bridge

**Purpose:** make the IZAKHONO software deployable without depending on a developer laptop, a ChatGPT session, or a specific hosting vendor.

## What is already in the repository

- `products/izakhono-host` contains the owned customer runtime, Caddy edge, CoreDNS baseline, data services, bootstrap, preflight, compliance, backup and restore scripts.
- `infra/runtime-fabric` defines logical NODE01–NODE04 identities and the fail-closed production certification policy.
- `infra/contabo` contains an optional, replaceable host inventory/provisioning path. Its inventory is GET-only; its provisioner can create billable infrastructure and must not be run without explicit cost/resource approval.
- `autonomy/software-node.mjs` instantiates a logical software node independently of a physical server.
- `autonomy/node-registry.mjs` selects nodes only when heartbeats are fresh and required readiness checks pass.

## The missing bridge

A software-node identity is not execution capacity. A host is not a software-node identity. The system needs a verified binding between them:

`logical NODE identity → approved execution-host resource → container/runtime capability → immutable release → health evidence → EDGE/DNS/TLS → public acceptance`

The SentinelX connection is a management channel, not a compute-provisioning API. An offline SentinelX host must never be treated as the only possible runtime substrate. Likewise, a GitHub Actions runner is a build/automation environment, not a persistent production host.

## Execution-host adapter contract

Any provider or owned host can supply capacity if it can satisfy this contract:

1. Stable resource ID and hostname, distinct from NODE01–NODE04.
2. Verified IZAKHONO ownership or administrative authority.
3. Linux/OCI-compatible runtime, persistent storage and outbound package/image access.
4. Sufficient CPU, RAM, disk and network capacity for the assigned workload roles.
5. Restricted ingress: only approved SSH management, HTTP/HTTPS edge and DNS where explicitly delegated.
6. FORTRESS-controlled operator identity, secret handling and audit.
7. Runtime health endpoint and release identity.
8. Backup/restore path independent of the host's local disk.
9. A reversible decommission/replacement procedure.

The provider adapter must implement inventory, provision (if supported), inspect, bind, bootstrap, deploy, health, drain, recover and release. Unsupported operations must return `unsupported`; they must not silently fall back to another vendor.

## Activation sequence

### A. Discover before creating resources

- Inspect all already-owned/available execution resources first.
- Match by immutable resource ID, hostname, account/owner, region, IP, OS and capacity.
- Never create a duplicate just because a management agent is offline.
- If no approved capacity is discoverable, mark capacity `UNRESOLVED`; do not infer that the user has no other Nodes.

### B. Bind a logical node

Create a binding record conforming to `execution-host-binding.schema.json`. Require owner approval before assigning production roles. NODE01 remains software; the binding's `host.resourceId` identifies the separate execution substrate.

### C. Bootstrap and deploy

On the approved host, use the existing owned-runtime path:

```bash
cd products/izakhono-host
./NODE-PREFLIGHT.sh
./NODE01-ACTIVATE.sh
```

The activation script runs preflight, creates runtime secrets where needed, validates and starts the owned stack, runs compliance and checks the local health endpoint. It is an activation operation, not a remote provisioning mechanism. Do not run it on an unidentified workstation or a host without authorization.

### D. Promote only with evidence

A local `/health` response is necessary but insufficient for public-live status. The release must also pass immutable release identity, DNS delegation, public HTTPS, intended-content smoke tests, data/auth/payment checks, backup/restore and controlled failover. If any gate is missing, status remains `BLOCKED`.

## No-laptop operating rule

- Build and package from source using CI or an approved build worker.
- Store immutable release artifacts in the IZAKHONO-controlled release repository.
- Deploy artifacts to approved execution hosts through the provider-neutral adapter.
- Keep the runtime and customer data running independently of the machine used to author code or open ChatGPT.
- Use ChatGPT as an engineering/operator interface only; it is not a production runtime or availability dependency.

## Current operational truth

A previous SentinelX inspection returned no connected hosts and one enrolled-but-offline laptop. That result is limited to SentinelX; it does not inventory all owned Nodes. No connected host or provider API credentials were available through the current execution session to verify a target, inspect capacity, or run the owned-runtime activation. Therefore this document establishes the missing adapter/binding contract but does not claim that compute has been provisioned or that a public deployment is live.

## Next implementation gates

1. Connect the adapter to the authoritative IZAKHONO inventory of already-owned Nodes.
2. Implement the remote heartbeat/registry bridge so a logical software node can report readiness from any approved execution host.
3. Implement artifact transfer and remote activation through the approved host-management channel.
4. Add automated DNS/TLS/public acceptance and failover certification.
5. Keep Contabo or any other supplier as an optional, cost-approved capacity adapter—not a required foundation.
