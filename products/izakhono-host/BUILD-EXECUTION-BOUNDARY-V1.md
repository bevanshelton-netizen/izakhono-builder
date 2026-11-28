# IZAKHONO HOST — Isolated Build Execution Boundary v1

**Project:** IZAKHONO HOST  
**Project ID:** IZK-HOST-001  
**Status:** Security architecture and implementation gate; not an active build service  
**Related integration:** Existing IZAKHONO Builder Alpha pipeline

## 1. Purpose

Introduce a dedicated build-execution trust boundary without expanding the privileges of the general compute worker or control plane. The current compute worker remains limited to `health-check`, `sha256` and `echo`. It must never execute arbitrary shell commands, Docker commands, build scripts or customer-supplied code.

The build plane will be a separately deployed, replaceable service. Its first implementation target is rootless BuildKit, with an authenticated broker and a narrow artifact handoff into the existing Builder Alpha validation pipeline.

## 2. Non-negotiable security invariants

1. **No Docker socket:** neither the general compute worker nor the build executor receives `/var/run/docker.sock` or a host container-runtime socket.
2. **No privileged container:** no `privileged: true`, host PID/network namespaces, host root mounts or broad host capabilities.
3. **Rootless execution:** BuildKit daemon and build processes run without host root. The selected rootless image and runtime configuration must be verified against the target kernel before activation.
4. **Separate identity:** build broker, build daemon, source fetcher and artifact publisher use distinct service identities and credentials.
5. **Private control path:** BuildKit's control socket is private to the broker/build service network. It is never published to the host or public network.
6. **Ephemeral workspace:** every build receives a unique temporary workspace and cache namespace. Workspace contents are destroyed after artifact and evidence capture, including on cancellation and failure.
7. **Bounded resources:** every build has hard CPU, memory, disk, process, concurrency and wall-clock ceilings. Defaults are conservative and owner-configurable.
8. **Restricted source:** builds may read only an explicitly authorized repository, immutable commit SHA and declared build context. No arbitrary URL, branch tip or untrusted submodule is accepted.
9. **Controlled egress:** build network access is denied by default. When dependency downloads are necessary, route through an auditable egress proxy with an explicit host allowlist. A Docker bridge alone is not an egress security control.
10. **No secret inheritance:** production secrets, deployment credentials, signing keys and control-plane credentials are never mounted into build steps or supplied as build arguments.
11. **Artifact-only handoff:** the build service returns an OCI artifact reference or archive, immutable digest, source commit, build metadata, SBOM and provenance. It cannot deploy or promote an artifact.
12. **Independent acceptance:** Builder Alpha revalidates the manifest, artifact digest, provenance, vulnerability policy and runtime health before any promotion.
13. **Auditable lifecycle:** enqueue, authorization, start, cancellation, timeout, completion, artifact publication and rejection events are recorded with correlation IDs.
14. **Fail closed:** missing policy, invalid signatures, expired authorization, unavailable evidence storage or exceeded resource limits cause rejection, not a permissive fallback.

## 3. Intended component boundaries

| Component | Responsibility | Must not do |
|---|---|---|
| HOST compute manager | Queue and track a build request by ID and policy reference | Execute build commands |
| Build authorization broker | Validate owner-approved project, source SHA, manifest and quotas; mint short-lived scoped job authorization | Accept arbitrary shell or arbitrary source URLs |
| Rootless BuildKit executor | Execute the declared build in an isolated ephemeral workspace | Access host Docker socket, deployment secrets or public control APIs |
| Egress proxy | Enforce dependency host allowlist and log outbound requests | Become a general-purpose open proxy |
| Artifact publisher | Store immutable OCI output and evidence under a content digest | Promote or deploy the output |
| Builder Alpha | Independently validate and test the returned artifact | Trust a worker's success flag without checking evidence |

The broker-to-executor protocol must be a versioned, typed job contract. The job contract must not contain a shell command field.

## 4. Build request contract

The initial request schema is intentionally narrow:

