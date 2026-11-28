# WORKNOW — Global Employment & Workforce Infrastructure

WORKNOW is a separate workforce product family. It must not be merged into FORTRESS financial-market infrastructure or SHELTONAIR.

## Product direction

- WORKNOW Recruit: candidate and employer recruitment workflows.
- WORKNOW Employ: employment lifecycle, contract and onboarding administration.
- WORKNOW Payroll: payroll calculation, approval, reconciliation and reporting.
- WORKNOW Global: country-aware employer and talent operations.
- WORKNOW Compliance: jurisdiction rules, evidence and compliance workflows.
- WORKNOW Benefits: benefits and leave administration.
- WORKNOW Mobility: immigration and relocation case management.
- WORKNOW Intelligence: assisted operations with approval gates and audit logs.

## Current operating mode: Connector Mode

Until required registrations, legal review and operating controls are cleared:
- Vacancies are moderated and employer verification is mandatory before publication.
- Candidate applications are sent directly to the named employer, with explicit consent and a recorded privacy-notice version.
- Candidate fees, employer listing fees and placement fees are disabled.
- WORKNOW does not shortlist, refer candidates, or represent itself as the employer of record.
- The product is a connector, not a licensed employment agency or EOR by implication.

## Initial engineering slice

`src/core.ts` is a deterministic, side-effect-free policy core for vacancy review, publication, direct applications and employer acknowledgements. It does not store data, send emails, process payments, calculate statutory payroll, or provide legal advice. It is intended to be called by authenticated server-side adapters after tenant, employer and applicant authorisation.

## Architecture principles

- One canonical workforce record with role-based, least-privilege access.
- Explicit consent, data minimisation, purpose limitation, retention/deletion workflows and audit trail.
- Jurisdiction-specific rules with effective dates, source citations, versioning and human legal approval.
- No invented payroll tax rates or employment-law defaults. Calculations require verified, current country rule packs.
- Human approval for employment contracts, payroll release, immigration decisions, adverse candidate actions and other high-impact operations.
- Country coverage is activated only after legal entity/partner, compliance, payroll rail, support, data and operational readiness are evidenced.
- Africa-first foundation; multi-country, multi-currency and global architecture from inception.
- No vendor/hosting spend or production deployment without explicit approval.

## Delivery roadmap

1. Connector Mode safety core and tests.
2. Authenticated tenant-scoped storage, employer verification and moderation queue.
3. Applicant account, privacy controls, CV builder, private profile and direct-apply UX.
4. Employer portal, vacancy management, applicant receipt and audit logs.
5. South Africa legal/rules pack reviewed by qualified local counsel.
6. Payroll calculation engine with versioned, sourced rules; maker-checker approvals and reconciliation.
7. Benefits, leave, equipment, expenses and employee self-service.
8. Global country capability registry and partner/entity onboarding.
9. EOR only in jurisdictions where WORKNOW's employing entity or approved partner can lawfully provide it.
10. International expansion after country-level gates are signed off.

## Legal and release gates

This code does not establish registration, legal compliance, a licensed service, a legal employer, live integrations, or production readiness. Before launch, verify current South African requirements with qualified counsel and relevant authorities, including private employment agency requirements where applicable, employment legislation, POPIA/PAIA, tax/payroll and data-security obligations. Record the approved operating model and scope.


## Persistence foundation

Migration `migrations/0032_worknow_connector_core.sql` creates tenant-scoped employer, membership, vacancy, direct-application and append-only audit tables. The first migration intentionally stores no CV/profile payload and pins country code to `ZA`. Employer membership and composite tenant foreign keys are included, but SQLite/D1 does not enforce row-level security: server adapters must authenticate each request and scope every read/write by the verified user, tenant and employer membership. Do not expose direct database access to clients. Application endpoints must validate published vacancy state and consent, and write an audit event transactionally. The migration is not applied to any remote database in this work.

## Product blueprint

See [`PRODUCT_BLUEPRINT.md`](./PRODUCT_BLUEPRINT.md) for the Africa-to-world product portfolio, employer and employee journeys, country capability gates, transparent proposal model, controlled AI action workflow, security/privacy requirements, migration approach and phased delivery plan. The blueprint is strategy and specification—not a claim of current service availability or legal readiness.

## Authenticated server adapter contract

`src/server-adapter.ts` defines direct applications, applicant-owned reads, employer receipt acknowledgements and candidate withdrawals. `src/d1-store.ts` implements parameterized D1 queries with candidate-subject and employer-tenant predicates. Application creation, acknowledgement and withdrawal pair state changes with conditional success-audit inserts in one D1 `batch()` transaction. `src/http.ts` adds and `src/sovereign.ts` mounts public vacancy discovery, candidate apply/status/withdraw routes, and verified employer receipt acknowledgement. The canonical `__Host-izakhono_customer_session` cookie parser and secure set/clear helpers are in `src/customer-auth.ts`. The existing customer login/session issuance route has not yet been wired to set this cookie, so candidate HTTP access is not yet operational end-to-end.

`src/server-adapter.test.ts` covers candidate application without employer-tenant membership, applicant ownership, employer tenant isolation, acknowledgement and withdrawal. `src/d1-store.test.ts` checks query boundaries and batched mutation/audit contracts; `src/http.test.ts` covers public discovery and unauthenticated access. The WORKNOW test command typechecks the D1 store, HTTP handlers and auth modules and includes the customer-auth cookie tests. The current branch-head CI result still needs confirmation.

See [`API_CONTRACT_V1.md`](./API_CONTRACT_V1.md) for the proposed route contract, tenant/auth boundaries, candidate direct-application flow, employer acknowledgement, response codes and release gates. Routes are specified only; they are not live.

## Identity and tenant boundary

WORKNOW reuses the IZAKHONO Builder customer session resolver in `src/customer-auth.ts`.
The new `src/worknow-auth.ts` provides two paths: `resolveWorknowCandidate` resolves an active customer session without requiring employer-tenant membership; `resolveWorknowActor` additionally requires an active row in `worknow_customer_tenant_memberships` for employer-side tenant access. The tenant selector is not an identity claim: access is granted only after the database confirms the customer, tenant and role tuple. No identity or tenant may be accepted
from a JSON request body.

Migration `0033_worknow_customer_tenant_memberships.sql` defines the explicit grant
table. It is source code only and has not been applied to any remote database.
Session-cookie parsing now uses the canonical `__Host-izakhono_customer_session` cookie, with Secure, HttpOnly, Path=/ and SameSite=Lax attributes. The shared helper is available to the customer login/session issuance flow, but no customer login HTTP route currently calls it. All WORKNOW routes also require the explicit `WORKNOW_ENABLED=true` environment flag; the Worker config pins this to `false` by default. Do not substitute Builder owner authorization for customer identity.

The WORKNOW CI suite includes candidate/employer identity tests, D1-store and HTTP typechecking, adapter tests, route smoke tests and SQLite migration/audit checks. The current branch-head CI result still needs confirmation. Employer vacancy create/edit/submit, moderation, customer login integration, login rate limiting, expanded cross-tenant HTTP tests and local legal review remain release gates. Candidate application submissions have a D1-backed limit of 10 per customer per UTC hour, and employer receipt acknowledgements have a 30-per-hour actor limit; the rate-limit migration is source-only and must be applied through the approved migration process before the routes are activated. Migrations 0032–0035 remain source-only; no WORKNOW database changes have been applied remotely.
