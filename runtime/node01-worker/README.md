# NODE01 Software Runtime v1

NODE01 is a logical software runtime identity. It is not a physical machine or a customer workstation.

## Live implementation

The NODE01 heartbeat and allowlisted task worker are integrated into the existing IZAKHONO WebStart Edge Function named `social-command-worker`. It runs on the existing every-minute schedule and uses the private PostgreSQL connection plus the existing Vault-managed worker trigger.

## v1 responsibilities

- Authenticated runtime heartbeat using the Vault-managed worker trigger.
- Register/update NODE01 in `one.node_registry`.
- Record heartbeat and lifecycle events.
- Execute `node.inspect` through the lease-based node job API.
- Execute `service.registry.inspect` as a read-only scope of `node.inspect`, limited to SEARCH, CONNECTA, ONE AI, ONE CLOUD, ONE COMMERCE, NAV and FORTRESS.
- Return only service registry state, health labels, versions and timestamps. It does not expose service metadata, credentials, customer data or secrets.
- Explicitly label registry inspection as registry-state-only: it does not probe service endpoints or certify runtime health.
- Refuse unknown task types and arbitrary shell or command execution.
- Keep public-live status separate from a healthy software worker heartbeat.

## Safety and release boundary

No arbitrary code execution or shell execution is enabled. Unknown service slugs are rejected. The worker does not promote a service to healthy, change service state, or alter customer data. Public-live status is never inferred from a healthy worker heartbeat.
