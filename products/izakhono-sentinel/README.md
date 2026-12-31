# IZAKHONO SENTINEL — Sovereign Operations Control Plane

IZAKHONO SENTINEL is the owner-controlled alternative to external infrastructure monitoring and host-management services. It is built around IZAKHONO's logical software-node architecture and SHELTON FORTRESS security boundary.

## Product boundary

SENTINEL owns its inventory, policy, observation schedule, incident state, operator API, evidence journal and approved action workflow. Execution environments are replaceable substrates. NODE01–NODE04 remain logical software identities and are never derived from a runtime hostname, IP address, machine identifier or provider ID.

## Current capabilities

- Read-only HTTP(S) service probes for explicitly allowlisted endpoints.
- DNS and TLS observations, latency and incident lifecycle.
- Authenticated API and operator console.
- Hash-chained local evidence journal with full-chain verification and tamper detection at GET /api/v1/evidence/verify; the operator console displays its integrity state. Journal writes are serialized and fail closed if any prior record fails verification.
- Optional GUARDIAN evidence ingestion.
- Read-only owner-runtime bridge using the existing IZAKHONO ONE `iz_one_node_control` RPC for logical-node registry and service-runtime overview.
- Minimal GUARDIAN decision evidence generated from the owner registry, with fail-closed freshness/security checks and no raw metadata or workload payload leakage.
- FORTRESS audit-store adapter using an injected authorized store.
- IZAKHONO DATA PostgreSQL evidence adapter with tenant-scoped event and node-state tables; the owner runtime injects the authorized database connection.
- Owner-runtime bootstrap contract that attaches the authorized database connection, initializes private persistent state and relocates credential/replay state before service start.
- Typed in-app incident notification adapter with stable idempotency keys; it uses an injected IZAKHONO ONE notifier and never selects email/SMS/push/webhook delivery.
- Default-deny action policy; no remote shell or arbitrary command execution.
- Outbound-only runtime agent with an allowlisted telemetry schema; both agent and server reject negative, boolean, NaN and infinite metric values.
- Per-logical-node credential issuance, SHA-256 token-hash storage, HMAC-signed reports, timestamp bounds and persisted nonce replay protection.
- Admin-authenticated credential revocation at POST /api/v1/agents/revoke; re-enrollment rotates the node credential and invalidates the previous one.

## Owner-runtime integration

`owned_runtime.py` is a read-only adapter for the existing owner RPC contract. The IZAKHONO owner application injects an already-authorized RPC callable; SENTINEL does not create a service credential or connect directly to a database/API. The adapter reads the node registry and service overview, then emits a reduced health snapshot and a GUARDIAN-compatible decision object. `sentinel.ingest_owned_runtime(rpc, notifier=None)` now consumes that snapshot directly into SENTINEL's logical-node state, service evidence journal and incident lifecycle. When an owner notifier is injected, newly opened/resolved incidents are delivered as in-app notifications with deterministic idempotency keys; missing or failed delivery is recorded as deferred, never reported as successful. Unknown logical identities are ignored, duplicate identities are collapsed, stale or incomplete node evidence is unhealthy, and private metadata, desired workloads, job inputs/results and credentials are never returned.

This adapter does not enqueue, approve, claim, or execute NODE jobs. The existing `iz_one_node_jobs_control` interface remains outside SENTINEL's read-only monitoring bridge until an independently reviewed typed-operation and approval integration is implemented.

## Runtime agent

`runtime_agent.py` reports bounded operational metrics: load averages, memory totals/availability, disk totals/free space and uptime. It sends reports to the configured SENTINEL endpoint. Public endpoints must use HTTPS; loopback HTTP is allowed for local tests.

Reports preserve the logical identity and runtime binding as separate fields:
- `id` / `logical_node_id`: NODE01–NODE04 software identity;
- `identity_type: software-runtime`;
- `runtime_binding`: separately approved execution-environment locator;
- `runtime_host_is_separate: true`.

The agent does not collect usernames, process command lines, environment variables, file contents, network connections, installed package inventories or credentials. It has no inbound listener and accepts no remote commands.

## Configure

The repository includes an owner inventory at `sentinel.config.json`. It enables the four logical node identities for controlled enrolment but contains no active external probe targets. Add only verified IZAKHONO-owned service endpoints after their health paths and ownership are confirmed. Keep the runtime copy protected and readable only by the service identity. To customise it, start from `sentinel.config.example.json`:

```json
{
  "logical_node_id": "NODE01",
  "role": "software-control-plane",
  "runtime_binding": "approved-runtime-binding",
  "sentinel_url": "https://sentinel.your-owned-domain",
  "interval_seconds": 60,
  "disk_path": "/"
}
```

Set `IZAKHONO_SENTINEL_AGENT_CONFIG` to the config path and inject `IZAKHONO_SENTINEL_AGENT_TOKEN` through an approved secret channel. Never commit the token. The matching logical node must be enabled in SENTINEL's owner-controlled inventory.

Agent enrollment is owner-admin authenticated at POST /api/v1/enroll. The server returns a random per-node token once; only its SHA-256 hash is stored. The agent signs the exact request body with HMAC-SHA256 and sends a timestamp and random nonce. SENTINEL enforces a five-minute clock window and persists accepted nonces to reject replay after service restart. Re-enrollment rotates the credential; revocation is available in the security store. Keep the returned token in IZAKHONO VAULT and inject it into the agent runtime. The bootstrap/admin token is still required to enroll and access operator APIs; do not use it as an agent token.

## Run

```sh
export IZAKHONO_SENTINEL_URL="https://sentinel.your-owned-domain"
export IZAKHONO_SENTINEL_AGENT_CONFIG="/etc/izakhono/sentinel-agent.json"
export IZAKHONO_SENTINEL_AGENT_TOKEN="<injected-secret>"
python3 products/izakhono-sentinel/runtime_agent.py
```

## Verification

```sh
python3 -m unittest discover -s products/izakhono-sentinel/tests -v
```

The PostgreSQL adapter and migration are provided with tenant-scoped row-level security; every transaction sets the tenant context before writing. Use a dedicated non-superuser database role so PostgreSQL row-level security is enforced. SENTINEL does not open database connections or run migrations itself.

Set `IZAKHONO_SENTINEL_STATE` to a durable, owner-controlled data path before operating the service. The default `/tmp/izakhono-sentinel` is development-only: it is not suitable for production credentials, nonce history or evidence retention. Credential hashes, replay nonces and the local evidence journal live under this state directory. Call `initialize_owned_runtime(...)` from the owner runtime before starting SENTINEL, passing its authorized DB-API connection, tenant ID and durable state directory. Production mode rejects temporary paths and enforces private directory permissions. The owner runtime must apply the migration before attaching the connection. The production service refuses to start unless the IZAKHONO DATA adapter is attached and the private, non-temporary state directory passes validation. Passing local tests do not prove database connectivity, enrollment, endpoint reachability, valid production credentials or live monitoring.

## Release gates

1. Read-only owner registry/service integration with evidence minimization.
2. Operationalize per-agent enrollment, request signing, nonce/replay protection, rotation and revocation with VAULT-backed secret delivery and tested recovery.
3. Durable IZAKHONO DATA/PostgreSQL journal with backup and integrity verification.
4. FORTRESS identity and policy integration.
5. GUARDIAN and PROVISIONER integration through explicit contracts.
6. Mobile-friendly owner console and alert routing.
7. Typed reversible actions behind human approval.
8. Non-production owned-runtime validation before production rollout.

Remote shell, arbitrary command execution, unrestricted file browsing, secret extraction, silent firewall/DNS changes and destructive actions are excluded.
