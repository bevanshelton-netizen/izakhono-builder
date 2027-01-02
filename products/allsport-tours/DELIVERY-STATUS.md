# ALLSPORT TOURS — Delivery Status

**Last updated:** 2027-01-02  
**Current status:** PREMIUM SOURCE EXPERIENCE + FORTRESS-GATED OPERATIONS API FOUNDATION — VALIDATION PENDING

## Evidence recorded
- Product and delivery specification committed.
- Premium responsive public experience built with a bespoke navy/champagne visual system, editorial typography, original CSS destination/stadium artwork and mobile navigation.
- Added private in-browser journey brief builder; it does not transmit or persist visitor details and cannot create a booking.
- Added Operations Centre interface preview with lifecycle, supplier, costing, approvals, GroupPay, traveller readiness, safety and compliance modules. Live metrics remain blank until authenticated data is connected.
- Added separate customer and supplier workspaces with FORTRESS-gated live dashboards, own-record data views and supplier quote-response workflows.
- Added shared brand mark, installable PWA manifest, offline public-shell caching, responsive portal styling, reduced-motion support and interface documentation. API responses and customer/supplier data are never cached.
- Brand, collection, sport and content guardrails recorded in site-profile.json.
- IZAKHONO-owned service intent and evidence-gated delivery policy recorded in project.json.
- PostgreSQL core schema drafted, including supplier evidence, ticket rights, package release gates, quotes, groups, contribution ledger, iKhokha transaction records, traveller-document references and audit events.
- Supplier operations extension drafted: scoped approvals, contacts, territories, rate cards, availability, supplier quote requests/responses and lifecycle history.
- Supplier lifecycle transitions require recorded reasons; VERIFIED requires accepted current evidence; APPROVED/ACTIVE require a current scoped owner approval.
- Operations workspace and supplier-management workflows documented, including role boundaries, quote controls and supplier portal privacy rules.
- PostgreSQL CI applies migrations 001–004 and runs core, supplier, customer, GroupPay and supplier-portal access acceptance tests in a disposable PostgreSQL 15 database.
- Customer workspace and GroupPay specifications added, including consent, own-record privacy, secure invitation and traveller-readiness workflows.
- Migration 003 adds consent history, booking-traveller links, traveller checklist items, hashed group invitations, customer support, fulfilment tasks and dated travel payment schedules.
- GroupPay funding is ledger-backed: schedule funding must match succeeded iKhokha transaction evidence and a joined group member's contribution; direct funded-amount edits are blocked.
- Group invitations are bound to an active principal matching the invited email and require recorded group-sharing consent.
- Database trigger requires ten release gates and a recorded OWNER-role approval before a package can become BOOKABLE; bookable gates cannot be weakened without withdrawing the package.
- Versioned API contract and data/access model documented. Node API source now includes FORTRESS-gated role checks, supplier lifecycle/approval actions, owner-only package release/withdrawal, customer own-record reads, group member-scoped views and supplier principal/contact binding.
- The first public-site foundation passed its original source validation. The expanded premium experience, API, supplier portal and migrations 001–004 acceptance suite are pending current-branch CI.
- Customer payment, customer-account activation and bookable inventory remain disabled.
- FORTRESS integration is deliberately fail-closed: the current FORTRESS Identity source has a Creator-specific audience and no enforced MFA. ALLSPORT production access requires an IZAKHONO-owned FORTRESS runtime, dedicated `allsport-tours-api` audience, MFA enforcement and explicit integration acceptance.
- Customer, supplier and Operations Centre pages contain authenticated dashboards and protected action forms, but live data and write controls remain unavailable until native FORTRESS audience/MFA acceptance, owner role provisioning and IZAKHONO HOST deployment.
- Earlier PR #1208 (customer/GroupPay database foundation) merged after its checks passed. Current premium experience and API work is tracked in PR #1210 and is not merged.

## Not yet evidenced
- PostgreSQL migrations 001–004 and their package-release, supplier, customer, GroupPay and supplier-portal acceptance suites passing against disposable PostgreSQL 15 in current-branch CI.
- Migration applied through IZAKHONO migration runner.
- Browser-based visual, accessibility and mobile-device acceptance of the redesigned pages.
- End-to-end API tests against a migrated non-production IZAKHONO PostgreSQL database.
- Native FORTRESS identity service ported/deployed on IZAKHONO-owned runtime, MFA enforced, dedicated `allsport-tours-api` audience provisioned, and session introspection/tenant/revocation tests passed.
- FORTRESS-backed owner bootstrap and role grants provisioned.
- Native Builder registration/build execution for this application.
- Full browser-based HTML, accessibility, responsive, link and security acceptance beyond the current static/source checks.
- API image build and IZAKHONO HOST provisioning.
- Public route, DNS delegation, TLS, monitoring and production smoke checks.
- Backup and restore acceptance.
- Company registration and required travel-business legal/commercial readiness.
- iKhokha merchant integration and reconciliation acceptance.
- Supplier appointments, ticketing rights and confirmed package inventory.

## Promotion rule
Do not change this status to STAGED or LIVE until the corresponding evidence is recorded and reviewed. A source commit is not a deployment.
