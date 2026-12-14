# NODE Heartbeat Receiver

A small, independently deployable Node.js HTTP receiver for authenticated NODE health reports.

## Safety model

- Binds logical NODE identity to a separately verified host resource.
- Accepts only bindings explicitly marked `APPROVED`.
- Authenticates each raw request body with HMAC-SHA256.
- Enforces timestamp freshness and one-time nonces to reduce replay risk.
- Validates the existing `izakhono.node-heartbeat/v1` payload produced by `autonomy/node-heartbeat.mjs`.
- Writes an append-only JSONL acceptance audit containing a payload digest, never the shared secret.
- Binds to loopback by default. Put it behind an approved TLS edge before remote use.
- Reports READY only when health is healthy, container runtime is ready and every required check is true; otherwise accepted reports are NOT_READY.
- Rejected, missing or stale reports never become ready evidence.
- Does not provision hosts, create bindings, deploy releases, or certify a NODE for production.

## Configure

Create a root-readable environment file outside the repository:

```text
IZAKHONO_HEARTBEAT_RECEIVER_HOST=127.0.0.1
IZAKHONO_HEARTBEAT_RECEIVER_PORT=9192
IZAKHONO_HEARTBEAT_HMAC_SECRET=<random high-entropy secret>
IZAKHONO_NODE_BINDINGS_FILE=/etc/izakhono/node-bindings.json
IZAKHONO_HEARTBEAT_AUDIT_FILE=/var/lib/izakhono-node/heartbeat-audit.jsonl
```

Create the binding registry from `node-bindings.example.json` only after owner verification. Replace every placeholder, record the actual approved host resource ID and set status to `APPROVED` only after the authority and preflight gates pass. The example intentionally remains `PENDING`.

## Run

Requires Node.js 20 or later. From the repository root:

```bash
IZAKHONO_HEARTBEAT_HMAC_SECRET='...' node products/izakhono-host/node-agent/heartbeat-receiver.mjs
```

Check local health with `GET /healthz`. Send signed JSON to `POST /v1/heartbeats` using headers `X-IZAKHONO-Timestamp`, `X-IZAKHONO-Nonce`, `X-IZAKHONO-Signature`, `X-IZAKHONO-Node-Id`, and `X-IZAKHONO-Binding-Id`. The signature is HMAC-SHA256 over `timestamp.nonce.` followed by the exact request body bytes.

## Limitations

Nonce replay memory is process-local; for multi-instance or restart-safe replay protection, replace it with a shared TTL store before clustering. This receiver is a first operational component, not complete cluster certification. Production use still requires external TLS, rate limiting, durable audit retention, key rotation, monitoring, backup, and integration tests.
