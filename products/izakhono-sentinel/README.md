# IZAKHONO SENTINEL — Sovereign Operations Control Plane

IZAKHONO SENTINEL is the owner-controlled alternative to external infrastructure monitoring and host-management services. It is built around IZAKHONO's logical software-node architecture and SHELTON FORTRESS security boundary.

## Product boundary

SENTINEL owns its inventory, policy, observation schedule, incident state, operator API, evidence journal and approved action workflow. Execution environments are replaceable substrates. NODE01–NODE04 remain logical software identities and are never derived from a runtime hostname, IP address, machine identifier or provider ID.

## Current capabilities

- Read-only HTTP(S) service probes for explicitly allowlisted endpoints.
- DNS and TLS observations, latency and incident lifecycle.
- Authenticated API and operator console.
- Hash-chained local evidence journal.
- Optional GUARDIAN evidence ingestion.
- FORTRESS audit-store adapter using an injected authorized store.
- Default-deny action policy; no remote shell or arbitrary command execution.
- Outbound-only runtime agent with an allowlisted telemetry schema.

## Runtime agent

`runtime_agent.py` reports bounded operational metrics: load averages, memory totals/availability, disk totals/free space and uptime. It sends reports to the configured SENTINEL endpoint. Public endpoints must use HTTPS; loopback HTTP is allowed for local tests.

Reports preserve the logical identity and runtime binding as separate fields:
- `id` / `logical_node_id`: NODE01–NODE04 software identity;
- `identity_type: software-runtime`;
- `runtime_binding`: separately approved execution-environment locator;
- `runtime_host_is_separate: true`.

The agent does not collect usernames, process command lines, environment variables, file contents, network connections, installed package inventories or credentials. It has no inbound listener and accepts no remote commands.

## Configure

Create a protected configuration file, readable only by the service account:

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

The initial agent bridge currently uses the existing SENTINEL bearer-token boundary. This is a development-stage integration, not fleet-ready enrollment. Per-agent identities, one-time enrollment, signed reports, replay protection, revocation and rotation are mandatory before broad deployment.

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

Passing local tests do not prove enrollment, endpoint reachability, valid production credentials or live monitoring.

## Release gates

1. Read-only observation and bounded runtime metrics.
2. Per-agent enrollment, request signing, nonce/replay protection, rotation and revocation.
3. Durable IZAKHONO DATA/PostgreSQL journal with backup and integrity verification.
4. FORTRESS identity and policy integration.
5. GUARDIAN and PROVISIONER integration through explicit contracts.
6. Mobile-friendly owner console and alert routing.
7. Typed reversible actions behind human approval.
8. Non-production owned-runtime validation before production rollout.

Remote shell, arbitrary command execution, unrestricted file browsing, secret extraction, silent firewall/DNS changes and destructive actions are excluded.