- `request_id`: unique idempotency key;
- `project_id`: registered IZAKHONO project identifier;
- `source_repository_id`: allowlisted repository identity, not a free-form URL;
- `source_commit_sha`: full immutable commit SHA;
- `manifest_digest`: digest of the validated build manifest;
- `build_profile`: an allowlisted profile such as `node-web-v1` or `static-site-v1`;
- `resource_class`: policy-selected CPU/memory/disk/time ceiling;
- `network_policy_id`: explicit egress policy, defaulting to no egress;
- `artifact_policy_id`: output format, retention and evidence requirements.

The executor derives the build invocation from a versioned, reviewed profile. It does not accept a caller-supplied Dockerfile path outside the checked-out context, command string, entrypoint override, mount list or runtime flags.

## 5. Versioned typed contracts (B1 foundation)

The first machine-readable contracts are now defined:

- `contracts/build-request.v1.schema.json` — strict request schema. It requires a registered project ID, repository identity, immutable full commit SHA, SHA-256 manifest digest, allowlisted build profile, resource class, network policy, artifact policy, requester and expiry.
- `contracts/build-result.v1.schema.json` — strict signed result envelope. A completed build must carry an OCI media type, immutable artifact digest/reference, SBOM reference, provenance reference, signer key ID and signature. A failed or rejected build must carry a bounded failure code/message instead of pretending an artifact exists.

Both schemas reject undeclared properties. Neither contains a free-form shell/command field. The contract CI parses both JSON schemas and checks the critical closed-schema and artifact/evidence requirements.

The runtime contract foundation now exists in `runtime/build-boundary/build-contract.mjs`:

- `validateBuildRequest` enforces a closed request shape, full immutable commit SHA, SHA-256 manifest digest, bounded expiry (no more than 15 minutes), allowlisted build profiles/resource classes and explicit project/repository/network/artifact policy membership.
- `verifyBuildResult` enforces closed top-level and nested result shapes, success-versus-failure evidence rules, exact binding to the authorized request, and Ed25519 signature verification over deterministic canonical JSON.
- `build-contract.test.mjs` supplies adversarial Node test cases for command injection fields, mutable source refs, expired/overlong authorization, allowlist violations, missing policy, signature tampering, source binding mismatch, nested undeclared fields and honest failure results.
- The Build Boundary CI now runs these tests using Node's built-in test runner.

The HOST compute manager now exposes an administrator-authenticated authorization boundary:

- `POST /api/builds/authorize` validates the request against `BUILD_AUTH_POLICY_JSON`, persists an authorization record in the existing PostgreSQL-backed state store (or local test store), and records an audit event.
- `request_id` is an idempotency key. Repeating the identical request returns the existing authorization; reusing the same ID with different content returns HTTP 409.
- `GET /api/builds/:request_id` returns the persisted authorization record without its internal request fingerprint.
- The policy must explicitly list `projects`, `repositories`, `networkPolicies` and `artifactPolicies`; optional `profiles` and `resourceClasses` further restrict access. Missing or malformed policy fails closed.
- Authorization responses explicitly report `execution_started:false`. This endpoint does not dispatch a compute job or run customer code.

Example policy (configure as a protected server-side environment variable; do not commit real project allowlists or secrets):

```json
{
  "projects": ["IZK-HOST-001"],
  "repositories": ["github:bevanshelton-netizen/izakhono-builder"],
  "networkPolicies": ["network-none-v1"],
  "artifactPolicies": ["oci-private-v1"],
  "profiles": ["node-web-v1", "static-site-v1"],
  "resourceClasses": ["build-small", "build-medium"]
}
```

The validator and broker endpoint still do not issue worker-bound execution credentials, enforce a durable distributed replay nonce, create isolated workspaces, or execute BuildKit. Request-ID idempotency is persisted, but a separately scoped executor credential and its replay protection remain unimplemented. No build request is dispatched to a worker.


## 5.1 Runtime authorization broker foundation

