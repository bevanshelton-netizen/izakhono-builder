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

## Outbound IZAKHONO ONE connection

When the node has been registered in IZAKHONO ONE and a dedicated node-agent token has been issued, configure these environment variables in the deployment secret store:

- `IZAKHONO_CONTROL_PLANE_URL`: the public HTTPS base URL of the IZAKHONO ONE node gateway.
- `NODE01_NODE_ID`: the exact registered node identifier.
- `NODE01_AGENT_TOKEN`: the dedicated credential for this node only.
- `NODE01_HEARTBEAT_INTERVAL_MS`: defaults to 30 seconds.
- `NODE01_JOB_POLL_INTERVAL_MS`: defaults to 5 seconds.

The agent initiates outbound HTTPS requests only. It reports heartbeats, claims one centrally queued job at a time, executes only the reviewed typed task allowlist, and reports the result while it still owns the database lease. It never opens an inbound management port on the node. A retried `workspace.create` uses the shared job ID as its idempotency key, so an interrupted completion report does not create duplicate workspaces.

Do not populate the node-agent token from another integration or reuse a control-plane credential. The gateway must already have the node registered and the dedicated token provisioned; otherwise the agent will remain disconnected and will not claim jobs.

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


## Outbound IZAKHONO ONE heartbeat (optional)

To enrol a previously registered NODE01-SW runtime for outbound health reporting, configure all of these values in its protected runtime environment:

- `IZAKHONO_CONTROL_PLANE_URL=https://<owned-gateway-host>`
- `NODE01_NODE_ID=<pre-registered-node-id>`
- `NODE01_AGENT_TOKEN=<dedicated-node-token>`
- Optional: `NODE01_HEARTBEAT_INTERVAL_MS=30000`
- Optional: `GIT_COMMIT_SHA=<deployed-source-revision>`

The runtime initiates outbound HTTPS heartbeats; no inbound management port is needed. Do not put tokens in source files, Docker images, command-line arguments, or logs. The gateway must already be deployed with the exact node ID/token mapping, and the node must be registered by an authorised control-plane operator. Supplying only some of the required variables is a configuration error. Without these variables, the local runtime operates independently and does not contact the control plane.

The current heartbeat reports liveness and revision only. It does not accept remote jobs or execute commands from the gateway.


## Shared IZAKHONO ONE job queue — development status

NODE01-SW source now has a corresponding IZAKHONO ONE durable job queue design. The control plane stores typed jobs centrally, uses a database-backed atomic lease for node claims, and records job events. Only the currently reviewed tasks `node.inspect` and `workspace.create` are accepted; workspace creation requires owner approval. No arbitrary shell commands are accepted.

The shared queue schema is supplied as a migration under `supabase/migrations/`. It is not automatically applied by this runtime and must be reviewed and applied through the authorised Supabase migration process. A dedicated node token and a fresh node heartbeat are required before a node can claim a job. The node-agent polling/execution/completion loop is still a separate integration step; a claim API alone does not mean remote work is being executed.


## Short-lived scoped access tokens

The runtime supports HMAC-SHA256 signed access tokens in addition to the static administrative bearer token used for local bootstrap and break-glass administration. Configure `NODE01_TOKEN_SIGNING_SECRET` with at least 32 random bytes and set the exact `NODE01_NODE_ID` expected in token claims. Never commit the signing secret.

A token has the form `v1.<base64url-json-claims>.<base64url-hmac>`. Claims must include:
- `aud: "node01-sw"`
- `sub: <exact NODE01_NODE_ID>`
- `jti: <unique token identifier, at least 12 characters>`
- `iat` and `exp` as Unix seconds; maximum lifetime is 15 minutes
- `scopes`, containing only approved scopes: `node.read`, `workspace.read`, `workspace.write`, `jobs.read`, `jobs.write`, `jobs.cancel`

The runtime rejects expired, not-yet-valid, incorrectly signed, wrong-node, overlong, unknown-scope and revoked tokens. Insufficient scope returns HTTP 403; invalid or expired credentials return HTTP 401.

### Revocation

To revoke a scoped token, add its `jti` to the JSON array in `NODE01_ROOT/revoked-token-ids.json`. The runtime checks this file on each authenticated request, so the change takes effect without restarting the service. Keep this file writable only by trusted host administrators and include it in protected backups. If the revocation file exists but is malformed or unreadable, scoped authentication fails closed with HTTP 503.

