# THOR coding-worker security boundary

## Execution model

A task is an instruction to a constrained worker, not permission to execute arbitrary code on the control-plane host. The worker contract in `src/worker-contract.mjs` validates the repository, distinct work branch, explicit changed-path allow-list, approved test commands and resource ceilings before dispatch.

The contract is a policy validator, **not an operating-system sandbox**. A production worker must run in an ephemeral isolated container or VM with:

- no host filesystem mounts except its disposable checkout;
- no Docker socket, host process namespace, privileged mode or inherited environment;
- network disabled by default; any exception must use an explicit destination allow-list;
- a short-lived token scoped to one repository and one branch, with read access to the base branch and write access only to the task branch;
- CPU, memory, wall-clock, process-count and output-size limits;
- secret redaction in logs and no access to production, payment, DNS or customer credentials;
- changed-file validation against the task allow-list before a patch can be published.

## Release boundary

Workers may create a reviewable branch and pull request. They must not merge, promote, deploy, change DNS, provision paid resources, or modify production data. All such actions remain separate approval-gated workflows. Every result must include the commit SHA, changed-file list, test commands, exit codes and concise test output.

## Failure handling

A worker that loses its lease must stop and discard its workspace. A worker that exceeds a limit or touches a denied path must fail closed. Retries must use a fresh workspace and must not reuse untrusted generated artifacts.

## Current implementation status

The control-plane HTTP API now enforces API-token hashes, per-worker token hashes, project-specific repository/branch/path/command/resource policies, and completion evidence (commit SHA, reviewable PR, changed paths, artifact digest and passing approved commands). The D1 adapter persists the validated worker envelope, and the coding-worker claim endpoint excludes tasks without one.

A disposable Docker sandbox runner now exists and is exercised in CI. It disables container networking, uses a read-only root filesystem, drops capabilities, applies no-new-privileges and bounded CPU/memory/PIDs, withholds Git metadata and host secrets, and enforces changed-path scope after execution.

**Important limitation:** Docker containers share the host kernel. This is an initial isolation layer, not a high-assurance boundary for hostile or adversarial code. Production execution should move to a hardened microVM or equivalent boundary (for example Firecracker/Kata/gVisor), with an independent escape review. The coding-worker runner now connects claims, heartbeats, checkout, local Ollama code generation, Docker sandbox execution, host-side GitHub publication and task completion. Model output is a bounded JSON file patch applied inside the disposable workspace before approved tests run; generated shell commands are not accepted. The runner aborts the sandbox when a heartbeat reports lease loss and will not publish or complete after that loss. GitHub publication uses a host-only, repository-scoped installation token and creates a reviewable branch/PR. The repository checkout adapter and concrete GitHub App installation client are still required.

The GitHub result verifier, repository-scoped installation-token broker and host-side GitHub REST publisher now exist as tested adapters. The local Ollama model adapter is also wired into the worker pipeline. A host-side Git checkout provider now uses a read-only repository token, isolated Git configuration, disabled hooks/LFS smudge and a temporary askpass file; it verifies the checked-out branch and commit. The Docker CLI receives only a narrow allow-list of runtime environment variables, not the worker's GitHub App private key or API tokens. A concrete GitHub App installation client, live D1 deployment, continuously supervised worker service and independent sandbox escape/security review remain outstanding. Until the verifier is wired, readiness remains false and worker claims/completion are rejected. Do not connect the control plane to untrusted production tasks until those gates pass.