The runtime broker implementation now lives in `runtime/build-boundary/authorization-broker.mjs` and uses the strict request validator in `build-contract.mjs`.

- Authorization is restricted to project, repository, source commit, manifest digest, profile, resource class and named network/artifact policies that pass the explicit allowlist.
- The broker signs a short-lived Ed25519 capability for the dedicated rootless-executor audience. The default TTL is 60 seconds and the hard maximum is five minutes; request expiry can shorten it.
- The request ID must be claimed in a durable store before an authorization is issued. The store contract requires an atomic unique claim; the executor separately redeems the token JTI through an atomic one-time consume operation.
- The broker requires a single transactional `authorizeOnce` operation that inserts the request claim and audit event together. Missing keys, missing store functions, replay, or store failures fail closed.
- The verifier checks the signature, audience, expiry, and exact request/project/source/manifest binding. Redemption rejects a second use of the same JTI.
- Added `authorization-broker-http.mjs` and the PostgreSQL-backed `compute-manager/build-broker.mjs` runner. The service exposes only `GET /health` and authenticated `POST /v1/authorize`, defaults to loopback binding, rejects non-loopback bind addresses, limits request bodies to 64 KiB, and returns no-store responses. It loads the signing key, policy and admin token from environment configuration; no secret is committed. The service is implemented but not deployed or wired into the manager's existing authorization route. No executor consumes these tokens yet.

The broker's store interface is intentionally explicit:
`claimRequestId(requestId, record)`, `consumeJti(jti, expiresAt)`, and `appendAudit(event)`. Production adapters must enforce unique constraints and transaction semantics in PostgreSQL; a process-local Map is not an acceptable production implementation.

## 5.2 Artifact and evidence verification foundation

`runtime/build-boundary/build-evidence.mjs` adds a pre-acceptance verifier for an OCI manifest, SBOM and signed in-toto/SLSA provenance statement.

- Recomputes the SHA-256 digest from the exact OCI manifest bytes and requires the OCI image-manifest media type and core manifest structure.
- Accepts bounded SPDX 2.x or CycloneDX 1.5/1.6 SBOM JSON and rejects unknown or malformed formats.
- Verifies an Ed25519 signature over canonicalized provenance and checks that the provenance statement binds both the recomputed OCI manifest digest and the exact SBOM bytes as separate subjects.
- Binds provenance to the authorized repository identity, immutable source commit, manifest digest and allowlisted build profile; requires a declared builder identity.
- Applies input-size ceilings to manifest, SBOM and provenance before parsing.

This is an evidence-verification library, not yet a registry fetcher or Alpha workflow integration. The future adapter must fetch artifact/evidence by immutable reference, pass the exact bytes to this verifier, and only then import the image into Alpha's existing independent health gate. Unit tests cover tampering, mismatched source binding, artifact digest mismatch, SBOM substitution and invalid SBOM format.

## 5.3 Rootless BuildKit launch profile

Added `buildkitd.rootless.toml`, `START-ROOTLESS-BUILDKIT.sh` and an expanded `ROOTLESS-BUILDKIT-PREFLIGHT.sh`.

The profile is intentionally conservative:

- BuildKit v0.34.2 or newer is required for the enforced `proxyNetwork` feature.
- OCI worker is rootless, process sandboxing remains enabled, parallelism is capped at one, and containerd/Gateway frontend/CDI are disabled.
- No insecure entitlements are enabled (`network.host`, `security.insecure` and `device` remain unavailable).
- The launcher uses RootlessKit with `slirp4netns` and `--disable-host-loopback`; BuildKit is reachable only through a per-user Unix socket.
- The launcher refuses to start without HTTP and HTTPS upstream proxy configuration, an explicit egress-policy ID and an empty `NO_PROXY` bypass list.
- The upstream proxy is an external prerequisite and must enforce a reviewed destination allowlist with default-deny behavior. The policy ID is an auditable reference, not proof that the proxy enforces the policy.
- Every build request carries an allowlisted `source_policy_id` and allowlisted SHA-256 `source_policy_digest` in its signed executor capability and must supply the corresponding source-policy file that pins or denies image, Git and HTTP sources. The source-policy ID and exact manifest digest are persisted in PostgreSQL authorization/audit records and must both be present in signed provenance. Changing policy contents requires a new digest and explicit allowlist approval. BuildKit proxy-network enforcement covers build-step exec traffic; it does not replace source policy for non-exec resolver/Git/HTTP fetches.

