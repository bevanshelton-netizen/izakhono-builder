# NODE01 Software Runtime v1

NODE01 is a logical software runtime identity. It is not a machine, VM, host, container host, laptop or hardware resource.

This worker runs inside the existing IZAKHONO WebStart Edge Runtime and uses the private PostgreSQL connection supplied to the Edge Function environment. The execution substrate is replaceable; NODE01 identity and state remain persistent.

## v1 responsibilities

- Authenticated runtime heartbeat using the existing Vault secret named izakhono_worker_trigger.
- Register/update NODE01 in one.node_registry.
- Record heartbeat and lifecycle events.
- Process only the allowlisted node.inspect task through the lease-based node job API.
- Refuse arbitrary shell or command execution.
- Preserve public_status=not-live until public hosting, DNS, TLS and acceptance evidence are verified.

## Deployment

Deploy as the Edge Function node01-runtime-worker. JWT verification is disabled only because the handler performs its own Vault-backed worker-token check. Keep SUPABASE_DB_URL server-side. Never expose database credentials or the worker token to browser code.

Schedule the function from PostgreSQL using pg_cron and pg_net. The scheduler retrieves the trigger token from Vault at invocation time; no secret is committed to source control.

## Safety

- No arbitrary code execution or shell execution.
- No public database access.
- No production customer data required for heartbeat.
- Node inspection is read-only.
- Unknown task types are not claimed by this worker.
- Public-live status is never inferred from a healthy worker heartbeat.
