# IZAKHONO SENTINEL v1

Sovereign infrastructure observability and defensive operations control plane for IZAKHONO. SENTINEL is an IZAKHONO-owned alternative to externally managed host-monitoring agents. It is designed to observe software services, logical nodes, application endpoints, certificates, and workload health through explicitly configured probes.

## Architecture

- **SENTINEL Core** — policy, inventory, scheduler, probe engine and event journal.
- **Node Guardian adapter** — imports health results from the existing logical-node independence guardian.
- **FORTRESS boundary** — authenticated administration, explicit target allowlists, default-deny action policy.
- **Operations Console** — lightweight browser dashboard, served by the same owned service.
- **Evidence journal** — append-only JSONL records with SHA-256 hash chaining.

NODE01–NODE04 are logical software node identities. They are not assumed to be physical machines. Execution hosts are separately identified and may only be registered after ownership and administrative authority are established.

## v1 capabilities

- Explicitly allowlisted HTTP/HTTPS service health probes.
- DNS resolution and TLS certificate expiry observations.
- Logical-node health ingestion and service inventory.
- Optional, disabled-by-default ingestion of the existing GUARDIAN decision file, with schema validation, symlink rejection and a strict 64 KiB input limit.
- A typed FORTRESS PostgreSQL audit-store adapter that accepts only an already-authorized, injected store instance, emits deterministic event IDs, and rejects secret-bearing metadata.
- Runtime attachment to an injected FORTRESS store (or the existing Provisioner store's `fortress_audit` member), with local-journal evidence mirrored into FORTRESS and persistence health exposed in the status snapshot.
- Status history, deduplicated incident lifecycle (open, update, resolve) and probe latency.
- Incident severity classification, including critical expired-TLS incidents.
- Authenticated API and operator console.
- Hash-chained local evidence journal.
- Read-only monitoring by default; no remote shell, arbitrary command execution, automatic firewall changes, or destructive remediation.

## Run

Python 3.11+; standard library only.

```sh
export IZAKHONO_SENTINEL_TOKEN='replace-with-a-long-random-secret'
export IZAKHONO_SENTINEL_CONFIG='./sentinel.config.json'
python3 products/izakhono-sentinel/sentinel.py
```

Copy `sentinel.config.example.json` to a protected runtime location and replace the example values with approved IZAKHONO-owned service endpoints. Never commit the runtime token or private inventory.

Default bind is localhost. To expose the API through the owned edge, configure an authenticated reverse proxy and private network boundary; do not expose the service directly to the public internet.

## API

- `GET /healthz` — process health only.
- `GET /api/v1/status` — authenticated current inventory/status.
- `GET /api/v1/events` — authenticated recent evidence events.
- `POST /api/v1/probe` — authenticated request to run the configured allowlisted probes.
- `POST /api/v1/node-report` — authenticated logical-node health report.

All administrative endpoints require `Authorization: Bearer <token>`. Targets are loaded from configuration; request bodies cannot supply arbitrary URLs or hosts. GUARDIAN file ingestion is opt-in under the `guardian` configuration section. When enabled, `decision_file` must point to an owner-controlled decision file emitted by `infra/node-independence/guardian.py`; SENTINEL reads it as bounded evidence only. No routing or failover action is performed. The example keeps this integration disabled. FORTRESS persistence is exposed through the `emit_fortress_store_audit` adapter: the owning runtime must inject an existing `FortressAuditStore` instance constructed with its authorized database connection. SENTINEL does not create database connections, initialize the FORTRESS schema, or hold credentials. The owner runtime may call `attach_fortress_audit_store(store, tenant_id=..., job_id=...)` before starting the monitor; a Provisioner `PostgresJobStore` is accepted and its existing `fortress_audit` member is reused. Local evidence remains in the hash-chained journal if the database append fails, while the status snapshot exposes enabled state, last success, failure count and error class. A successful append is counted only after the injected FORTRESS store returns.

## Operating model

SENTINEL observes and reports. It does not silently change production infrastructure. Future remediation workers must use typed, least-privilege actions, dry-run previews, explicit approval for consequential changes, idempotency keys, rollback plans and verified post-change probes.

## Verification

```sh
python3 -m unittest discover -s products/izakhono-sentinel/tests -v
```

A passing test suite validates the local implementation only. It does not prove deployment, live service reachability, host enrollment, or production monitoring coverage.
