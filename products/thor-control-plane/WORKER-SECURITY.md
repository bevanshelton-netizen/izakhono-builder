# THOR coding-worker security boundary

## Execution model

A task is an instruction to a constrained worker, not permission to execute arbitrary code on the control-plane host. The worker contract in `src/worker-contract.mjs` validates the repository, distinct work branch, explicit changed-path allow-list, approved test commands and resource ceilings before dispatch.

The contract is a policy validator, **not an operating-system sandbox**. A production worker must run in an ephemeral isolated container or VM with:

- no host filesystem mounts except its disposable checkout;
- no Docker socket, host process namespace, privileged mode or inherited environment;
- network disabled by default; any exception must use an explicit destination allow-list;
- a short-lived GitHub installation token restricted to the approved repository, with read access for checkout and write access only in the publication phase;
- CPU, memory, wall-clock, process-count and output-size limits;
- secret redaction in logs and no access to production, payment, DNS or customer credentials;
- changed-file validation against the task allow-list before a patch can be published.

GitHub installation tokens are repository-scoped, not branch-scoped. THOR therefore combines repository installation scope with enforced task branch prefixes, changed-path allow-lists, separate read/write token profiles and independent verification of the exact commit, PR refs and complete changed-file list. Do not describe a GitHub installation token as branch-scoped.

## Release boundary

Workers may create a reviewable branch and pull request. They must not merge, promote, deploy, change DNS, provision paid resources, or modify production data. All such actions remain separate approval-gated workflows. Every result must include the commit SHA, changed-file list, test commands, exit codes and concise test output.

## Failure handling

A worker that loses its lease must stop and discard its workspace. A worker that exceeds a limit or touches a denied path must fail closed. Retries must use a fresh workspace and must not reuse untrusted generated artifacts.

## Current implementation status

The control-plane HTTP API enforces API-token hashes, per-worker token hashes, project-specific repository/branch/path/command/resource policies, and completion evidence (commit SHA, reviewable PR, changed paths, artifact digest and passing approved commands). The D1 adapter persists the validated worker envelope, and the coding-worker claim endpoint excludes tasks without one.

The coding-worker pipeline connects claims, heartbeats, repository checkout, local Ollama code generation, Docker sandbox execution, host-side GitHub publication and task completion. Model output is a bounded JSON file patch applied inside the disposable workspace before approved tests run; generated shell commands are not accepted. The runner aborts the sandbox when a heartbeat reports lease loss and will not publish or complete after that loss.

The GitHub App client and installation-token broker, read-only checkout provider, host-side REST publisher and independent result verifier exist as tested adapters. The Cloudflare Worker includes a WebCrypto-based verifier. The local Ollama adapter and supervised worker process entrypoint are implemented. CI exercises the SQLite-backed D1 adapter and Docker sandbox tests.

**Production gates still outstanding:** live D1/control-plane provisioning and migration; secret and project-policy configuration; a connected trusted owned host; Docker daemon ownership and host hardening; local Ollama model availability; installation of a real process supervisor and health monitoring; and a successful non-production end-to-end canary. The current owned laptop is not connected to SentinelX, so its runtime cannot yet be inspected or prepared remotely.

**Important isolation limitation:** Docker containers share the host kernel. This is an initial isolation layer, not a high-assurance boundary for hostile or adversarial code. Before processing untrusted production tasks, move execution to a hardened microVM or equivalent boundary (for example Firecracker/Kata/gVisor) and complete an independent escape review.

A successful CI test suite does not satisfy the production gates. Do not claim a worker is running until the host process and its health are independently observed. Do not connect the control plane to customer or production tasks until all applicable gates pass.