Important limitation: Rootless BuildKit's worker networking has rootless-specific host-network behavior. RootlessKit isolates the daemon network namespace from the host, while BuildKit's proxy-network feature routes build-step HTTP(S) traffic through its proxy. This does not by itself prove complete egress isolation or a sandbox boundary. Raw network paths, source resolver behavior, DNS, proxy bypass attempts, kernel behavior and sandbox escape resistance must be tested on the actual dedicated Linux host. The executor remains disabled until those tests pass.

The configuration and launch controls are statically checked in Build Boundary CI. CI does not start BuildKit or claim a sandbox test.

A systemd user-service template is supplied at `izakhono-rootless-buildkit.service.example`. It applies hard service-level ceilings (2 CPU cores, 4 GiB memory, no swap, 512 tasks, 8,192 open files), private temporary storage, kernel protection settings and explicit writable paths. `buildkit.env.example` contains placeholders only; the owner must configure a real TLS-protected default-deny egress proxy, policy ID and private environment file. The example unit assumes the project is installed at `$HOME/izakhono-host`; adjust `ExecStart` if the installation path differs. Before enabling it, create `$HOME/.local/share/buildkit` and `$HOME/.config/izakhono`, copy the environment example to `buildkit.env`, replace the proxy placeholder with a real TLS-protected filtering proxy, install its CA into the executor trust store if privately issued, and restrict the environment file to mode 0600. Never disable TLS verification. The service creates a private 0700 runtime directory under `$XDG_RUNTIME_DIR`.

The service template is not installed or enabled. It intentionally remains a long-running daemon; a separate executor must enforce per-build wall-clock deadlines and cleanup. It sets `Delegate=yes` so the rootless worker can use its delegated cgroup subtree. The unit deliberately does not set `NoNewPrivileges` or `RestrictSUIDSGID`, because subordinate-ID mapping helpers may require their setuid behavior; the process remains unprivileged and the helper binaries/ranges are checked by preflight. The actual host must prove that systemd user cgroup delegation is active and that the configured resource limits apply to BuildKit child processes. The 4 GiB/2-core ceiling is a conservative starting profile and must be checked against host capacity before activation.


## 5.4 Immutable source-policy manifest

Added `contracts/source-policy.v1.schema.json` and `runtime/build-boundary/source-policy.mjs`.

The source-policy manifest is a separate, strict JSON contract that lists:
- Exact egress DNS hosts (wildcards and IP literals are rejected)
- OCI base-image references paired with immutable SHA-256 digests
- HTTPS download URLs paired with SHA-256 checksums
- HTTPS Git repositories paired with full immutable commit SHAs
- The source repository and build profile to which the policy applies

The verifier hashes the exact manifest bytes, checks the signed request's `source_policy_id` and `source_policy_digest`, validates the repository/profile binding, rejects undeclared fields, and confirms every source host is in the exact egress allowlist. The authorization policy uses an explicit ID-to-digest pair, so a valid policy ID cannot be combined with an unrelated digest.

This verifier does not yet compile the manifest into BuildKit's native source-policy JSON or fetch the manifest from a trusted policy store. That adapter and executor-side call are still required. The broker binds the approved ID/digest pair; the executor must verify the actual manifest bytes with this module before any BuildKit invocation. No build is authorized for execution until that check is wired in.

## 6. Rootless BuildKit deployment requirements

The proposed implementation uses the upstream `moby/buildkit:rootless` image only after its digest is pinned and its behavior is validated on the target host.