The existing `NODE01_CONTROL_TOKEN` remains a full-administrator compatibility credential. Protect it as a break-glass secret, rotate it through the host secret manager, and do not issue it to routine workloads. Scoped-token support does not yet provide a token-issuance service; an authorised control-plane issuer must sign tokens with the matching secret. No remote task execution is enabled by this change.


### Shared job polling bridge (development)

When the outbound control-plane URL, node ID, node-agent token **and** local `NODE01_CONTROL_TOKEN` are configured, the agent also claims at most one shared job after a successful heartbeat. It submits the same allowlisted task to the local authenticated runtime API using the shared job ID as an idempotency key, polls the local durable job record, and reports a bounded result through the lease-owner completion endpoint. If the local runtime token is absent, the agent sends heartbeats only and does not claim work. The current tasks remain `node.inspect` and approval-gated `workspace.create`; arbitrary shell execution is not supported.

The durable queue schema and private-schema RPC bridge have been applied to the IZAKHONO Supabase project. The `izakhono-one-api` Edge Function is deployed at version 24 and now serves the owner Command Centre and authenticated node-control routes. The outbound agent calls that HTTPS function directly using the `node_control` action envelope; it does not need an inbound port or a separate public node gateway. The code is CI-tested, but remote execution is not yet production-verified because no node is enrolled, no dedicated node-agent credential has been issued, and no agent heartbeat has been received.


The IZAKHONO ONE owner registration workflow stores only a SHA-256 hash of the dedicated node-agent token. The outbound agent presents the one-time-issued token over HTTPS; the gateway verifies it against the active, non-revoked database credential record. Do not copy the raw token into source control or reuse a control-plane secret. The JSON node-token environment map is retained only for test/legacy adapters; the production Supabase adapter uses database-backed verification.


## Owner Command Centre

The owner Command Centre now contains source-level registration and operations controls for NODE01, including one-time token display, fleet state, owner security attestation, and the durable shared queue. It calls the authenticated IZAKHONO ONE Edge Function; the browser never receives the service-role key. Registration and job submission are blocked by owner/FORTRESS checks and node readiness. Security posture becomes ready only after the owner completes the explicit baseline checklist; that status is labelled owner-attested, not independently verified.

The owner Command Centre is served by the deployed Edge Function at `https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-api?command_centre=1`. Queue reads and writes use the service-role-only `public.iz_one_node_jobs_control` RPC bridge; the `one` schema remains private and is not exposed directly through PostgREST. Owner operations still require verified owner authentication and FORTRESS approval.


The owner Command Centre supports token rotation and revocation. Rotation replaces the active token hash and displays the new raw token once; update the node's `NODE01_AGENT_TOKEN` secret immediately. Revocation disables the active credential. The old token is not recoverable.


## Secret strength

For a non-loopback runtime bind, `NODE01_CONTROL_TOKEN` must contain at least 32 bytes; the runtime refuses weaker values. The outbound agent also refuses a `NODE01_AGENT_TOKEN` shorter than 32 characters. Generate independent secrets (for example, `openssl rand -hex 32`) and keep both in the authorised secret manager. Do not use the same value for both tokens.


## Connect the software runtime to IZAKHONO ONE

Copy `.env.example` to `.env`, then set the local administrator token and the node identity/agent token issued by the owner Command Centre. Generate the local token with `openssl rand -hex 32`; do not generate the agent token yourself. Set the outbound endpoint to the deployed Edge Function URL (do not add a trailing slash):

```dotenv
IZAKHONO_CONTROL_PLANE_URL=https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-api
NODE01_NODE_ID=<the node_id returned by owner registration>
NODE01_AGENT_TOKEN=<the one-time token shown by the owner Command Centre>
NODE01_CONTROL_TOKEN=<independent local runtime administrator token, at least 32 bytes>
NODE01_ROOT=/data/node01
```

Keep the agent token and local control token separate. Store them only in the authorised runtime secret manager. Do not put either value in Git, chat, container image layers or public environment configuration. The node becomes eligible to claim jobs only after registration, an active agent credential, a fresh heartbeat and the owner security attestation are all present. The owner attestation is not independent security certification.


## Existing managed NODE01 control heartbeat

The Supabase project already runs the scheduled `node01-control-plane-heartbeat` every minute. Its managed heartbeat has been observed healthy, but the authoritative `public.node01_control_state` row still reports `execution_status=control-plane-only`, `worker_status=not-attached`, `public_status=not-live`, and `host_dependency=none`. This is a managed control-plane heartbeat, not evidence of a remote execution worker. It is deliberately kept separate from the new `one.node_registry` worker enrollment and shared job queue.
