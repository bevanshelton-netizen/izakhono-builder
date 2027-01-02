# ALLSPORT TOURS — Delivery Status

**Last updated:** 2027-01-02  
**Current status:** PREMIUM SOURCE EXPERIENCE + FORTRESS-GATED OPERATIONS API FOUNDATION — VALIDATION PENDING

## Evidence recorded
- Product and delivery specification committed.
- Premium responsive public experience built with a bespoke navy/champagne visual system, editorial typography, original CSS destination/stadium artwork and mobile navigation.
- Added private in-browser journey brief builder; it does not transmit or persist visitor details and cannot create a booking.
- Added Operations Centre interface preview with lifecycle, supplier, costing, approvals, GroupPay, traveller readiness, safety and compliance modules. Live metrics remain blank until authenticated data is connected.
- Added separate customer and supplier workspace previews with clear FORTRESS/onboarding activation boundaries.
- Added shared brand mark asset, responsive portal styling, reduced-motion support and interface documentation.
- Brand, collection, sport and content guardrails recorded in site-profile.json.
- IZAKHONO-owned service intent and evidence-gated delivery policy recorded in project.json.
- PostgreSQL core schema drafted, including supplier evidence, ticket rights, package release gates, quotes, groups, contribution ledger, iKhokha transaction records, traveller-document references and audit events.
- Supplier operations extension drafted: scoped approvals, contacts, territories, rate cards, availability, supplier quote requests/responses and lifecycle history.
- Supplier lifecycle transitions require recorded reasons; VERIFIED requires accepted current evidence; APPROVED/ACTIVE require a current scoped owner approval.
- Operations workspace and supplier-management workflows documented, including role boundaries, quote controls and supplier portal privacy rules.
- PostgreSQL CI expanded to apply both migrations and run supplier lifecycle/quote acceptance tests in a disposable database.
- Customer workspace and GroupPay specifications added, including consent, own-record privacy, secure invitation and traveller-readiness workflows.
- Migration 003 adds consent history, booking-traveller links, traveller checklist items, hashed group invitations, customer support, fulfilment tasks and dated travel payment schedules.
- GroupPay funding is ledger-backed: schedule funding must match succeeded iKhokha transaction evidence and a joined group member's contribution; direct funded-amount edits are blocked.
- Group invitations are bound to an active principal matching the invited email and require recorded group-sharing consent.
- Database trigger requires ten release gates and a recorded OWNER-role approval before a package can become BOOKABLE; bookable gates cannot be weakened without withdrawing the package.
- Versioned API contract and data/access model documented.
- Static source validation workflow passed on the first public-site foundation PR; expanded premium-interface acceptance suite is pending CI.
- Customer payment, customer-account activation and bookable inventory remain disabled.
- FORTRESS integration is deliberately fail-closed: the current FORTRESS Identity source has a Creator-specific audience and no enforced MFA. ALLSPORT production access requires an IZAKHONO-owned FORTRESS runtime, dedicated `allsport-tours-api` audience, MFA enforcement and explicit integration acceptance.
- Customer, supplier and Operations Centre pages remain previews until FORTRESS audience configuration, role provisioning and runtime deployment are accepted. The source contains protected APIs and forms, but they are not live.
- PR #1208 merged after all source, PostgreSQL migration, full Builder CI, NODE01 architecture, application manifest, audit and independence checks passed.

## Not yet evidenced
- PostgreSQL migrations 001–003 and their package-release, supplier, customer and GroupPay acceptance suites have passed against disposable PostgreSQL 15 in CI.
- Migration applied through IZAKHONO migration runner.
- Browser-based visual, accessibility and mobile-device acceptance of the redesigned pages.
- End-to-end API tests against a migrated non-production IZAKHONO PostgreSQL database.
- Native FORTRESS identity audience and session introspection route provisioned for ALLSPORT (current Creator-specific audience must not be reused).
- FORTRESS-backed owner bootstrap and role grants provisioned.
- Native Builder registration/build execution for this application.
- Automated HTML, accessibility, responsive, link and security validation beyond the current source checks.
- API image build and IZAKHONO HOST provisioning.
- Public route, DNS delegation, TLS, monitoring and production smoke checks.
- Backup and restore acceptance.
- Company registration and required travel-business legal/commercial readiness.
- iKhokha merchant integration and reconciliation acceptance.
- Supplier appointments, ticketing rights and confirmed package inventory.

## Promotion rule
Do not change this status to STAGED or LIVE until the corresponding evidence is recorded and reviewed. A source commit is not a deployment.
