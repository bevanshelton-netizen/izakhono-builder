# IZAKHONO Containers

IZAKHONO Containers is the sovereign container platform for the IZAKHONO developer ecosystem: registry, automated builds, image security, deployments and IZAKHONO Node management in one control plane.

## What this first slice proves

- A real web command centre, not a static design file.
- Runnable Node.js control service with health/dashboard/build/deployment APIs.
- Dockerfile + OCI compatibility.
- Self-hosted Docker Distribution registry for the first private registry node.
- A clean hand-off point for IZAKHONO CODE and the IZAKHONO Node fabric.
- No application framework dependency is required for the control-plane prototype.

## Secure first-run setup

For an owned Docker host, install Docker Engine with Compose v2, OpenSSL and Apache `htpasswd` tools. Then run:

```bash
cd izakhono-containers
chmod +x bootstrap.sh
./bootstrap.sh
```

The bootstrap creates unique 256-bit operator and node-enrollment secrets in a local `.env` file (mode 600), then interactively provisions bcrypt registry credentials in `registry/auth/htpasswd` (mode 600). Existing secret files are preserved. It validates Compose configuration but does not start containers or expose services. Never commit `.env` or `registry/auth/htpasswd`.

The health endpoint is public and reports service readiness only. Dashboard, image, build, node and deployment inventory endpoints require the `x-iz-admin-token` header. The browser command centre prompts for the operator token and keeps it in page memory only; it is not written to local storage. Operator mutation endpoints use the same token. Node enrollment uses the `IZ_NODE_ENROLL_TOKEN` secret (minimum 32 characters). Each successful enrollment issues a unique 256-bit node credential once; the node must store it securely and send it as `x-iz-node-token` for heartbeats and workload operations. Only a SHA-256 digest is stored by the control plane. The enrollment token cannot take over an already-enrolled node. An authenticated operator must rotate a node credential through `POST /api/nodes/:name/rotate-credential`; this revokes the old credential and returns the replacement once. Node identity is derived from the credential, not a request-body name or query parameter, and a node can only claim or update workloads assigned to itself. Credential digests are excluded from operator inventory responses. Treat the one-time enrollment response as secret material; use TLS before sending credentials over any network. The node agent stores its individual credential at `~/.config/izakhono-engine/node-credential` with owner-only file and directory permissions; set `IZ_NODE_CREDENTIAL_FILE` to override the path. The enrollment token is used only for first enrollment. Remote control-plane connections require HTTPS; plain HTTP is accepted only for loopback development. The node agent also fails closed on workload image selection: configure `IZ_ALLOWED_IMAGE_REGISTRIES` in the agent's environment as a comma-separated list of exact registry hosts (including ports where used). Workload images must use a fully qualified registry/repository reference pinned to `@sha256:` plus a 64-character digest; tags and registries not on the allow-list are rejected before Docker is invoked. An empty allow-list permits no workload images. Pinning fixes the requested content identity but does not itself establish that an image is safe; verify provenance, signatures and vulnerability results before approving a digest.

Start the stack only after reviewing firewall rules and confirming the host is trusted:

```bash
docker compose up -d --build
```

For control-plane development without Docker, install Node.js 20+ and run `node server.js`; operator actions remain disabled until a strong `IZ_ADMIN_TOKEN` is configured. This development mode does not provide the OCI registry.

Control panel: http://localhost:8080  
Registry endpoint: localhost:5000

## Audit trail

Control-plane security events (node credential enrollment/rotation, workload claims and status changes, build queueing and deployment queueing) are appended to `audit.jsonl` under the configured data directory. Entries are SHA-256 hash-chained, flushed to disk, and written with owner-only file permissions. The authenticated `GET /api/audit/status` endpoint reports chain integrity and entry count; it does not expose the raw audit log. This local append-only file is tamper-evident, not immutable against a host administrator. Export and independently retain audit records before relying on them for compliance.


Audit appends are serialised with an exclusive sibling lock directory (`audit.jsonl.lock`) and the hash chain is verified through the same open file descriptor used for the append. If another writer holds the lock, the operation fails closed with `audit_write_locked`; callers must retry rather than bypassing the lock. A process crash can leave a stale lock directory. Recovery is deliberately manual: first stop the control-plane process and confirm no writer remains, inspect the audit file and its chain, then remove only the exact stale `audit.jsonl.lock` directory before restarting. Never remove a lock while a writer may still be active. Verification rejects malformed, blank and unterminated final records; it never silently skips or truncates a damaged tail. Treat an incomplete record as an audit-integrity incident and preserve a copy for operator review before any repair.

The current metadata store remains an atomic JSON-file prototype. A first PostgreSQL schema is prepared in `migrations/001_initial_control_plane.sql`, covering nodes, images, builds, deployments, workloads and hash-chained audit events. It is a migration foundation only: the live server still uses the JSON-file store until a tested PostgreSQL adapter, migration runner, backup/restore procedure and controlled cutover are completed. The audit trail does not replace independent log retention.

## Product direction

The product is deliberately broader than Docker Hub:

1. **Registry** — private/public OCI repositories, immutable tags, replication and retention.
2. **Build Cloud** — Dockerfile/BuildKit-compatible remote builds with cache.
3. **Supply-chain security** — SBOM, signing, provenance and vulnerability gates before push/deploy.
4. **Node Fabric** — deploy directly to IZAKHONO-owned Linux nodes; no separate host required.
5. **Unified secrets** — scoped secrets for builds, deploys and services.
6. **Team & tenant controls** — organisations, projects, RBAC, audit logs and quotas.
7. **Africa edge** — registry mirrors/caches on regional IZAKHONO Nodes.
8. **Cost control** — local bandwidth/cache awareness and owner-defined quotas.
9. **Migration mode** — import images from Docker Hub/GHCR and continue using normal Docker/OCI clients.
10. **IZ CLI** — one command surface for login, build, push, scan, deploy, logs and rollback.

## Architecture target

```text
Developer / IZAKHONO CODE
          |
          v
 IZAKHONO Control API
   |       |       |
 Build   Registry  Security
   |       |       |
   +-------+-------+
           |
      Node Scheduler
           |
  +--------+--------+
 ISN-01  Edge Nodes  Future DC
```

## Required production hardening

The current API state is intentionally in-memory. Before public launch, replace it with durable PostgreSQL metadata, object storage/S3-compatible blobs, an authenticated OCI registry, signed workload identity, encrypted secret storage, audit logs, TLS termination, backups and multi-node scheduling.

Recommended standards: OCI Distribution Spec, OCI Image Spec, Sigstore/Cosign-compatible signing, SPDX/CycloneDX SBOMs and BuildKit-compatible builds.
