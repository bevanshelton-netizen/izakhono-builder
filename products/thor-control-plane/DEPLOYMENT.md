# THOR Control Plane deployment contract

The THOR control-plane API, D1 adapter, coding-worker pipeline, GitHub App adapters, local Ollama adapter and constrained Docker sandbox are implemented and covered by CI. This repository does not contain a provisioned production D1 database, production secrets, or a running supervised worker. CI success is not a production deployment.

**Infrastructure rule:** inspect and use IZAKHONO-owned runtime infrastructure first. Do not provision or deploy to an external provider until the owner explicitly approves that route. Do not create billable resources as part of preparation.

## Required resources

1. A dedicated D1 database owned by IZAKHONO for THOR only, if and when the owner approves the Cloudflare control-plane route.
2. A Worker named `izakhono-thor-control-plane`, bound only to the dedicated THOR database.
3. A high-entropy API token; store only its SHA-256 hex digest in `THOR_API_TOKEN_SHA256`.
4. One independently generated worker token per worker ID; store the JSON map of worker IDs to SHA-256 digests in `THOR_WORKER_TOKEN_HASHES`.
5. A `THOR_PROJECT_POLICIES` JSON map. Each project policy must specify `repository`, `baseRef`, `workRefPrefix`, `allowedPaths`, `commands`, `limits`, and optionally `maxAttempts`.
6. A GitHub App installed only on approved repositories, with contents read/write, pull-request write and metadata read permissions. Checkout uses a read-only installation token; publication uses a separate write token. GitHub installation tokens are repository-scoped, not branch-scoped, so branch and changed-path restrictions are additionally enforced by the publisher and independent result verifier.
7. A dedicated trusted host with Docker, the local Ollama runtime and a supervised THOR worker service. Store its secrets only in the host secret store; never expose them to the sandbox.
8. `THOR_LEASE_MS` between 1000 and 900000 milliseconds.

## Provision and deploy

Only after the hosting route and resources have been explicitly authorized:

1. Create the dedicated database and record its actual database ID.
2. Copy `wrangler.toml.example` to `wrangler.toml`; replace the database ID and review the Worker name and compatibility date.
3. Apply migrations in order: `wrangler d1 migrations apply thor-control-plane --remote`.
4. Set `THOR_API_TOKEN_SHA256` and `THOR_WORKER_TOKEN_HASHES` with the provider's secret store.
5. Set the project policy map as a protected Worker variable/secret. Never commit raw tokens or populated environment files.
6. Configure the GitHub App ID/private key and the independent result-verifier settings in the control-plane secret store.
7. Verify readiness configuration and policy scope before any deployment.
8. Deploy only after the database schema, secrets, project policies and rollback plan have been independently reviewed.
9. Confirm `GET /health` returns 200 and `GET /ready` returns 200 with all required checks true.
10. Run a non-production canary against a dedicated test repository. Verify claim, heartbeat, lease expiry, failure/retry, exact commit/PR evidence, changed-file allow-list, completion and cancellation.

## Host worker

The process entrypoint is `node products/thor-control-plane/src/thor-worker-service.mjs`. Required settings are documented in `WORKER-SERVICE.md`. It must run only on a dedicated trusted host with Docker available and the local model runtime reachable. Install a real supervisor, health monitoring, log rotation, disk monitoring and tested stop/restart behaviour. A process entrypoint or successful CI test is not proof that the service is running.

## Production acceptance boundary

The control-plane Worker stores task state and coordinates worker leases; the separate host worker executes the constrained coding pipeline and can publish reviewable branches/PRs. Neither component is authorization to merge, promote, deploy products, change DNS, provision paid resources or modify production data.

The coding-worker pipeline, repository checkout, GitHub App token broker, host-side publisher, independent result verifier and Docker sandbox are implemented and tested. Production use remains blocked until the live control plane and database are provisioned, all secrets and repository policies are configured, the trusted owned host and supervised worker are running, the local model is available, and an end-to-end non-production canary passes.

Docker shares the host kernel and is not a high-assurance boundary for hostile code. Before processing untrusted or adversarial code, require a hardened microVM or equivalent isolation boundary and an independent sandbox escape/security review. Do not connect THOR to customer or production coding tasks before every applicable gate passes.
