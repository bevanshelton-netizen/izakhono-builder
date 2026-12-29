# IZAKHONO Sovereign Platform Stack

## Product principle
**The customer builds the application. IZAKHONO provides the governed platform underneath it.**

This adopts the useful simplicity of Hercules while extending it into a complete, tenant-aware software platform. Customers describe a business outcome; IZAKHONO plans the application and services it requires. Customers should not assemble hosting, databases, identity, file storage, payments, AI and operations from unrelated vendors.

## Stack
1. **Application experience** — generated web/mobile interfaces, business rules, APIs and workflows.
2. **Application runtime** — isolated execution, environment configuration, release and rollback.
3. **Edge and delivery** — domain lifecycle, routing, TLS, caching and traffic policy.
4. **Data platform** — PostgreSQL, migrations, tenant-scoped access, search and data export.
5. **Identity** — registration, login, MFA-ready sessions, roles, service identities and tenant membership.
6. **Files and media** — private object storage, upload policy, signed access, lifecycle and quotas.
7. **Payments and commerce** — reuse the existing IZAKHONO Pay / iKhokha provider, verified webhook guard, payment ledger, refunds and reconciliation foundations. A tenant's gateway is enabled only when a trusted server-side capability resolver confirms its configuration.
8. **FORTRESS security** — default-deny policy, least privilege, tenant isolation, audit evidence, secrets management and release gates.
9. **AI and automation** — provider-neutral routing, agents, workflow automation, human approval and usage controls without artificial per-prompt credits.
10. **Notifications and integrations** — transactional email/SMS and external business integrations through replaceable adapters.
11. **Operations** — monitoring, diagnostics, backup, restore drills, disaster recovery and support tooling.

## Improvements beyond the reference
- One coherent platform contract and deterministic dependency plan for every generated app.
- Tenant isolation from day one, not an optional add-on.
- Security before commerce; identity and FORTRESS controls precede payment enablement.
- No fake payment readiness: the existing IZAKHONO payment engine is reused, but payments stay disabled for a tenant until trusted server-side configuration confirms an approved gateway. Customer-supplied request data cannot switch payments on.
- Private by default: files are private, secrets stay server-side and public release is never the default.
- Replaceable service adapters without rewriting generated applications.
- Evidence-gated releases: build, security, backup/restore and end-to-end acceptance evidence before production.
- Accessible natural-language creation and visual editing without requiring customers to learn DevOps.
- Owned-first operations; external providers are optional adapters, not permanent dependencies.

## Delivery and readiness truth
The repository contains foundations for application runtime, database, object storage, edge, AI runtime, FORTRESS security and the IZAKHONO payment engine (including iKhokha). Identity and notifications still require production-grade adapters; monitoring and tested backup/restore remain work items. Payment credentials and tenant gateway activation are not assumed configured. A catalog entry or generated plan is not proof that a service is deployed or operational.

The native stack planner is an executable dependency/readiness contract. It reports adapter work and blocks payment activation when no approved gateway is configured. It does not provision infrastructure or claim production deployment.

## Application factory

The native application factory turns a scoped natural-language brief into a structured, reviewable `izakhono.application-blueprint/v1` artifact before provisioning. It currently defines starting blueprints for websites, mobile apps, business systems, marketplaces, education systems, commerce and enterprise applications.

Each blueprint contains:
- Explicit routes and access classification (public or authenticated).
- Tenant-scoped data entities and typed fields.
- Standard owner, administrator, member and viewer roles.
- Business workflows with triggers, ordered steps and approval requirements.
- Platform service requirements inferred from application type and stated intent.
- Security defaults and acceptance criteria, including server-verified payment confirmation.

The blueprint is attached to the native build job and carried through the queue worker. A second deterministic compiler produces portable JSON manifests for application identity, routes, data models, access control, workflows, platform requirements and acceptance criteria, plus escaped static HTML preview scaffolds for every page and a self-contained multi-page preview document with in-page navigation. The compiler also emits a tenant-scoped SQLite/D1 schema manifest and an unapplied initial SQL migration with mandatory `tenant_id` columns and indexes; unsafe entity/field identifiers are rejected before SQL generation. The preview explicitly states that data operations, authentication and integrations are inactive. This is a reviewable scaffold, not a claim that production screens, schemas or services have already been provisioned. Provisioning adapters must consume the validated blueprint in a later stage. Customer brief text is treated as data; the factory does not execute it as code.

Run `npm run native-builder:test` to test the application factory, artifact compiler, planner, job lifecycle and queue gate. Run `npm run native-builder:typecheck` for the production modules.


## Build Anything integration

The owner-authorized `POST /api/build-anything` flow now invokes the native application factory after the existing controlled Builder autopilot has produced its release candidate. It deterministically maps the brief to a supported application kind, creates a tenant-scoped blueprint, compiles static preview artifacts, and persists both into the project's existing `build_recipe_json` without replacing the autopilot-generated release evidence. A compact `application.blueprint.generated` event records the schema, kind and artifact counts.

