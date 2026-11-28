# IZAKHONO Compute Manager

Private, provider-neutral control service for registering worker capacity and scheduling bounded compute jobs.

## Services

- `compute-manager`: authenticated HTTP API, persistent queue, worker registry, leases and audit events.
- `compute-worker`: non-privileged polling worker. It runs only the built-in allow-listed task types; it never executes arbitrary shell commands or user-supplied code.

## API

Administrator bearer token:
- `GET /health`
- `GET /api/compute/summary`
- `GET /api/compute/nodes`
- `POST /api/compute/nodes/:worker_id/drain` — stop assigning new work to a node.
- `POST /api/compute/nodes/:worker_id/resume` — return a recently seen enrolled node to scheduling.
- `GET /api/compute/jobs`
- `GET /api/compute/jobs/:id`
- `POST /api/compute/jobs/:id/cancel` — cancel queued work or revoke a currently leased job; a running task may finish locally, but its revoked lease cannot publish a result.
- `GET /api/compute/audit`
- `POST /api/compute/jobs` with `{ "type": "health-check|sha256|echo", "input": {}, "priority": 0 }`

## Build authorization (no execution dispatch)

- `POST /api/builds/authorize` validates an immutable build request against `BUILD_AUTH_POLICY_JSON`, persists the authorization and audit event, and returns `execution_started:false`.
- `GET /api/builds/:request_id` retrieves the persisted authorization record.
- The policy must include an exact `sourcePolicyBindings` entry pairing `source_policy_id` with its reviewed `source_policy_digest`, in addition to project, repository, profile, resource, network and artifact allowlists.
- The manager rejects missing/invalid policy and conflicting idempotency-key reuse. It does not invoke a shell, start BuildKit, or dispatch a build job.
- The executor capability broker, source-policy manifest verifier and artifact evidence verifier are separate layers. Rootless BuildKit execution and Builder Alpha artifact handoff are not active.

Worker enrollment is administrator-issued and one-time:
- `POST /api/compute/nodes/enroll` with `{ "worker_id": "node-01" }` returns a short-lived enrollment token exactly once.
- The worker consumes that token at `POST /worker/register` and receives a unique worker credential.
- The worker stores its credential in its private persistent `/data` volume; it is never returned by node inventory.
- `POST /worker/claim`
- `POST /worker/jobs/:id/complete`
- `POST /worker/jobs/:id/fail`

## Activate the private compute server on an Ubuntu/Docker host

From this directory's parent `products/izakhono-host`:

```sh
bash ./COMPUTE-ONLY-ACTIVATE.sh
```

This provisions missing internal secrets, starts only PostgreSQL + the private compute manager + worker, waits for a registered worker, and opens no public port. It does not require a domain, public TLS, Vercel or mail service. Keep the host protected and use a private authenticated SSH tunnel for operator access.

## Run locally

Node.js 22+:
```sh
COMPUTE_ADMIN_TOKEN='replace-with-secret' COMPUTE_WORKER_TOKEN='replace-with-another-secret' DATA_DIR=./data node server.mjs
```
In another process:
```sh
COMPUTE_MANAGER_URL=http://127.0.0.1:8082 COMPUTE_WORKER_TOKEN='replace-with-another-secret' node ../worker/worker.mjs
```

Run smoke test:
```sh
node smoke.mjs
```

## Security and current boundaries

- Administrator endpoints require the administrator bearer credential. Every worker receives a unique credential through a short-lived, one-time enrollment token; the manager stores only its SHA-256 hash.
- Worker credentials are persisted in a dedicated private volume with mode `0600`; the one-time enrollment token is removed from `.env` after successful activation.
- The worker has no Docker socket, host mounts, shell execution, or dynamic code execution.
- Job input is size-limited; queue length is bounded; leases expire and return jobs to the queue.
- Production persistence uses the owned PostgreSQL database and a transactional row lock, so multiple manager instances cannot claim the same queued lease concurrently. A local JSON-file adapter remains available for isolated smoke tests only.
- The compute state is currently stored as a single JSONB aggregate row. This is durable and transactionally serialized, but should be normalized into indexed node/job/audit tables as queue volume grows.
- Job resource requests include bounded CPU and memory requirements; workers advertise available capacity. Lease expiry is retried up to five times before the job is failed.
- Built-in tasks prove end-to-end scheduling only. Production app builds, sandboxed code execution, GPU scheduling and provider provisioning require dedicated isolated adapters and must not be enabled by passing arbitrary commands to this worker.
- Keep manager port 8082 private; do not publish it through public edge routing. Use an authenticated private operator tunnel/network.
