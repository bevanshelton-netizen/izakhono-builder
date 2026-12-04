# IZAKHONO CLOUD — Deployment and activation gates

## Current delivery state

- Product architecture and OpenAPI contract: committed in the feature branch.
- TypeScript control-plane engine and deterministic mock adapter: committed.
- D1 persistence schema and Worker API implementation: committed.
- Dedicated CI workflow: committed; run status must be observed before claiming tests pass.
- Production D1 database, API secrets, custom domains, compute adapter, public DNS and runtime: not configured or verified.

## Safe activation sequence

1. Review and merge the feature branch only after the repository checks and code review are satisfactory.
2. Create the IZAKHONO CLOUD D1 database in an approved IZAKHONO-owned account, apply `migrations/0001_control_plane.sql`, and record the database identifier in the deployment configuration.
3. Store `CLOUD_BOOTSTRAP_SECRET` as a deployment secret. Do not place it in source control or chat.
4. Deploy the Worker privately first. Do not connect a public customer hostname yet.
5. Call `/v1/admin/bootstrap` once using the bootstrap secret. Store the returned `izk_live_...` token in the owner secret vault immediately; it is shown once.
6. Restrict the initial owner token to the owner organisation. Create separate least-privilege project tokens through the operator workflow before any tenant onboarding.
7. Keep `CLOUD_COMPUTE_ADAPTER` unset. The API must refuse real provisioning until a reviewed adapter and budget policy are approved.
8. Test health, token authentication, project creation, tenant isolation, idempotency and audit persistence.
9. Enable the mock adapter only in an isolated test environment. It simulates lifecycle and creates no actual virtual machines.
10. Add and test an owned execution-host adapter only after host ownership, hardware, network, storage, backup, monitoring and FORTRESS checks are evidenced.
11. Configure the public hostname and DNS only after domain control, TLS, rate limits, WAF, backup and rollback are verified.

## Critical security note

The bootstrap endpoint is intended for a single controlled activation. It refuses to issue another token once an organisation token exists. Token revocation and rotation must be performed through a separate secured operator workflow. Do not expose the bootstrap secret to browsers or public clients.

## Not yet a full cloud provider

This is the beginning of the IZAKHONO-owned control plane and API. It is not evidence of data-centre ownership, public IP allocations, carrier connectivity, redundant storage, high availability, or 24/7 operations. Do not sell compute capacity or publish service-level commitments until those physical and operational dependencies are real and independently tested.
