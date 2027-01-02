# ALLSPORT TOURS — Delivery Status

**Last updated:** 2027-01-01  
**Current status:** BUILT SOURCE PREVIEW + DATABASE DESIGN — SUPPLIER OPERATIONS VALIDATION IN CI

## Evidence recorded
- Product and delivery specification committed.
- Responsive public pre-launch site source added under apps/allsport-tours.
- Brand, collection, sport and content guardrails recorded in site-profile.json.
- IZAKHONO-owned service intent and evidence-gated delivery policy recorded in project.json.
- PostgreSQL core schema drafted, including supplier evidence, ticket rights, package release gates, quotes, groups, contribution ledger, iKhokha transaction records, traveller-document references and audit events.
- Supplier operations extension drafted: scoped approvals, contacts, territories, rate cards, availability, supplier quote requests/responses and lifecycle history.
- Supplier lifecycle transitions require recorded reasons; VERIFIED requires accepted current evidence; APPROVED/ACTIVE require a current scoped owner approval.
- Operations workspace and supplier-management workflows documented, including role boundaries, quote controls and supplier portal privacy rules.
- PostgreSQL CI expanded to apply both migrations and run supplier lifecycle/quote acceptance tests in a disposable database.
- Database trigger requires ten release gates and a recorded OWNER-role approval before a package can become BOOKABLE; bookable gates cannot be weakened without withdrawing the package.
- Versioned API contract and data/access model documented.
- Static source validation workflow passed on the first public-site foundation PR.
- Customer payment, customer-account activation and bookable inventory remain disabled.

## Not yet evidenced
- PostgreSQL migration syntax and semantics for migration 002 are pending the new CI run; migration 001 has passed ephemeral PostgreSQL 15 acceptance.
- Migration applied through IZAKHONO migration runner.
- FORTRESS-backed owner bootstrap and role grants provisioned.
- Native Builder registration/build execution for this application.
- Automated HTML, accessibility, responsive, link and security validation beyond the current source checks.
- Runtime image/package and IZAKHONO HOST provisioning.
- Public route, DNS delegation, TLS, monitoring and production smoke checks.
- Backup and restore acceptance.
- Company registration and required travel-business legal/commercial readiness.
- iKhokha merchant integration and reconciliation acceptance.
- Supplier appointments, ticketing rights and confirmed package inventory.

## Promotion rule
Do not change this status to STAGED or LIVE until the corresponding evidence is recorded and reviewed. A source commit is not a deployment.
