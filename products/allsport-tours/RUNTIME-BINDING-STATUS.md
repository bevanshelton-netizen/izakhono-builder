# ALLSPORT TOURS — Runtime binding status

**Status: BLOCKED / SOURCE ONLY.** This record distinguishes implemented source contracts from services that have actually been provisioned and verified. Repository files and passing CI do not prove runtime availability.

## Current source contracts

- API runtime: Node.js 22+ service in `server/`.
- Database: PostgreSQL via `DATABASE_URL`; production startup now requires `PGSSL=true` and certificate verification.
- Authentication: RS256 bearer JWT with an explicitly configured public key, issuer and audience. The intended audience is an AllSport-specific value such as `allsport-tours`; issuer and key must be supplied by an approved IZAKHONO AUTH service.
- Tenant scope: each authenticated database operation establishes transaction-scoped `app.tenant_id`; the database identity must also match the token subject and role.
- Static operations UI: same-origin `/api` calls; token held only in page memory. The UI is not a live service.
- Payment: no payment processing is enabled. iKhokha remains the preferred gateway, but no merchant, webhook or settlement binding is configured.

## Authentication compatibility blocker

The repository's current FORTRESS Identity reference implementation is not a drop-in issuer for this API. Its documented implementation is a Cloudflare Worker backed by D1, and it emits HS256 tokens with issuer `https://fortress.izakhono.internal` and audience `izakhono-creator`. AllSport's current verifier accepts RS256 and requires the configured AllSport issuer/audience. The current FORTRESS Identity configuration also contains a placeholder D1 database identifier and its documentation describes source code, not a deployment.

Do not weaken signature verification, change the expected algorithm to accept an unverified token, reuse Creator's audience, or treat the reference Worker as an active IZAKHONO-owned runtime. Before enabling staff access, provide a verified IZAKHONO AUTH issuer that signs the agreed AllSport token contract, or approve and test a dedicated adapter that preserves live session revocation, tenant binding, role checks and fail-closed behaviour on the IZAKHONO-owned runtime.

## Services not yet bound or proven

1. No selected IZAKHONO DATA PostgreSQL instance, database URL, production TLS certificate, applied migrations, backup/restore evidence or tenant-isolation acceptance.
2. No compatible IZAKHONO AUTH issuer, signing-key distribution, audience/issuer configuration, user provisioning or live session revocation binding.
3. No IZAKHONO HOST private route serving the operations UI and API on one origin; no TLS, monitoring, rollback or runtime release identity evidence.
4. No private object storage binding for supplier evidence and customer travel documents.
5. The current API rate limiter is process-local. A shared, bounded IZAKHONO-controlled rate-limit service is required before multi-instance production use.
6. The privacy notice remains a draft pending legal-entity, privacy-contact, retention and cross-border processing review.
7. No iKhokha merchant verification, signed webhook, reconciliation, refund or settlement tests.
8. No production customer-facing account/document workflow, operations audit review or end-to-end booking acceptance.

## Promotion rule

Keep public booking, payments, document uploads and customer account access disabled until the above dependencies are connected and verified through end-to-end tests on IZAKHONO infrastructure. Do not use Cloudflare, Vercel or another external host as an implicit substitute for IZAKHONO HOST. No production database migration, public route, legal notice activation or payment activation is authorised by this source work.