Owners can retrieve the structured blueprint and preview files through `GET /api/projects/:id/application-artifacts`; the owner workspace adds a Preview generated app action that opens the self-contained preview in a separate tab and a Download schema draft action for the unapplied tenant-scoped SQL migration. The route checks owner authorization, returns no-store JSON and explicitly marks the package as `static-preview-scaffold` with `production_ready: false`. It does not expose a public endpoint or claim that generated forms, database operations, authentication or integrations are active. The SQL migration is a reviewable draft and is not applied by Build Anything.

## NODE identity
**NODE01 IS SOFTWARE.** It is the stable logical IZAKHONO software identity. Execution environments are separate, replaceable substrates. This platform stack must never redefine NODE01 as a server, machine, host or hardware resource.


## Tenant-scoped durable Builder storage

The native Builder persistence adapter now binds each instance to one trusted tenant scope supplied by the authenticated server runtime. Project and job records are stored under deterministic, URL-encoded tenant namespace keys, so identical logical project/job IDs in different tenants occupy different durable records. Payloads carry the tenant identifier; writes that attempt to cross the adapter's tenant boundary are rejected. The owner scope is explicit as `izakhono-owner`; legacy unscoped records are readable only through that owner scope, never through a customer tenant adapter.

The application core copies the trusted store scope onto newly registered projects, verifies that every build request matches both the owning project's tenant and the adapter scope, and copies that tenant boundary onto the resulting build job. Tenant scope is not accepted as authority from a browser field. Runtime integration must construct the store only after authenticating the caller and resolving membership on the server.

Queue workers are also tenant-bound. A worker claims only jobs whose persisted tenant scope matches its configured scope, including a compatibility fallback for older jobs whose tenant is embedded in the platform plan. Queue updates and execution evidence use the durable storage key, not the public logical job ID. This is an application-level isolation control; production rollout still requires the surrounding authentication/membership layer, database access policy, and FORTRESS tests to be independently verified.


## Authenticated tenant runtime binding

The Builder customer identity layer now has an explicit organization-tenant membership contract. Migration `0033_builder_tenant_memberships.sql` creates tenant and membership records with owner/admin/member/viewer roles and active/suspended/revoked states. A verified active customer with an active IZAKHONO Builder subscription can create a tenant and receives its initial owner membership. A customer may belong to multiple tenants; the requested tenant ID is only a selector and is never treated as proof of access.

`resolveCustomerTenantScope` checks the verified customer identity against an active membership, active tenant and the tenant owner's current active subscription; lapsed or suspended subscriptions no longer authorize tenant access. `createTenantScopedBuilderRuntime` performs that membership check before it constructs a D1-backed store and Native Builder core. The durable store requires an explicit tenant ID; the runtime factory supplies only the tenant ID returned by the membership query. Callers must first resolve the session using `resolveCustomerSession`, then invoke the runtime factory with that verified identity and the selected tenant. No customer-controlled tenant identifier may be used to construct the store directly.

This establishes the server-side application boundary. The migration must still be applied to the target database, the customer session flow must call the runtime factory for tenant operations, and database-level access policies/FORTRESS checks must be verified before commercial customer traffic is enabled.

## Customer session API

The sovereign Worker now mounts a customer-facing session boundary before falling through to owner and application routes:

- `POST /api/customer/session` verifies an active customer using the existing PBKDF2-SHA256 password format and issues a 14-day `__Host-` cookie marked Secure, HttpOnly, Path=/ and SameSite=Strict.
- `GET /api/customer/session` resolves the cookie against the hashed, revocable server-side session record.
- `DELETE /api/customer/session` revokes the server-side session and expires the cookie.
- `GET /api/customer/tenants` lists only memberships that remain active under the tenant owner's subscription.
- `POST /api/customer/tenants` creates an organization only for an authenticated customer with an active subscription; the database assigns the initial owner membership.

Mutating requests require a matching Origin and JSON content type. Sign-in attempts are throttled using independent hashed account, edge-address and account/address buckets in `builder_customer_auth_limits` (migration `0034_builder_customer_auth_limits.sql`). Raw passwords, session tokens, email addresses and client IP addresses are not stored in the throttling table. Customer session creation and organization creation emit customer audit events.

This is the authenticated entry layer, not a complete customer onboarding funnel. Public registration, email delivery, password recovery, MFA, invitations, role administration and the tenant-scoped project/build endpoints remain disabled until their delivery and authorization contracts are implemented and tested. Customer sessions do not grant owner privileges, and the owner-only Build Anything endpoints remain owner-only. Apply migrations through the approved migration process before enabling the customer API in a production environment.
