# IZAKHONO CLOUD — Deployment and activation gates

## Runtime ownership decision

- Canonical target: native IZAKHONO HOST runtime with PostgreSQL using `migrations/postgres/0001_control_plane.sql`.
- The D1 schema and Cloudflare Worker are a compatibility prototype for test/integration only. They are not a mandatory provider dependency and must not become the source of truth for IZAKHONO customer data.
- Do not activate Cloudflare Worker/D1 as production infrastructure merely because the template exists. Prefer the verified IZAKHONO-owned runtime first.

## Current delivery state

- Product architecture and OpenAPI contract: committed in the feature branch.
- TypeScript control-plane engine and deterministic mock adapter: committed.
- D1 persistence schema and Worker API implementation: committed.
- Dedicated CI workflow: committed; run status must be observed before claiming tests pass.
- Production D1 database, API secrets, custom domains, compute adapter, public DNS and runtime: not configured or verified.

## Safe activation sequence

1. Review and merge the feature branch only after the repository checks and code review are satisfactory.
2. Prepare the native IZAKHONO HOST runtime and PostgreSQL database on a verified IZAKHONO-controlled execution host; apply `migrations/postgres/0001_control_plane.sql` after backup and schema review.
3. Implement and test the PostgreSQL repository adapter against the existing HOST runtime before moving any customer or production data.
4. Store bootstrap and API secrets in the approved IZAKHONO secrets vault. Do not place them in source control or chat.
5. Deploy the owner API privately on the approved IZAKHONO runtime. Do not connect a public customer hostname yet.
6. Issue the initial owner token once through the secured bootstrap process and store it in the owner secret vault; it must be shown once only.
7. Restrict owner and project tokens by least privilege before any tenant onboarding.
8. Keep real compute provisioning disabled. The mock adapter is test-only and must never create external resources.
9. Test health, token authentication, project creation, tenant isolation, idempotency, quota enforcement and audit persistence.
10. Add and test an owned execution-host adapter only after host ownership, hardware, network, storage, backup, monitoring and FORTRESS checks are evidenced.
11. Configure the public hostname and DNS only after domain control, TLS, rate limits, WAF, backup and rollback are verified.

Optional D1/Worker compatibility testing is separate and must not displace the owned PostgreSQL runtime.

## Critical security note

The bootstrap endpoint is intended for a single controlled activation. It refuses to issue another token once an organisation token exists. Token revocation and rotation must be performed through a separate secured operator workflow. Do not expose the bootstrap secret to browsers or public clients.

## Not yet a full cloud provider

This is the beginning of the IZAKHONO-owned control plane and API. It is not evidence of data-centre ownership, public IP allocations, carrier connectivity, redundant storage, high availability, or 24/7 operations. Do not sell compute capacity or publish service-level commitments until those physical and operational dependencies are real and independently tested.