`ROOTLESS-BUILDKIT-PREFLIGHT.sh` is the host-side first-pass readiness check. It requires a dedicated non-root account, user namespaces and subordinate UID/GID ranges, cgroup v2 CPU/memory/pids controllers, rootless BuildKit binaries, no Docker socket, no TCP BuildKit endpoint and no `--oci-worker-no-process-sandbox` shortcut. Its output is necessary but not sufficient: it does not prove daemon isolation, network egress policy, filesystem containment or sandbox-escape resistance.\n\nRequired checks before activation:

- verify rootless user and user-namespace behavior inside the actual container;
- verify the selected snapshotter works on the target kernel and storage driver;
- explicitly review seccomp/AppArmor/system-path exceptions required by rootless BuildKit; document each exception and test that it does not grant host-root access;
- do not enable `--oci-worker-no-process-sandbox` as a shortcut;
- do not mount host root, host home, Docker/containerd sockets or broad host paths;
- keep the daemon socket on a private, permission-restricted volume shared only with the broker;
- enforce cgroup limits and per-build quotas at the executor boundary;
- ensure cancellation terminates the build process tree and removes the workspace;
- verify daemon restart does not expose stale workspaces or reuse an expired authorization.

A rootless image label alone is not proof of isolation. Kernel, user namespace, storage driver, daemon flags and mount configuration must all be tested together.

## 7. Artifact handoff to Builder Alpha

The handoff is a one-way, immutable contract:

1. Build broker receives a completed build and its evidence.
2. Artifact publisher stores the OCI artifact by digest in private storage.
3. Publisher returns a signed result envelope containing request ID, project ID, source commit SHA, manifest digest, OCI digest, SBOM reference, provenance reference, build profile and completion status.
4. Builder Alpha independently verifies envelope signature, artifact digest, source/manifest binding and policy evidence.
5. Builder Alpha imports the artifact into its existing validation flow, runs its own tests and health checks, and records a new acceptance decision.
6. Promotion/deployment remains a separate owner-authorized action.

A worker-reported `succeeded` status is not acceptance evidence. An artifact with missing or mismatched digest/provenance is rejected.

## 8. Required automated test matrix

| Test | Expected result |
|---|---|
| Executor container identity | Non-root UID; no host-root execution |
| Runtime mounts | No Docker socket, host root or undeclared host path |
| Container privileges | Not privileged; no host namespaces |
| Control socket | Not published; inaccessible from unrelated services |
| Job schema | Reject command, shell, arbitrary mount and arbitrary URL fields |
| Source binding | Reject mutable branch/tag and mismatched commit SHA |
| Authorization | Reject expired, replayed, wrong-project and wrong-profile tokens |
| Network | Deny by default; allow only explicitly approved proxy destinations |
| Resource limits | CPU, memory, disk, process and timeout limits enforced |
| Cancellation | Process tree stopped; workspace and temporary credentials removed |
| Secret isolation | Sentinel secrets unavailable inside build steps |
| Artifact integrity | Digest recomputed and matches signed result envelope |
| Provenance | Source commit and manifest digest cryptographically bound to output |
| SBOM | Generated and retained for every accepted build |
| Failure recovery | Daemon restart does not duplicate accepted artifacts or lose audit trail |
| Builder Alpha handoff | Alpha independently verifies and rejects tampered artifacts |

## 9. B0 audit — existing Builder Alpha (source inspection)

The existing `.github/workflows/izakhono-build-to-alpha.yml` is the authoritative current Alpha build-and-health workflow. Source inspection confirms:

- It validates a version-3 `.izakhono.json` manifest, confines manifest/build-context/Dockerfile paths to the repository, checks required metadata and infrastructure evidence labels, and validates the declared container port and health path.
- Its central preflight checks the build context for selected obvious credential patterns and rejects remote-URL `ADD` instructions in the Dockerfile.
- The `container-gate` currently invokes `docker build` on the GitHub Actions runner, tags the image with the application slug and a 12-character commit prefix, and applies product/commit/channel labels.
- The health gate invokes `docker run` on that runner, binds the test port to loopback, polls the declared health route, and removes the temporary container on exit.
- Optional database/application rehearsal and Windows packaging are separate jobs. A final result job blocks a passing Alpha result unless required gates pass.

