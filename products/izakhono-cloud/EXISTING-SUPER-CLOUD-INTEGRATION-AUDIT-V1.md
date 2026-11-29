# IZAKHONO CLOUD — Existing SUPER CLOUD Integration Audit V1

**Review basis:** repository source on `main` at the time of review, compared with the new `products/izakhono-cloud` contract foundation.

## Executive decision

Do not build a second independent cloud control plane. The repository already contains `products/izakhono-super-cloud`, with a control-plane API, PostgreSQL-oriented schema, engine fabric, workload/deployment concepts and a stated owned-first strategy.

Treat **IZAKHONO CLOUD** as the customer-facing product/platform name and **IZAKHONO SUPER CLOUD** as the existing internal platform/engine architecture, subject to an explicit naming decision. The new `products/izakhono-cloud` code should become a shared contract/security package consumed by the existing SUPER CLOUD implementation, rather than a competing runtime or duplicate database.

This audit is read-only. No production state, database, infrastructure, secrets or deployments were changed.

## Existing assets found

- `products/izakhono-super-cloud/README.md`: owned-first architecture, control/compute/network/data/developer/AI/media/mail/security/observability planes, rollout phases and production evidence gates.
- `products/izakhono-super-cloud/CONTROL-PLANE-API.md`: tenant, project, environment, domain, workload, deployment, region, capacity and event API outline.
- `products/izakhono-super-cloud/control-plane/server.mjs`: runnable Node HTTP control-plane prototype.
- `products/izakhono-super-cloud/control-plane/schema.sql`: PostgreSQL schema for tenants, projects, environments, regions, workloads, deployments, domains and events.
- `products/izakhono-super-cloud/engine-bus` and `engines/`: command/state contract, dispatcher, scheduler, node agent, deployment, domain and policy engine foundations.
- `products/fortress-identity`: an existing D1-backed identity service with principal/session tables, signed access JWTs, refresh sessions, token introspection endpoint and security audit records.
- `products/izakhono-host`: a separate D1-backed hosting customer/domain/site/jobs/audit model. This is a hosting product and should not become the general cloud tenant database by accident.

## Material gaps in the existing SUPER CLOUD control-plane prototype

The current `control-plane/server.mjs` is a prototype, not a production tenant control plane:

1. **Persistence:** state is written as one JSON file under `DATA_DIR`. There is no transactional database boundary, concurrency control, migration lifecycle or demonstrated backup/restore.
2. **Authorization:** a single `SUPER_CLOUD_ADMIN_TOKEN` gates all protected routes. Requests do not authenticate a principal with tenant/project membership or enforce resource ownership at each read/write.
3. **Audit:** events are stored in the mutable JSON state file. The prototype has no immutable audit store, actor identity, policy decision evidence or durable correlation/idempotency model.
4. **Promotion evidence:** the promote handler directly sets deployment status to healthy and writes `health_checks: true` and `rollback_recorded: true`. Those are fabricated flags, not evidence from real health and rollback checks. This must be removed before production use.
5. **Workload provisioning:** workload creation records desired state but does not prove provider-side provisioning, quota reservation, price approval, placement or observed-state reconciliation.
6. **Input and lifecycle controls:** request body size/schema validation, strict workload-kind validation, idempotency, bounded job execution, and concurrency-safe state transitions are not demonstrated in this server.
7. **Health boundary:** `/health` is public and reports service health only; it must never be interpreted as evidence of customer workload or infrastructure readiness.

## Existing FORTRESS identity integration boundary

FORTRESS Identity already has an introspection route at `GET /api/fortress/session`, and its access-token design includes issuer, audience, subject, tenant, role, expiry and token identifier claims.

CLOUD should integrate through a dedicated server-to-server verifier/client contract that:
- verifies the signed token (or calls the trusted introspection endpoint over an authenticated channel);
- checks exact issuer and audience, expiry, not-before where present, active principal and token revocation/session state;
- maps the verified subject and tenant into CLOUD membership records;
- resolves project membership and role from CLOUD's own authorization store;
- fails closed on missing verifier configuration, network errors, malformed claims or stale identity;
- never trusts tenant, role, project or actor fields supplied in an untrusted request body.

The new `authorization.ts` currently accepts a typed `VerifiedCloudIdentity`; it does **not** verify JWT signatures, introspect FORTRESS or prove that `verifiedAt` is fresh. Do not connect it directly to public HTTP routes until that trust boundary is implemented and tested.

## Recommended target boundaries

- **IZAKHONO CLOUD:** customer-facing cloud product, APIs, portal, tenant/project resource model, service catalogue and commercial experience.
- **IZAKHONO SUPER CLOUD:** internal control-plane runtime, scheduler, node agents, provider adapters and infrastructure engines.
- **FORTRESS Identity/Security:** authentication, trusted identity, privileged access, secrets, policy and security audit integration.
- **IZAKHONO HOST:** managed website hosting product, consuming CLOUD capacity through an explicit service API; it retains its own hosting customer and billing domain where appropriate.

Use one authoritative cloud tenant/project model and one agreed persistence strategy. Do not duplicate tenant databases across CLOUD and SUPER CLOUD. Evaluate the existing PostgreSQL schema against the new TypeScript contracts and introduce explicit schema versioning before any migration.

## Safe implementation sequence

1. Preserve the current passing, read-only contract tests.
2. Add integration tests that document the unsafe prototype behaviours as failing security requirements (no cross-tenant access, no fabricated promotion evidence, no unverified identity).
3. Design a PostgreSQL persistence adapter around the existing SUPER CLOUD schema, after checking the repository's actual deployment/runtime conventions.
4. Implement a FORTRESS verifier adapter and tests using signed test tokens/introspection fixtures; no live secrets in tests.
5. Replace global-token route authorization with tenant/project-scoped authorization at every route and resource lookup.
6. Add durable idempotent jobs, append-only audit evidence, quota/cost/approval gates and provider operation approvals.
7. Add provider adapters in read-only mode first; only later add mutation behind explicit approvals and verified infrastructure.
8. Require real deployment health, TLS, backup/restore and rollback evidence before any LIVE status.

## Explicit non-actions

This review did not edit or deploy `products/izakhono-super-cloud`, connect FORTRESS, create databases, run migrations, provision servers, access credentials or make provider calls. The new branch remains a draft proposal pending review.

### FORTRESS audience compatibility finding

A closer read of the current FORTRESS Identity issuer and introspection implementation confirms an additional integration blocker:

- Access tokens are issued with one configured audience, defaulting to `izakhono-creator`.
- The introspection endpoint validates that exact configured audience; it does not accept a caller-selected audience or return a multi-audience client grant.
- Simply changing the shared audience to `izakhono-cloud-api` would invalidate existing Creator tokens and break the current Creator service-binding integration.

Therefore, do not point CLOUD at the current introspection endpoint or change the shared audience as a shortcut. Before integration, implement and test a deliberate multi-client identity model—preferably registered client audiences with per-client token issuance or a narrowly scoped token-exchange flow. The verifier must authenticate the CLOUD service as a registered client, validate the exact CLOUD audience, and continue to fail closed if FORTRESS is unavailable. Project roles and membership must still come from the CLOUD/SUPER CLOUD authorization database, not from the coarse FORTRESS identity role.
