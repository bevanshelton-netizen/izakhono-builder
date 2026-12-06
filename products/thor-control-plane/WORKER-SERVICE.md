# THOR Host Worker Service

## Purpose

This Node process continuously claims one task at a time, checks out the registered repository, asks the owned-first local Ollama runtime for a bounded JSON patch, runs approved tests in the isolated Docker sandbox, publishes a scoped branch/PR from the host, and submits completion evidence.

The process is not a deployment. It requires a ready THOR control plane and a separately configured D1 database/result verifier before it can claim coding tasks.

## Entrypoint

From the repository root:

```bash
node products/thor-control-plane/src/thor-worker-service.mjs
```

The service polls until it receives SIGINT or SIGTERM. Run multiple copies with unique worker IDs to increase concurrency. Every worker must be registered in the control-plane worker-token hash map.

## Required host environment

| Variable | Purpose |
|---|---|
| `THOR_CONTROL_PLANE_URL` | HTTPS base URL of the ready THOR control-plane API |
| `THOR_WORKER_ID` | Unique registered worker identity |
| `THOR_WORKER_TOKEN` | Raw token for this worker; only its SHA-256 hash belongs in the control-plane configuration |
| `THOR_GITHUB_APP_ID` | GitHub App numeric ID |
| `THOR_GITHUB_APP_PRIVATE_KEY` | GitHub App RSA private key, stored only in the trusted host secret store |
| `THOR_GITHUB_REPOSITORIES` | JSON allow-list, e.g. `["owner/repository"]` |
| `IZAKHONO_LOCAL_MODEL_ENDPOINT` | Defaults to `http://127.0.0.1:11434/api/chat` |
| `IZAKHONO_LOCAL_MODEL` | Defaults to `qwen2.5-coder:3b` |

Optional settings:

- `IZAKHONO_MODEL_TRUSTED_HOSTS`: comma-separated host allow-list for the Ollama endpoint. Default is loopback only.
- `THOR_WORKER_POLL_MS`: default 5000; range 1000–60000.
- `THOR_WORKER_HEARTBEAT_MS`: default 20000; range 1000–300000. Keep this below one-third of the configured task lease.
- `THOR_GIT_TIMEOUT_MS`: default 120000; range 1000–900000.
- `THOR_MODEL_TIMEOUT_MS`: default 180000; range 1000–900000.

Do not commit a populated environment file. Do not put the private key or raw worker token in GitHub repository variables that are readable by coding jobs. Use the trusted host secret store.

## GitHub App permissions

Install the App only on the repositories that THOR is authorised to modify. Required permissions:

- Contents: read and write
- Pull requests: read and write
- Metadata: read

The host token broker requests contents-read for checkout, and contents-write/pull-requests-write for publication. The Cloudflare control-plane Worker also needs the App ID and private key in its secret store so its built-in WebCrypto verifier can issue a read-only installation token and verify completion evidence. GitHub installation tokens are repository-scoped, not branch-scoped. The publisher enforces the task branch and changed-file allow-list; the independent verifier checks the exact commit, PR head/base refs and complete PR file list.

## Security boundary

- Git checkout uses a temporary askpass script; the token is not embedded in the URL, command arguments or checkout metadata.
- The Git process receives only the environment required for checkout and the short-lived read token.
- The model endpoint is trusted-host allow-listed and runs on the host, not inside the sandbox.
- The model returns JSON file operations only. Generated shell commands are not accepted.
- The sandbox receives no Git metadata, GitHub credentials, model credentials or host environment. The Docker CLI itself receives only a narrow runtime environment allow-list.
- The sandbox has no network, read-only root, dropped capabilities, no-new-privileges and resource limits. Docker shares the host kernel; this is not a hostile-code microVM boundary.
- A heartbeat failure aborts the running container and blocks publication/completion.

## Go-live gates

Before starting a production worker:

1. Provision and migrate the dedicated THOR D1 database.
2. Configure the control-plane API token hash, per-worker token hashes and validated project policies.
3. Configure the independent GitHub result verifier on the control-plane server.
4. Install the GitHub App on only the approved repositories and store its private key in the host secret store.
5. Verify Ollama is running locally and the configured model is available.
6. Verify Docker daemon ownership, worker-host hardening, disk capacity and log rotation.
7. Run one canary task against a non-production repository and inspect the resulting commit, PR, changed-file list and test evidence.
8. Confirm the worker supervisor, health monitoring and stop/restart behaviour.

A successful CI test suite does not satisfy these production gates. No worker is claimed to be running until the host process and its health are independently observed.