**Integration implications:**

1. Preserve this manifest validation, preflight, rehearsal, packaging and health-gate behavior. Do not create a second Alpha pipeline.
2. The current workflow uses the runner's Docker CLI/daemon path; it does not yet call HOST's compute manager or a rootless BuildKit broker.
3. The current workflow does not publish a digest-addressed OCI artifact with a signed provenance/SBOM envelope for an external executor handoff. The build image is local to the ephemeral Actions runner.
4. Therefore the first integration must be an opt-in, non-production executor adapter that returns an immutable artifact and evidence to the existing Alpha gate. The Alpha gate must independently verify and load that artifact before running its existing health test.
5. Do not remove or bypass the current Docker-based path until the rootless path has passed equivalent tests and the owner approves a controlled migration.

This audit is source-level evidence only. It does not prove that a current workflow run succeeded or that the workflow has been changed to use HOST.

## 10. Rollout sequence

- **B0 — Existing pipeline audit:** identify Builder Alpha's current manifest validation, image build, runtime test and artifact interfaces. Preserve its existing acceptance logic; do not create a parallel Builder product.
- **B1 — Contract and policy:** define typed request/result schemas, authorization, idempotency, quotas and audit events.
- **B2 — Broker and evidence foundation:** complete the scoped authorization service, durable replay/audit store, signed-result verification and artifact/SBOM/provenance verifier. Code is implemented; latest CI is still pending and the service is not deployed.
- **B3 — Rootless executor prototype:** deploy only in a private test environment with pinned image digest, ephemeral workspaces and no public socket; verify the target host's user namespaces, snapshotter and cgroup controls.
- **B4 — Adversarial validation and Alpha handoff:** run the complete test matrix, including escape attempts, resource exhaustion, egress denial and cancellation; then integrate immutable OCI output and evidence into the existing Builder Alpha test path with no deployment authority.
- **B5 — Owner acceptance:** demonstrate reproducible builds, verified artifacts, cleanup, recovery and cost ceilings before enabling real project builds.

## 10.1 Implementation status

| Gate | Status | Evidence / remaining work |
|---|---|---|
| B0 — Alpha source audit | Complete | Existing workflow inspected; current Docker build/run and health gate documented |
| B1 — Typed contract and policy | Implemented | Closed JSON Schemas, runtime validation, administrator-only manager authorization API, idempotency and audit tests |
| B2 — Broker and evidence | Implemented in code; CI pending on latest changes | Ed25519 capability broker, loopback HTTP service, PostgreSQL atomic replay/redemption/audit store, OCI/SBOM/provenance verification |
| B3 — Rootless executor | Not started | Requires pinned BuildKit image, owner-controlled Linux host and kernel/snapshotter validation |
| B4 — Adversarial tests and Alpha handoff | Not started | Requires sandbox escape/resource/egress/cancellation tests and immutable artifact import into existing Alpha gate |
| B5 — Owner acceptance | Not started | Requires reproducibility, recovery, measured resource/cost ceilings and explicit owner approval |

## 11. Current status and explicit exclusions

This document defines the required boundary. It does **not** claim that BuildKit is deployed, that a sandbox has passed escape testing, that artifacts are being handed to Builder Alpha, or that customer code can currently be built by HOST.

No build executor, privileged runtime, public endpoint, paid infrastructure or deployment permission is activated by this change. The next implementation change must begin with an audit of the actual Builder Alpha source and a testable typed contract, followed by the isolated executor. Do not connect the executor to production projects until B3 passes.

## 12. Definition of done

The build boundary is accepted only when all B0–B5 gates have machine-readable evidence, the executor runs rootless under enforced resource limits, no host container socket is present, egress is controlled, cleanup is verified after success/failure/cancellation, artifacts are digest- and provenance-verified by Builder Alpha, and owner-approved cost ceilings are enforced.
