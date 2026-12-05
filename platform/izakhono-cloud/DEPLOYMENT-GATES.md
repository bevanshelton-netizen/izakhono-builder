# IZAKHONO CLOUD — Deployment and activation gates

## Runtime ownership decision

- Canonical target: native IZAKHONO HOST runtime with PostgreSQL using `migrations/postgres/0001_control_plane.sql`.
- The D1 schema and Cloudflare Worker are a compatibility prototype for test/integration only. They are not a mandatory provider dependency and must not become the source of truth for IZAKHONO customer data.
- Do not activate Cloudflare Worker/D1 as production infrastructure merely because the template exists. Prefer the verified IZAKHONO-owned runtime first.

## Current delivery state

- Product architecture and OpenAPI contract: committed in the feature branch.
- TypeScript control-plane engine and deterministic mock adapter: committed.
- Native Node.js HOST HTTP API adapter, one-time owner bootstrap, scoped routes and API security tests: committed; not wired to a live process.
- D1 persistence schema and Worker API implementation: committed.
- Dedicated CI workflow: committed; run status must be observed before claiming tests pass.
- Native Node.js HOST API and PostgreSQL repository entrypoint: implemented as a private-loopback-first source scaffold; dependencies and runtime configuration are not installed on a verified production host.
- Durable PostgreSQL queue, lease/retry worker and queued deletion workflow: implemented and under CI validation; no live worker is running.
- Production PostgreSQL database, API secrets, custom domains, compute adapter, public DNS and runtime: not configured or verified.

## Safe activation sequence

1. Review and merge the feature branch only after the repository checks and code review are satisfactory.
2. Prepare the native IZAKHONO HOST runtime and PostgreSQL database on a verified IZAKHONO-controlled execution host; apply `migrations/postgres/0001_control_plane.sql` and `0002_operation_leases.sql` in order after backup and schema review.
3. Wire `createCloudHostApi()` into the native HOST process, inject a verified PostgreSQL pool, and test the repository against a disposable PostgreSQL database before moving any customer or production data.
4. Store bootstrap and API secrets in the approved IZAKHONO secrets vault. Do not place them in source control or chat.
5. Deploy the owner API privately on the approved IZAKHONO runtime only after TLS termination, ingress rate limiting, origin policy, service supervision and health checks are configured. Do not connect a public customer hostname yet.
6. Issue the initial owner token once through the secured bootstrap process and store it in the owner secret vault; it must be shown once only.
7. Restrict owner and project tokens by least privilege before any tenant onboarding.
8. Keep real compute provisioning disabled. The durable queue may persist requests, but do not start a worker with a real executor until the host, adapter, isolation, backups, capacity and explicit cost approval are verified. The mock adapter is test-only and must never create external resources.
9. Test health, token authentication, project creation, tenant isolation, idempotency, quota enforcement and audit persistence.
10. Add and test an owned execution-host adapter only after host ownership, hardware, network, storage, backup, monitoring and FORTRESS checks are evidenced.
11. Configure the public hostname and DNS only after domain control, TLS, rate limits, WAF, backup and rollback are verified.

Optional D1/Worker compatibility testing is separate and must not displace the owned PostgreSQL runtime.

## Critical security note

The bootstrap endpoint is intended for a single controlled activation. It refuses to issue another token once an organisation token exists and serializes bootstrap attempts on the organisation row. Token revocation and rotation must be performed through a separate secured operator workflow. The bootstrap secret must be at least 32 characters and held only in the approved secrets vault. Do not expose the bootstrap secret to browsers or public clients.

## Not yet a full cloud provider

This is the beginning of the IZAKHONO-owned control plane and API. It is not evidence of data-centre ownership, public IP allocations, carrier connectivity, redundant storage, high availability, or 24/7 operations. Do not sell compute capacity or publish service-level commitments until those physical and operational dependencies are real and independently tested.
