# IZAKHONO FILES — Platform v1

**Status:** Initial service implementation committed to the feature branch. Not deployed or production-ready.  
**Owner:** IZAKHONO HOST  
**Metadata and policy:** HOST PostgreSQL  
**Private object storage:** Existing HOST MinIO  
**Public HTTP edge:** Existing HOST Caddy  
**Identity authority:** FORTRESS (integration remains a production gate)

## Implemented source

- Dedicated Node 22 service in runtime/files.
- PostgreSQL migration 0004 for file metadata, one-time link metadata and audit events.
- Private MinIO bucket auto-creation using the service credentials.
- Operator-authorized upload initiation and short-lived single-use upload capability.
- Server-proxied binary upload with size verification and server-computed SHA-256.
- Private object streaming through /d/:token with expiry, atomic maximum-download accounting and revocation.
- Tenant/customer metadata listing and audit records.
- Dedicated Compose service on the existing private HOST network.
- Caddy routes for /api/files and /d/* to the file service.

## Security boundaries and limitations

The current admin bearer token is a bootstrap operator credential, not the final FORTRESS identity integration. It must remain server-side and must not be embedded in a public browser application. Upload tokens and download tokens are random capabilities; only hashes are persisted. Upload authorization expires after 15 minutes. Default download policy is 24 hours and one redemption; configured maximum lifetime is 168 hours and maximum download count is 100.

V1 does not yet implement customer self-service authentication, quota enforcement, malware scanning/quarantine, file deletion lifecycle, customer billing, retention automation, customer-facing UI, backup/restore automation or production-grade per-tenant operator RBAC. The customer ID supplied to operator endpoints is validated against HOST but operator authorization remains broad. Do not expose the administrative API directly to customers.

## Staging sequence (not executed)

1. Inspect and approve the actual Linux execution host; no host has been enrolled/verified for this task.
2. Review .env.example; generate unique secrets outside source control.
3. Start PostgreSQL and MinIO first. Run migrations/apply-postgres.sh from the approved HOST directory. This applies the HOST base schema, Customer #001 bootstrap, DNS schema and FILES schema in order. The PostgreSQL migrations use ON CONFLICT DO NOTHING for repeatable seed inserts.
4. Build and start only after explicit staging approval. The Compose service is private on the existing izakhono network; no host port is published.
5. Configure a dedicated files hostname and TLS only after domain ownership, DNS and edge routing are approved. FILES_PUBLIC_BASE_URL must match that hostname.
6. Test upload, checksum, link expiry, one-time redemption, concurrent redemption, revocation, tenant separation, audit and recovery.
7. Do not enable customer traffic until FORTRESS authorization, quota enforcement, backups, abuse controls and incident procedures are complete.

No infrastructure, DNS, secrets, data migration or paid resources were changed by this source-only implementation.
