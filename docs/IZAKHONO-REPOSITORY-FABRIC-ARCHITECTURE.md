# IZAKHONO Repository Fabric — Architecture & Build Contract

Status: implementation specification / not deployed
Logical software identity: NODE01 (software only)
Owner: IZAKHONO
Primary integration: IZAKHONO CODE + IZAKHONO BUILDER

## Objective

Build an IZAKHONO-owned source-control and repository service that can host private and public repositories, full Git history, large-file content, build artifacts, packages, and source archives. It must not depend on GitHub as the permanent source of truth.

"Unlimited capacity" means no hard platform-wide repository, project, file-count, or storage quota imposed by product design. Actual capacity is elastic and bounded by provisioned storage, bandwidth, compute, and operating budget. The service must report capacity pressure and scale or add storage rather than silently truncate history or data.

## Non-negotiable ownership rules

- Check IZAKHONO-controlled infrastructure and storage first.
- Keep the canonical repository data and metadata under IZAKHONO control.
- External providers may be reversible mirrors, temporary build workers, or optional storage adapters; they are not the canonical authority unless explicitly approved.
- NODE01 remains the logical software identity. Execution environments and storage locations are separate replaceable bindings.
- No live/deployed claim until installation, health checks, replication checks, and acceptance tests pass.
- Do not store credentials in source, repository objects, logs, or generated manifests.

## Service layout

```
IZAKHONO CODE / BUILDER / owner UI
             |
       Repository API
             |
  AuthN/AuthZ + policy + audit
             |
  Git protocol gateway (smart HTTP v1)
             |
  Repository metadata service ---- PostgreSQL (metadata, refs, permissions)
             |
  Git object service ------------ immutable content-addressed object store
             |                    owned storage first; S3-compatible adapter
             |
  Pack/GC workers --------------- compression, packfiles, reachability, GC
             |
  Index workers ----------------- symbol/search index, code intelligence
             |
  LFS + artifact/package service - large binary assets, build outputs
             |
  Replication / backup controller - verified copies, restore drills
```

## Storage model

1. **Metadata database**: tenants, users, groups, repository records, branch/tag refs, ACLs, audit events, object locations, quotas/policies, replication state, and idempotency records. Use transactional ref updates with compare-and-swap.
2. **Immutable Git objects**: blobs, trees, commits, tags addressed by Git object ID. Store loose objects during ingest and compact into packfiles asynchronously. Keep a verified object index mapping object IDs to pack/loose locations.
3. **Content-addressed binary store**: SHA-256-addressed chunks/objects for LFS, archives, build artifacts and packages. Deduplicate only within the security boundary; never reveal cross-tenant object existence.
4. **Repository namespace**: tenant/repo UUID is the stable identity; slug and display name are mutable aliases. Object keys must not depend on hostnames, IPs, or NODE01 execution-host identifiers.
5. **Capacity**: no fixed repository count or per-repository byte ceiling in the core model. Optional owner-set quotas/rate limits are policy controls, not product-imposed storage ceilings. Enforce per-object request bounds and abuse protections.

## Git compatibility

- Implement Git smart HTTP upload-pack (clone/fetch) and receive-pack (push) with protocol v2 where supported; preserve compatibility with normal Git clients.
- Validate pack streams, object types, object IDs, delta chains, ref names, and receive commands before accepting writes.
- Reject path traversal, malformed pack data, forbidden refs, oversized individual requests, and secret-bearing commits when configured by policy.
- Atomic ref update: objects become durable and verified before refs advance. Use compare-and-swap to prevent lost updates.
- SSH transport is a later adapter; it must reuse the same auth and policy core.
- Mirror import/export and GitHub migration are adapters, not source-of-truth dependencies.

## Large files, packages, and artifacts

- Git LFS-compatible pointer and transfer API, backed by the binary object store.
- OCI-compatible package/container artifact API as a later phase.
- Build artifacts have immutable digest, provenance, retention policy, and repository/build association.
- Do not put large binaries directly in metadata rows or giant JSON snapshots.

## Security and governance

- Private by default; explicit visibility change.
- Tenant isolation and repository-scoped access tokens; least-privilege scopes.
- WebAuthn/MFA-ready identity boundary; short-lived worker credentials.
- Encryption in transit and at rest; key management separated from object storage.
- Append-only audit events for repo creation, visibility, access policy, push, force-push, deletion, restore, and admin actions.
- Secret scanning and malware scanning hooks before promotion.
- Signed commit/tag and build provenance support.
- Soft-delete/recovery window, owner-controlled retention, legal hold support.
- Rate limits and per-request safety bounds must not become fixed storage quotas.

## Reliability and capacity growth

- Storage backends expose health, free capacity, write/read latency, durability state, and replication lag.
- Scale by adding storage pools and pack workers; distribute repository metadata by tenant/repository key when load requires it.
- Replicate immutable objects across independent failure domains; verify checksums on write, read, and repair.
- Maintain periodic metadata backups and object inventory manifests.
- Perform restore drills; a backup is not accepted until restore and object/ref consistency checks pass.
- Garbage collection is reachability-based, grace-period protected, and never deletes objects referenced by any live ref, retained tag, LFS pointer, artifact retention rule, or recovery snapshot.

## Phased build

### Phase 0 — repository model and storage contracts
- Stable repository IDs, object-store interfaces, metadata/ref interfaces, policy and capacity signals.
- Migrate existing D1 snapshot repositories into the new model; preserve historical snapshots as importable commits.

### Phase 1 — owned Git service MVP
- Private repo create/list/read.
- Git smart HTTP clone/fetch/push.
- Durable immutable objects, pack/unpack, transactional refs.
- Owner audit and repo access policy.
- Automated conformance tests using standard Git CLI.

### Phase 2 — scale and resilience
- LFS, chunked uploads, deduplication, object replication, pack compaction, GC, backup/restore.
- Repository search and CODE integration.
- Import/export and mirror management.

### Phase 3 — developer platform
- Web repository browser, pull/merge requests, code review, CI runners, issue/project boards, package registry, artifact registry.
- Claude Code and IZAKHONO CODE agents operate in isolated workspaces against the canonical IZAKHONO repositories.

## Acceptance gates

- Standard Git clients can clone, fetch, push, branch, tag, and resolve concurrent ref updates.
- Object checksum verification passes and corrupted data is detected.
- Ref updates never point to missing/unverified objects.
- Tenant isolation tests pass for metadata, objects, search, LFS, and artifacts.
- No fixed platform-wide repository/storage quota exists in configuration or schema.
- Capacity exhaustion returns explicit recoverable errors and does not lose accepted objects or corrupt refs.
- Backup restore reconstructs refs and all reachable objects.
- NODE01 software identity remains separate from all execution and storage resources.
- Deployment status is reported only from actual runtime health and acceptance evidence.

## Current implementation boundary

The Builder currently has a D1-backed internal snapshot repository. That stores canonical JSON snapshots and is not a Git server or elastic object store. This specification defines the replacement path; it does not claim that the new service is implemented, installed, or live.
