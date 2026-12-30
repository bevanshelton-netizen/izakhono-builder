# IZAKHONO BUSINESS GROWTH — ZINN HUB BENCHMARK ADOPTION
Effective: 30 December 2026
Status: Product direction and implementation acceptance criteria

## Decision
Absorb the useful commercial patterns demonstrated by Zinn Hub into IZAKHONO BUSINESS GROWTH. Do not copy Zinn Hub's brand, code, content, commercial terms, or rely on Zinn Hub as a provider. IZAKHONO owns the product, customer relationship, data model, workflow, AI, identity, and infrastructure.

This directive extends existing IZAKHONO products. It does not authorise a disconnected duplicate marketplace or a public launch before payment, privacy, security, fulfilment, and customer-support gates pass.

## Product outcome
One account and one coherent mobile-first experience should let a customer discover and buy a service, commission a project, hire talent, source a supplier, promote a product, buy a digital asset, or build a multi-stage business outcome. A seller should be able to publish offers, respond to briefs, deliver work, build a verified reputation, and receive payment through an auditable process.

## Capability map

| Benchmark pattern | IZAKHONO capability | Required outcome |
|---|---|---|
| Fixed-price services | IZAKHONO Services | Searchable service listings with scope, packages, exclusions, delivery windows and revision terms |
| Micro-services | IZAKHONO Quick Tasks | Small, bounded tasks with clear prices and acceptance criteria |
| Projects and offers | IZAKHONO Project Exchange | Buyers post briefs; eligible sellers submit scoped offers and timelines |
| Jobs | IZAKHONO Jobs | Separate employment/contract roles from one-off freelance projects |
| Talent pool | IZAKHONO Talent Directory | Searchable profiles, skills, availability, work samples and verified status |
| Guest posts / SEO | IZAKHONO Visibility Marketplace | SEO, content placement, digital PR and AI-search visibility services with evidence and quality controls |
| Websites, domains and businesses | IZAKHONO Digital Assets Exchange | Listings, ownership checks, due diligence records and documented handover |
| Product launches | IZAKHONO Launchpad | Product pages, launch windows, voting/ranking integrity and measurable referral traffic |
| Multi-stage Journeys | IZAKHONO Journey Orchestrator | One outcome decomposed into dependent or parallel stages with deliverables and acceptance gates |
| AI assistant | IZAKHONO Business Assistant | Guided discovery, brief creation, seller matching, listing assistance and workflow support |
| Referral programme | IZAKHONO Growth Partners | Tracked referrals, transparent qualification rules, fraud checks and auditable commissions |
| SEO and analytics | IZAKHONO Growth Intelligence | Owned reporting, campaign attribution, ranking/visibility observations and conversion measurement |

## Shared platform services
Build once and reuse across the portfolio:
1. Identity and access: one IZAKHONO account, role-based access, organisation membership, MFA-ready authentication and explicit consent/preferences.
2. Catalogue and discovery: categories, search, filters, seller pages, offers, availability and recommendations.
3. Workflow engine: briefs, proposals, orders, milestones, messages, files, delivery evidence, acceptance, disputes and refunds.
4. Payment orchestration: iKhokha as the preferred and only active gateway; server-side payment creation and verification; idempotent webhooks; immutable transaction ledger; reconciliation; refunds and seller settlement records. A browser redirect is never proof of payment.
5. Reputation and trust: verified identity/status labels, order-linked reviews, abuse reporting, moderation, fraud signals and dispute history with access controls.
6. AI orchestration: AI can draft, classify, recommend and prepare actions. Purchases, payouts, public posts, advertising spend, seller verification decisions and irreversible actions require the applicable human approval.
7. Notifications: in-app and email/SMS adapters behind consent, preference and delivery controls.
8. Analytics and attribution: privacy-preserving event pipeline, campaign attribution, seller/buyer conversion and portfolio-level reporting with entity boundaries.
9. Administration: audit trails, policy controls, moderation queues, refunds/disputes, seller support and operational dashboards.

## Transaction integrity and customer protection
- Show the complete scope, price, delivery target, exclusions, revision allowance, cancellation/refund rules and acceptance criteria before checkout.
- Separate an order's commercial state from the payment provider's state. Use explicit states such as draft, awaiting_payment, paid, in_progress, submitted, accepted, disputed, refunded, cancelled and settled.
- Verify payment server-to-server and reconcile provider events. Make webhook handling idempotent and retain an audit trail.
- Do not describe funds as escrow or promise protected holding unless the legal structure, payment product and operational controls actually support that claim. Until then, describe only the verified payment and settlement workflow.
- Release seller settlement only after the defined fulfilment/acceptance and risk checks, subject to the actual iKhokha merchant settlement model and applicable law.
- Digital products must be delivered only after verified payment and entitlement creation. Access must be revocable where refunds or chargebacks require it.
- Do not fabricate seller verification, ratings, sales, reviews, delivery evidence or buyer protection.

