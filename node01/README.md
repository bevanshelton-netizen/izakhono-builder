# IZAKHONO NODE01-SW

NODE01-SW is the software-defined execution foundation of IZAKHONO. It is portable across authorised Linux servers, VMs, cloud hosts, workstations and future dedicated infrastructure. NODE01 is software and a control/runtime capability—not the identity of a particular physical computer.

## Runtime v0.2

- Authenticated control API using a dedicated bearer token.
- Public health endpoint returns only minimal readiness information.
- Persistent JSON job store on the mounted data volume, written atomically.
- Detached typed jobs with status, bounded logs, cancellation while queued, and idempotency keys.
- Restart recovery for interrupted allowlisted jobs.
- Task catalogue and isolated workspace creation.
- Read-only node inspection task.
- Non-root Docker runtime and local-only host port binding.
- No arbitrary shell execution, remote shell, model-generated scripts or root execution.

## Supported tasks

| Task | Risk | Behaviour |
|---|---|---|
| `node.inspect` | Read-only | Returns runtime and resource diagnostics to an authenticated caller. |
| `workspace.create` | Low | Creates an isolated project workspace under NODE01 data root. |

The task allowlist is deliberately small. New operations require a reviewed adapter, explicit scope, timeout/resource limits, authorisation and tests.

## Run directly

Use a strong secret stored in the process environment or a secrets manager. Do not commit it to source control.

```bash
cd node01
export NODE01_CONTROL_TOKEN="$(openssl rand -hex 32)"
npm test
npm start
```

Health check:

```bash
curl http://127.0.0.1:8940/health
```

Authenticated task request:

```bash
curl -X POST http://127.0.0.1:8940/api/v1/jobs \
  -H "Authorization: Bearer $NODE01_CONTROL_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: create-project-001" \
  -d '{"task":"workspace.create","name":"project-alpha"}'
```

## Run with Docker Compose

Set `NODE01_CONTROL_TOKEN` in the deployment environment, then:

```bash
docker compose up -d --build
```

The host port is bound to loopback by default. Put a separately authenticated IZAKHONO gateway in front if remote access is required; do not expose NODE01 directly to the public internet.

## Data durability

Jobs and workspaces are stored under `NODE01_ROOT` (default `./node01-data`). Docker Compose mounts a persistent named volume. Job updates use temporary-file replacement and file sync. Back up this volume using the approved infrastructure backup process.

## Security boundaries

- Every API route except minimal `/health` requires a bearer token.
- The token is compared in constant time and must be provided when binding beyond loopback.
- The Docker process runs as the unprivileged `node` user.
- The API accepts task identifiers, not arbitrary shell commands.
- Job logs are bounded; outputs must not contain secrets.
- Host-level diagnostics and job data are available only to authenticated callers.
- The runtime does not install AI Commander or depend on a third-party command relay.

## Current scope and next gates

This is a single-runtime durable task foundation, not yet a multi-node fleet orchestrator. Next gates are signed node enrolment, scoped node identity, mTLS/short-lived credentials, policy-controlled task adapters, a durable shared queue for multi-instance operation, fleet rollout controls, and integration with IZAKHONO ONE Operations. Do not describe fleet control or production remote execution as live until those gates are implemented and verified.
