# IZAKHONO Membership & Directory Engine

A multi-tenant membership, directory and community commerce product for IZAKHONO BUSINESS GROWTH, built to run on IZAKHONO-owned infrastructure.

## Product promise

Give an individual, business, association, chamber, institution or community the tools to establish and operate its own branded membership organisation without surrendering its member relationships or customer data.

## Architecture boundaries

- **Logical identity:** NODE01 remains the stable IZAKHONO software/runtime identity. Runtime execution location is a separate, replaceable binding.
- **Tenant isolation:** every customer organisation is a tenant. Tenant-scoped records carry `tenant_id`; database row-level security is mandatory, not optional.
- **Identity:** integrate with IZAKHONO FORTRESS identity and access services. Do not create a competing global identity store.
- **Payments:** integrate through IZAKHONO PAY using the iKhokha-only production preference. This product records payment intents and verified payment events; it must never mark an invoice paid from a browser redirect or an unverified callback.
- **Data:** PostgreSQL is the canonical relational model. Object/media storage is abstracted behind IZAKHONO-owned storage services.
- **Provisioning:** tenant/site provisioning is requested through IZAKHONO PROVISIONER and Website Builder capabilities; this package does not provision external hosting.
- **Security:** default deny, explicit tenant context, role checks, audit events, idempotent payment processing, moderation and privacy controls.
- **Deployment:** no production deployment or live customer data migration is implied by this foundation.

## EDU-BUILD institutional policy enforcement

Tenant settings can disable generic subscriptions entirely, restrict member categories, keep student profiles private, and allow public directory entries only for approved, active workplace partners. The service layer enforces these restrictions at enrolment, listing creation, moderation and public retrieval. Tenant role assignments are stored in `membership_tenant_roles`, scoped to both tenant and authenticated user, and protected by tenant RLS. EDU-BUILD tuition and student finance remain outside this generic membership billing engine.

## Initial capability areas

1. Organisation and branded site tenancy.
2. Members, membership plans and renewals.
3. Searchable business/professional directories.
4. Paid and free listings with moderation.
5. Articles, resources, events and community notices.
6. Reviews with moderation and verified-member signals.
7. Leads and enquiries with consent and visibility controls.
8. Payment intents and authoritative payment-event ledger.
9. Audit trail and tenant-scoped administration.
10. Future extensions: marketplace, courses, referrals, sponsorships, newsletters, campaigns and AI membership administration.

## Repository contents

- `migrations/0001_membership_core.sql` — PostgreSQL schema, tenant RLS, and tenant-role assignments.
- `migrations/0002_edu_build_test_tenant_seed.sql` — pending EDU-BUILD institutional test tenant.
- `migrations/0003_membership_service_role_only.sql` — removes direct API-client table privileges; trusted service role only.
- `migrations/0004_membership_transactional_api.sql` — transactional operations with role checks and atomic audit writes.
- `migrations/0005_membership_institution_admin_claim.sql` — one-time, verified institutional administrator claim.
- `migrations/0006_membership_plan_publish.sql` — explicit role-gated plan publication.
- `migrations/0007_membership_member_self_service.sql` — verified member identity claim, role synchronization, private partner portal and consent-gated owner listing submission.
- `migrations/0008_membership_content_events.sql` — tenant-scoped draft-first content and event publishing with public-only read functions.
- `src/domain.mjs` — dependency-free domain rules and state transitions.
- `src/service.mjs` — tenant-scoped service operations, category restrictions, consent and verified iKhokha payment processing.
- `runtime/webstart-membership-api.ts` — FORTRESS-authenticated API adapter hosted inside the existing IZAKHONO WebStart renderer.
- `tests/domain.test.mjs` and `tests/service.test.mjs` — executable security and domain tests, including EDU-BUILD-specific billing and directory restrictions.
- `package.json` — dependency-free test command.

## Validation

Run:

```sh
npm test
```

The original foundation CI passed **12/12 tests**. This branch has since expanded coverage with EDU-BUILD-specific cases; the latest expanded CI run must be confirmed before production promotion. Domain tests do not replace PostgreSQL migration checks, FORTRESS role-claim verification, iKhokha provider acceptance or end-to-end runtime acceptance.

## Release gates

Before any production promotion: verify the live WebStart API over HTTP, claim the correct institutional administrator through FORTRESS, run authenticated and unauthenticated API tests, run cross-tenant negative tests, verify the authoritative iKhokha event path through IZAKHONO PAY for tenants that enable paid memberships, complete POPIA/privacy and security review, and capture health/backup/restore evidence. Do not represent the product as production-ready until those gates pass.
