# IZAKHONO GitHub + Vercel Migration Readiness — 2026-12-02

## Inventory results
- GitHub repositories visible under `bevanshelton-netizen`: 8.
- Vercel project records paginated: 166; unique project IDs: 165.
- Vercel project team: `team_XSHdQaQxmXGD1HlK2E4nehif`.
- SentinelX connected execution hosts: 0.
- SentinelX offline enrolled hosts: 1 (LAPTOP-EM9PHP6R; not designated as NODE01).
- SentinelX saved provider integrations: 0.
- NODE01 remains the logical software runtime/control-plane identity, not a physical host.

## Verified project state samples
- `izakhono-one`: latest deployment READY (production target); SSO protection enabled for non-custom domains.
- `izakhono-command-center`: latest deployment READY (production target); SSO protection enabled for non-custom domains.
- `izakhono-creator-studio`: latest deployment READY (production target); SSO protection enabled for non-custom domains.
- `izakhono-growth-leads`: latest deployment READY (production target); SSO protection enabled for non-custom domains.
- `nextradefinx`: latest deployment ERROR; no production target indicated.
- `faisready-site`: latest deployment READY (production target).
- `izakhono-host`: latest deployment READY (production target), project marked live=false.
- `izakhono-builder-demo`: no latest deployment returned.

## Migration status
No production traffic was switched and no Vercel project or GitHub repository was deleted, paused, transferred, or altered. This is a readiness inventory only.

## Hard blockers before production cutover
1. Provision or connect an IZAKHONO-controlled execution host / storage target. Do not use the offline laptop by assumption.
2. Establish owned durable object storage and metadata database, with tested backup and restore.
3. Build and test Git smart HTTP clone/fetch/push, object ingest, pack storage, ref updates, LFS/artifact storage, authentication and audit.
4. Build an owned deployment runtime/build system with health checks, logs, secrets injection, rollback and domain/TLS routing.
5. Map each Vercel project to its source repository or source archive, build settings, runtime, domains, environment variable names, integrations, storage/data dependencies and production traffic.
6. Transfer secrets through a secure secret-injection flow; never copy decrypted values into inventory or chat.
7. Migrate in cohorts: non-production/probes first, then one low-risk site, then business-critical apps after acceptance tests.
8. Keep GitHub/Vercel active as rollback sources until each destination is verified and a controlled cutover is approved.

## Acceptance gates per project
- Source checksum and commit/branch preserved.
- Dependencies install reproducibly; build passes.
- Environment schema mapped; secret values provisioned securely.
- Data/storage migrations and backup/restore verified.
- Routes, custom domains, TLS, auth/SSO, callbacks and payment webhooks tested.
- Smoke tests, health checks, logs and rollback tested.
- Destination deployment confirmed; no claims of live status before verification.

## Capacity statement
Repository/storage design must be elastic and avoid a fixed platform-wide repository quota. Actual capacity remains bounded by provisioned compute, storage, bandwidth, redundancy and budget; literal infinite capacity is not possible.
