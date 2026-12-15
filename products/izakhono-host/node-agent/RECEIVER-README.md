# NODE Heartbeat Receiver

A small, independently deployable Node.js HTTP receiver for authenticated NODE health reports.

## Safety model

- Binds logical NODE identity to a separately verified host resource.
- Accepts only bindings explicitly marked `APPROVED`.
- Authenticates each raw request body with a unique HMAC-SHA256 key selected by approved binding ID; no cluster-wide shared key.
- Enforces timestamp freshness and one-time nonces to reduce replay risk.
- Validates the existing `izakhono.node-heartbeat/v1` payload produced by `autonomy/node-heartbeat.mjs`.
- Writes an append-only JSONL acceptance audit containing a payload digest, never the binding key.
- Binds to loopback by default. Put it behind an approved TLS edge before remote use.
- Reports READY only when health is healthy, container runtime is ready and every required check is true; otherwise accepted reports are NOT_READY.
- Rejected, missing or stale reports never become ready evidence.
- Does not provision hosts, create bindings, deploy releases, or certify a NODE for production.

## Configure

Create a root-readable environment file outside the repository:

```text
IZAKHONO_HEARTBEAT_RECEIVER_HOST=127.0.0.1
IZAKHONO_HEARTBEAT_RECEIVER_PORT=9192
IZAKHONO_HEARTBEAT_HMAC_KEYS_FILE=/etc/izakhono/heartbeat-keys.json
IZAKHONO_NODE_BINDINGS_FILE=/etc/izakhono/node-bindings.json
IZAKHONO_HEARTBEAT_AUDIT_FILE=/var/lib/izakhono-node/heartbeat-audit.jsonl
IZAKHONO_HEARTBEAT_NONCE_LEDGER_FILE=/var/lib/izakhono-node/heartbeat-nonces.jsonl
```

Create `/etc/izakhono/heartbeat-keys.json` as a root-owned `0640` file with group `izakhono` (the receiver refuses key files readable by other users) with shape `{"keys":{"<approved-binding-id>":"<unique-random-secret-at-least-32-bytes>"}}`. Issue a different high-entropy secret for every binding and inject the same binding-specific secret into that NODE agent's protected environment. Never commit this file or its values. Rotate by issuing a new binding key and retiring the old one through a controlled maintenance procedure.\n\nCreate the binding registry from `node-bindings.example.json` only after owner verification. The receiver's `hostResourceId` match is registry-based; this prototype does not independently attest the cloud host identity. Replace every placeholder, record the actual approved host resource ID and set status to `APPROVED` only after the authority and preflight gates pass. The example intentionally remains `PENDING`.

## Run

Requires Node.js 20 or later. From the repository root:

```bash
IZAKHONO_HEARTBEAT_HMAC_KEYS_FILE=/etc/izakhono/heartbeat-keys.json node products/izakhono-host/node-agent/heartbeat-receiver.mjs
```

Check local health with `GET /healthz`. Send signed JSON to `POST /v1/heartbeats` using headers `X-IZAKHONO-Timestamp`, `X-IZAKHONO-Nonce`, `X-IZAKHONO-Signature`, `X-IZAKHONO-Node-Id`, and `X-IZAKHONO-Binding-Id`. The signature is HMAC-SHA256 over `timestamp.nonce.nodeId.bindingId.` followed by the exact request body bytes, using the unique key assigned to that binding.

## Limitations

Accepted nonces are fsynced to an append-only local JSONL ledger and reloaded at receiver startup, providing restart-safe replay rejection for a single receiver process. The ledger is intentionally not a distributed coordination mechanism: do not run multiple receiver instances against independent ledgers. Multi-instance deployment requires a shared atomic TTL/uniqueness store and coordinated audit writes. Ledger compaction and retention operations must be added before long-running production use. The binding registry's `hostResourceId` is an owner-verified assertion, not cloud-provider cryptographic attestation; hostname is reported by the agent and is not proof of the underlying host. This receiver is a tested prototype, not complete cluster certification. HMAC proves possession of the binding-specific secret, not physical host identity; see `infra/runtime-fabric/PORTABLE-NODE-EXECUTION-BINDING.md` for the target host-attested protocol. Production use still requires external TLS, rate limiting, durable audit retention, key rotation, monitoring, backup, and integration tests.
