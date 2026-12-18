# NODE01 Software Runtime v1

NODE01 is a logical software runtime identity. It is not a machine, VM, host, container host, laptop or hardware resource.

## Live implementation

The NODE01 heartbeat and allowlisted task worker are integrated into the existing IZAKHONO WebStart Edge Function named social-command-worker. It runs on the already active every-minute pg_cron schedule and uses the private PostgreSQL connection plus the existing Vault-managed worker trigger. This reuses the current function slot rather than requiring a paid plan upgrade or a new computer.

The standalone index.ts in this directory is the independently deployable worker package for a future function slot. The production integration source is recorded in social-command-worker.ts.

## v1 responsibilities

- Authenticated runtime heartbeat using the Vault secret named izakhono_worker_trigger.
- Register/update NODE01 in one.node_registry.
- Record heartbeat and lifecycle events.
- Process only the allowlisted node.inspect task through the lease-based node job API.
- Refuse arbitrary shell or command execution.
- Keep public_status=not-live until public hosting, DNS, TLS and acceptance evidence are verified.

## Runtime boundary

The current software execution substrate is IZAKHONO WebStart Edge Runtime. NODE01 identity is independent of that substrate. This proves the software worker is online; it does not prove that a separately owned public web-hosting cluster, public DNS, TLS, mail or disaster-recovery capacity is live.

## Safety

- No arbitrary code execution or shell execution.
- No public database access.
- No production customer data required for heartbeat.
- Node inspection is read-only.
- Unknown task types are not claimed by this worker.
- Public-live status is never inferred from a healthy worker heartbeat.
