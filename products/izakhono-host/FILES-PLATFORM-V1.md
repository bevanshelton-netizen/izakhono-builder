# IZAKHONO FILES — Platform v1

**Status:** Source-build specification only; no deployment or production activation is implied.  
**Owner:** IZAKHONO HOST  
**Metadata and policy:** HOST PostgreSQL  
**Private object storage:** Existing HOST MinIO  
**Public HTTP edge:** Existing HOST Caddy  
**Identity authority:** FORTRESS

## Purpose and boundaries

IZAKHONO FILES is the owned file-storage and controlled file-delivery service within IZAKHONO HOST. It replaces reliance on third-party temporary file-link services for IZAKHONO operational files and later customer file delivery.

Do not create a second database, public HTTP edge, identity authority, scheduler or object-storage engine. SentinelX remains an optional operations tool; file availability must not depend on SentinelX-generated links.

## V1 scope

- Private, tenant-scoped uploads and file metadata.
- Server-generated opaque object keys in a private MinIO bucket.
- Upload finalization only after object existence, size and SHA-256 verification.
- Tenant-scoped listing, metadata inspection and controlled deletion.
- Download links with expiry, maximum download count and immediate revocation.
- Audit events for upload, finalize, link creation, redemption, expiry, revocation and deletion.
- Quota and file-size checks before upload authorization.
- Safe health/readiness endpoints.

No anonymous uploads, public buckets, permanent public object URLs, customer billing, production deployment or customer data migration in v1.

## Link security

Generate high-entropy cryptographically random bearer tokens. Persist only SHA-256 token hashes; show the raw link once at creation. Bind each link to a file and tenant, expiry, maximum downloads, download count, creator and revocation state.

Redemption atomically reserves a download in PostgreSQL before streaming the private object through the file service. Concurrent requests must never exceed the configured count. Do not redirect to a long-lived object URL: streaming through HOST enables immediate revocation, one-time links and auditability.

Unknown, expired, revoked and exhausted links return the same generic unavailable response. Use private/no-store cache controls, safe Content-Disposition filenames and X-Content-Type-Options: nosniff. Never log raw tokens or credentials. Default policy: 24-hour expiry and one download, with server-enforced maximums.

## Data model

Migration: migrations/0004_files.sql.

- host_files: opaque ID, customer/tenant owner, random object key, display filename, content type, byte size, SHA-256, lifecycle status, creator and timestamps.
- host_file_links: file and tenant IDs, unique token hash, expiry, maximum/download count, revocation actor/time, creator and last-download time.
- host_file_audit_events: tenant, file, link, event type, actor, request ID, safe detail JSON and timestamp.

Use restrictive foreign keys and indexes for tenant/file lookup, token hash, expiry and audit chronology. Apply tenant predicates to every metadata query. Object keys are never authorization.

## Internal API contract

- POST /api/files/uploads — authorize upload after quota, size and media-type checks; return a short-lived private upload authorization.
- POST /api/files/:id/finalize — verify object existence, exact size and SHA-256 before activation.
- GET /api/files and GET /api/files/:id — tenant-scoped metadata only.
- POST /api/files/:id/links — create a bounded download capability and return the raw link once.
- GET /d/:token — atomically redeem and stream the private object.
- DELETE /api/files/links/:id — immediate revocation.
- DELETE /api/files/:id — controlled deletion lifecycle.
- GET /health and /ready — safe process and dependency status.

Administrative routes require authenticated service/operator identity and tenant authorization. Public download redemption is the only unauthenticated route and requires the capability token. Add request IDs, strict validation, bounded bodies, rate limits and generic invalid-link responses.

## Storage and recovery

Use the existing private MinIO service and a dedicated bucket such as izakhono-files. Credentials remain server-side and scoped to the bucket; never expose MinIO root credentials. Generate object keys server-side; browser filenames and MIME types are untrusted. No file is downloadable before finalization.

Include object data and metadata in coordinated encrypted backups. A restore is accepted only after metadata/object consistency checks and successful retrieval of a restored test file. Define retention, quotas, maximum upload size, maximum link lifetime and orphan cleanup before production. Keep MinIO console and administrative routes private.

## Required security tests

1. Tenant A cannot list, inspect, link, delete or download Tenant B files.
2. Unknown, expired, revoked and exhausted tokens have indistinguishable responses.
3. One-download links cannot be redeemed twice, including concurrent requests.
4. Expired/revoked links fail before object-store access.
5. Only token hashes are persisted.
6. Traversal, control-character and header-injection filenames are normalized safely.
7. Oversized, unsupported and checksum-mismatched uploads never become active.
8. Secrets and private object keys never appear in public responses or logs.
9. Deletion/retry remains consistent across restarts.
10. Backup/restore preserves objects and metadata without reviving expired/revoked links.

## Delivery gates

**Build:** implement migration, service, tests, container definition and HOST edge routing in a reviewed PR; CI must pass.

**Staging:** requires an identified and authorized Linux host, read-only capacity/security inspection, approved configuration and cost estimate. Use existing HOST PostgreSQL and MinIO. No paid infrastructure without explicit owner approval.

**Production:** requires FORTRESS authorization integration, tenant-isolation evidence, encryption and restore acceptance, external HTTPS/download tests, abuse controls, monitoring, incident/rollback runbook and explicit owner authorization. No DNS or customer cutover by default.

The HOST foundation identifies PostgreSQL and MinIO as canonical components, but the execution host is not yet verified/enrolled and production infrastructure remains unprovisioned. Continue source and CI work only; do not provision or incur cost.
