# THOR Control Plane — orchestration MVP

This package is the provider-neutral task control plane for the IZAKHONO build system. It separates task state and worker authorization from repository-code execution.

## Current capability

- Submit project-scoped tasks with dependencies, bounded retries and priority.
- Persist tasks through the D1 adapter or exercise the orchestration core with the test-only memory store.
- Claim only runnable tasks; recheck leases and dependency predicates in the conditional update.
- Require explicit per-project repository, base-branch, work-branch, path, command and resource policies.
- Authenticate API clients and individual workers using SHA-256 token hashes; raw tokens are never stored in task records.
- Support worker claim, heartbeat, completion, failure and task cancellation endpoints.
- Require structured completion evidence: commit SHA, scoped branch, GitHub PR URL, changed-file list, artifact digest and passing evidence for every approved command. A configured independent verifier must confirm the actual GitHub commit/PR before a task can be marked successful; the default Worker fails closed without it.
- Run approved commands in a disposable Docker sandbox with network disabled, read-only container root, dropped Linux capabilities, no-new-privileges, bounded CPU/memory/PIDs, bounded output/time, no Git metadata or host secrets, post-run changed-path enforcement, and abort-on-lease-loss support. Docker shares the host kernel, so this is not the final hostile-code boundary; production should use a hardened microVM or equivalent.
- Join task claims, lease heartbeats, local Ollama code generation, sandbox execution, host-side publication and completion evidence through the coding-worker runner.
- Run a continuously polling Node worker service that starts from environment-only configuration and stops cleanly on SIGINT/SIGTERM. Model inference runs on the trusted host and applies a bounded JSON patch to the disposable workspace before tests; repository credentials are not passed to the model or sandbox.
- Use the owned-first Ollama adapter with the Qwen 2.5 Coder 3B baseline, bounded source context, strict JSON patch output, path allow-list enforcement and no generated shell commands.
- Obtain short-lived GitHub App installation tokens through a repository allow-list and host-only callback. Tokens are restricted to one repository and minimum contents/pull-request permissions; GitHub installation tokens are repository-scoped, not branch-scoped.
- Independently verify the reported GitHub commit, open pull request, exact head/base refs and complete changed-file list before accepting completion.
- Check out the registered base branch through a host-side Git adapter using a read-only, repository-scoped installation token. Credentials are supplied via a temporary askpass environment, never embedded in the URL or persisted in the checkout.
- Publish sandbox-produced files through the host-side GitHub REST adapter using a short-lived write token. It creates a scoped branch, commit and reviewable pull request without exposing the token to the sandbox.
- Exercise the sandbox in CI, including a test that verifies public internet access is unavailable from the container.
- Expose health, readiness and an authenticated portfolio snapshot.
- Persist validated worker envelopes with tasks; tasks without an envelope are not claimable by the coding-worker API.

## Start a host worker

The service entrypoint is `node products/thor-control-plane/src/thor-worker-service.mjs`. It requires the control-plane URL, worker identity/token, GitHub App ID/private key, explicit repository allow-list and a reachable local Ollama endpoint. See `WORKER-SERVICE.md` for the exact environment contract. Starting this process does not deploy the control plane or make it ready; the API, D1 schema and independent verifier must already be configured.

## Run tests

Requires Node.js 20 or newer:

```bash
node --test products/thor-control-plane/src/*.test.mjs
```

## Production boundary

The HTTP Worker is a control-plane API only. It never executes repository code. The worker contract and completion evidence checks are policy gates, **not an operating-system sandbox**.

Still outstanding before live production use:

- provision and migrate a real D1 database, then run concurrency and crash-recovery tests against it;
- configure API-token hash, per-worker token hashes and project-policy map in the Cloudflare secret store;
- connect a concrete GitHub App installation client and run a real end-to-end canary worker;
- provide a continuously supervised worker service and independent sandbox escape/security review;
- implement and connect the model adapter;
- deploy the Worker and verify its live health/readiness endpoints;
- connect an independently owned execution node and prove end-to-end task execution.

No model API, external builder credits, production credential, database, DNS change or production deployment is included in this code change.