## Identity, privacy and POPIA principles
- Keep authentication identity, account identifiers, analytics identifiers, advertising identifiers and fraud/security identifiers purpose-separated.
- If web and app activity is joined after sign-in, use a rotating-key, server-side HMAC pseudonymous analytics identifier; never expose the account number, email, name, password, session token or raw identifier to analytics destinations.
- Document the purpose, retention, lawful basis, recipients, processors, cross-border transfers and user controls for each data category.
- Provide consent and preference controls appropriate to the processing purpose; do not treat account registration as blanket consent for unrelated marketing.
- Minimise collection, restrict staff access, encrypt sensitive records, audit access and support correction/deletion requests subject to legal retention duties.
- Keep identity verification documents, payment records, private messages and analytics events in separate access-controlled domains.
- Partition data by legal entity, product and organisation. Edu-Build Institute Shelton Campuses remains separately owned and operated; it must not be merged into IZAKHONO customer, seller, financial or ownership records.
- Complete a POPIA review and publish accurate privacy/cookie notices before enabling cross-surface analytics or targeted marketing.

## Native marketing and social command
IZAKHONO MARKETING OS, IZAKHONO CREATE, IZAKHONO ADS and the native Social Media & Marketing Command Centre are the source of truth. The Metricool adapter is not the product and must not be a required dependency.
- Own campaign briefs, brand kits, creative assets, calendar, approvals, schedules, analytics, lead attribution and reporting in IZAKHONO systems.
- Treat Facebook, Instagram and other social networks as external publishing destinations connected through replaceable, permission-scoped adapters.
- Support draft -> review -> approval -> schedule -> publish -> reconcile -> measure. A successful API request is not proof that a post was published; reconcile provider post IDs and final status.
- Ads and spend remain paused by default until the account, permissions, budget cap, destination, tracking, creative and owner approval are verified.
- Preserve source assets and campaign history if an external channel is disconnected or unavailable.
- Remove Metricool as a hard-coded system assumption; retain a generic provider adapter interface only where a specifically approved external integration is needed.

## Entity and product boundaries
- IZAKHONO AFRICA (PTY) LTD is the operating company. IZAKHONO One is a division, not a separate company.
- Every listing, order, payment, commission, campaign, document and analytics event must carry legal-entity and product ownership metadata.
- Customer-facing brands may participate in a common marketplace without silently transferring their ownership, revenue, customer records or legal obligations.
- Regulated services and claims require their own compliance gate before listing or promotion.

## Implementation order
### Wave 1 — Revenue-ready foundation
- Consolidate the existing Business-in-a-Box, Business Command and Business Engine work; remove duplicate onboarding and pricing logic.
- Make service enquiries persist in an IZAKHONO-owned lead store with consent, spam controls, owner notifications and an auditable status history.
- Establish the canonical service catalogue and seller onboarding workflow.
- Finish iKhokha payment verification, order state, fulfilment and refund controls before taking automated payments.
- Publish only offers whose price, scope, delivery capacity and customer support route are confirmed.

### Wave 2 — Marketplace transaction workflow
- Add fixed-price service orders, project briefs/offers, seller profiles, work samples, delivery evidence, acceptance and disputes.
- Add talent and jobs as separate workflows.
- Add order-linked reviews and transparent seller verification.

### Wave 3 — Growth ecosystem
- Add Journeys, digital asset listings, Launchpad, referral attribution and SEO/visibility products.
- Connect the native marketing command centre to approved marketplace offers and landing pages.
- Add revenue and campaign analytics with purpose-limited pseudonymous identifiers.

### Wave 4 — Portfolio scale
- Add multi-organisation accounts, approved supplier networks, multilingual discovery, advanced AI matching and cross-product reporting.
- Preserve strict entity-level permissions, privacy controls and owner approval gates.

## Release gates
A module is not called live or revenue-ready until its deployed route has been externally smoke-tested, authentication and role boundaries have been tested, data persistence has been verified, payment and fulfilment have been tested in the appropriate environment, privacy notices are accurate, error handling and backups are checked, and an owner can complete the full buyer and seller journey on a phone.

A READY deployment status alone is not proof of a working product, public access, successful payment or revenue.

## Operating principle
Build on existing IZAKHONO-owned components first. Reuse the identity, FORTRESS security, data, AI, marketing, payment, storage, audit and deployment capabilities already available. Do not introduce an external infrastructure dependency where an IZAKHONO-owned equivalent exists.
