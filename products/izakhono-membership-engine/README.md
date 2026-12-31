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

- `migrations/0001_membership_core.sql` — PostgreSQL schema and tenant row-level security policies.
- `src/domain.mjs` — dependency-free domain rules and state transitions.
- `src/service.mjs` — tenant-scoped service operations and verified iKhokha payment processing.
- `tests/domain.test.mjs` and `tests/service.test.mjs` — executable security and domain tests.
- `package.json` — dependency-free test command.

## Validation

Run:

```sh
npm test
```

The CI run for this change passed **12/12 tests**. These tests validate the domain and service layer; they do not replace PostgreSQL migration tests, FORTRESS integration tests, iKhokha provider acceptance or production runtime verification.

## Release gates

Before any production promotion: connect the verified IZAKHONO-owned runtime, apply migrations in a controlled environment, integrate FORTRESS authentication and authorization, verify tenant RLS with cross-tenant negative tests, integrate the authoritative iKhokha event path through IZAKHONO PAY, complete POPIA/privacy and security review, and capture health/backup/restore evidence. Do not represent the product as production-ready until those gates pass.
