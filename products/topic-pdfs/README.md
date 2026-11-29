# Topic PDF Publishing Programme

**Owner and author:** Bevan Shelton  
**Product:** Original, focused, practical topic guides sold at **R100 per PDF in South Africa** and **US$7 per PDF internationally**.  
**Programme boundary:** This is separate from the full-length Book Publishing Programme and separate from Global Campus.

## What this programme is

The Topic PDF Publishing Programme turns a clearly defined reader need into a standalone, carefully researched, original digital guide. Each product focuses on one topic or one problem and helps the reader understand it and take useful next steps.

The product is not a full-length book, a chapter extracted from a book, a book converted to PDF, or a generic collection of short slogans. The PDF is the delivery format for a focused knowledge product.

## What it is not

- It is not the principal book catalogue (for example, *MONEY, MADE PLAIN* and other full-length titles).
- It does not repackage, excerpt, or cannibalise book manuscripts without a separate editorial and rights decision.
- It is not a mass-produced AI content dump.
- It is not an institutional curriculum or an official university resource.
- It does not imply endorsement by a university, regulator, professional body or publisher.
- It does not promise a specific outcome or replace qualified professional advice in high-stakes domains.

## Product promise

Every guide should answer five questions:

1. What specific reader problem does this document address?
2. What does the reader need to understand?
3. What can the reader practically do next?
4. What local, legal, financial, health or safety context changes the advice?
5. What reliable sources support the material?

The reader should finish with greater clarity, a practical next step, and a useful reference they can return to.

## Standard production workflow

1. **Topic discovery** — collect questions and recurring problems from real-world needs, search intent, student/worker/household concerns and verified research.
2. **Topic definition** — write a one-sentence promise, target reader, scope, exclusions and intended outcome.
3. **Market and duplication check** — assess whether the topic is distinct, useful, discoverable and not already covered by an existing product.
4. **Research** — use credible, current, relevant sources; prioritise primary and official sources where appropriate.
5. **Original writing** — explain the subject in clear language, with examples, scenarios, steps, checklists or worksheets as appropriate.
6. **Accuracy and specialist review** — verify factual claims and obtain qualified review for high-stakes or specialist subjects.
7. **Rights and editorial review** — confirm originality, source attribution, permissions, privacy and image/font/asset licensing.
8. **PDF production** — apply consistent readable layout, navigation, metadata, accessibility checks and print-friendly design.
9. **Release QA** — inspect the rendered PDF, links, page flow, spelling, source list, disclaimers and file integrity.
10. **Publish and learn** — release at the applicable market price, monitor legitimate customer feedback and update when facts or regulations change.

## Editorial minimum

A guide is ready only when it has:

- A specific title and reader promise
- A defined audience and geographic/jurisdictional scope
- A useful introduction that frames the problem
- Developed explanations, not just bullet-point fragments
- Practical steps and examples relevant to the topic
- A clear conclusion or action plan
- Sources and a review/update date
- Appropriate boundaries and escalation guidance for high-stakes topics
- A professionally rendered, checked PDF

Length is determined by the topic and reader need. Do not pad a short topic to imitate a book; do not compress a complex topic into a thin pamphlet merely to publish quickly.

## Topic coverage

The catalogue may span household finance, careers, business, family and relationships, education, technology, everyday legal literacy, health literacy, food, home and garden, personal development, recreation and other useful subjects.

Topic selection is global, but advice must be localised when laws, regulators, prices, currencies, services, medical guidance or cultural context differ. A single universal guide must not present jurisdiction-specific information as globally applicable.

## Trust, safety and rights

- Write original explanations; do not copy books, articles, websites, course materials or proprietary curricula.
- Public availability does not mean permission to republish.
- Keep a source record for material claims and distinguish evidence from opinion.
- Do not fabricate experts, testimonials, statistics, citations or personal stories.
- Use fictional or composite scenarios only when clearly labelled and not misleading.
- Protect personal information and obtain consent for identifiable real stories.
- Health, legal, financial and safety guides require proportionate review, careful scope and clear escalation to qualified help.
- Never market an independent guide as institution-approved without documented permission.
- Keep revision history and withdraw or correct material when important errors are found.

## Editorial and specialist review

Use `EDITORIAL-AND-SPECIALIST-REVIEW-RECORD.md` for a version-specific review decision and `templates/review-record.template.json` for structured records. Reviewer approval is limited to declared competence and scope; the publisher's release decision remains separate.

## Evidence and source control

Every guide maintains an internal evidence source ledger mapping material claims to named sources, exact passages, jurisdiction, access date, reliability limitations and rights notes. See `EVIDENCE-SOURCE-LEDGER-GUIDE.md`. The TPDF-001 working ledger is `products/TPDF-001-source-ledger.json`; it is deliberately marked pending until a human verifies each source and claim.

## Product metadata

Each product record should include:

- Stable product ID and slug
- Working title and subtitle
- Topic/category and keywords
- Reader profile and problem statement
- Promise, scope and exclusions
- Country/region and language
- Research sources and source access dates
- Author/editor/reviewer roles
- Rights and asset checks
- Draft, review, approved, published, update-needed or withdrawn status
- Version, publication date and next review date
- PDF file reference, page count and accessibility/QA status
- Market prices (ZAR 100 in South Africa; USD 7 internationally), plus actual charged amount/currency
- Sales/distribution links once approved

## Commercial rule

The approved list prices are **R100 (ZAR) per guide for South African customers** and **US$7 (USD) per guide for international customers**. These are separate market prices, not an exchange-rate conversion. Determine the market from verified billing country, show the exact currency before checkout, and persist the amount/currency on the order. International checkout must remain unavailable unless the configured IZAKHONO PAY route supports and verifies exact USD collection. Taxes, fees and mandatory disclosures are handled separately. See `PRICING-POLICY.md`. No paid hosting, subscriptions, domains, advertising or infrastructure may be provisioned without explicit approval.

## Relationship to the other programmes

- **Book Publishing Programme:** full-length authored books, developed as books and published in suitable formats. The books remain separate titles and are not part of the $7 PDF catalogue.
- **Global Campus:** curriculum discovery and student-resource alignment. It may later surface relevant independent guides, but it does not own or redefine the PDF product.
- **Topic PDF Publishing Programme:** a separate catalogue of focused, original topic guides.

## Initial release principle

Build a repeatable, quality-controlled publishing system before attempting volume. Start with a small set of carefully chosen, well-researched topics; learn from reader needs and product performance; then expand the catalogue systematically.


## Payment integration\n\nThe reusable iKhokha integration boundary, owner credential setup, provider contract and launch acceptance tests are documented in `IKHOKHA-CHECKOUT-INTEGRATION.md`. iKhokha secrets belong only in the central IZAKHONO PAY server-side secret store; this storefront must never receive them.\n\n## International market and storefront artefacts

- Static storefront homepage prototype: `storefront-prototype/index.html` (non-production; no checkout, analytics or customer-data collection)
- International storefront specification: `INTERNATIONAL-STOREFRONT-SPECIFICATION.md`
- International go-to-market playbook: `GO-TO-MARKET-PLAYBOOK.md`
- Reusable product-page content template: `PRODUCT-PAGE-TEMPLATE.md`
- Reusable marketing campaign template: `MARKETING-CAMPAIGN-TEMPLATE.md`

These documents define the proposed customer experience, brand and trust requirements, product presentation, acquisition channels, launch sequence and measurement approach. They are planning and implementation specifications, not approval to launch publicly, process live payments, or incur costs. Final brand identity and all commercial commitments remain subject to the owner's approval.

## On-demand generation

The initial 25-topic queue is not a restriction. The platform is being designed to accept a new topic brief at any time, define audience/outcome/language/jurisdiction, assess risk, and route it through research, original drafting, review and PDF production. See `ON-DEMAND-GENERATION-ENGINE.md` for the pipeline and release controls. The deterministic request/risk/review-gate core, authenticated customer request API, customer account workspace, D1-backed generation processor, owner review queue and private editorial PDF rendering path are implemented in code. Customer registration and generation remain disabled until their provider configuration and migrations are ready. The customer library and entitlement-gated private download route are implemented, but no payment webhook or entitlement grant is active; only published products with a trusted active entitlement can be delivered.

## Customer storefront and accounts

- Customer workspace: `public/topic-guides/index.html`, `app.js`, `styles.css`, served at `/topic-guides/` with a restrictive same-origin Content Security Policy.
- Customer account API: `src/topic-pdf-customer-auth-api.ts` supports registration, one-time email verification, sign-in, sign-out and session inspection. Sessions are held in Secure, HttpOnly, SameSite=Strict cookies; bearer tokens are accepted for controlled integrations.
- Authentication uses the existing customer tenancy tables and password hashing/session helpers. Registration stores only a password hash and a digest of the one-time verification token.
- Privacy-preserving HMAC rate limits are persisted in `topic_pdf_auth_rate_limits`; the raw IP/email values are not stored in the rate-limit table.
- Transactional email uses a configurable IZAKHONO-owned email adapter contract. It must be configured with `TOPIC_PDF_EMAIL_URL`, `TOPIC_PDF_EMAIL_KEY`, `TOPIC_PDF_PUBLIC_BASE_URL` and `TOPIC_PDF_AUTH_RATE_LIMIT_SECRET`, then explicitly enabled with `TOPIC_PDF_CUSTOMER_AUTH_ENABLED=true`.
- The customer request API accepts the HttpOnly session cookie and supports a private request list/status view.
- Customer library: `/api/topic-pdfs/library` lists only published guides with an active customer entitlement.
- Secure download: `/api/topic-pdfs/download/:slug` streams from private R2 only after active-session, customer-ownership, active-entitlement and published-status checks; each download is audited in D1. Customer routes cannot grant or alter entitlements.

Customer sign-up and login remain disabled until the transactional email adapter and rate-limit secret are provisioned and verified. No email provider credentials have been configured in this build.

## On-demand execution and review services

The Worker now has a scheduled, D1-backed generation processor and owner-only editorial review endpoints:
- `src/topic-pdf-generation-worker.ts` — bounded job claiming, lease recovery, configured research adapter, IZAKHONO SUPER AI manuscript drafting, source-ledger validation, retry limits, human-review queue, private editorial-proof rendering and a separately gated sale-edition render queue.
- `render-service.py` — self-hostable, bearer-protected ReportLab adapter. `/render` returns a draft-watermarked editorial proof; `/render-publication` requires a separate bearer token and recorded rights/factual/editorial review flags (plus specialist evidence when required), and returns a non-watermarked sale-edition candidate. The service itself never publishes or sells.
- `test_render_service.py` — checks manuscript validation and PDF output.
- `src/topic-pdf-generation-worker.test.ts` — disabled-by-default, provider-configuration, empty-queue and owner-auth guard tests.
- `/api/owner/topic-pdfs/review-queue` — owner-only editorial queue.
- `/api/owner/topic-pdfs/requests/:id` — owner-only manuscript, evidence, event and review-decision inspection.
- `/api/owner/topic-pdfs/requests/:id/preview` — owner-only streaming of the private, watermarked editorial PDF.
- `/api/owner/topic-pdfs/requests/:id/review` — records reviewer identity/role, gate decisions and specialist credentials for high-stakes guides.
- `/api/owner/topic-pdfs/publications/:id/preview` — owner-only inline preview of the sale-edition candidate with R2 metadata and integrity checks.
- `/api/owner/topic-pdfs/publications/:id/publish` — explicit owner release action. It checks the latest review decision and private R2 candidate metadata/integrity before changing the publication to `published`.
- Worker cron: every five minutes; at most one generation job is claimed per tick.
- Customer request idempotency keys are persisted and unique per customer.

The processor is fail-closed. It does nothing unless `TOPIC_PDF_PIPELINE_ENABLED=true` and the research adapter plus existing IZAKHONO SUPER AI URL/internal/workflow credentials are configured. Research adapter contract: POST to `TOPIC_PDF_RESEARCH_URL` with a bearer `TOPIC_PDF_RESEARCH_KEY`; return JSON containing 2-30 current HTTPS sources with title, publisher, URL and claim support. The worker then requests a structured original manuscript from the configured IZAKHONO SUPER AI `/api/v1/generate` endpoint. The generated result is always an unapproved editorial draft.

Database migrations `0032`–`0037` are prepared but have not been applied. No provider credentials have been configured here, no research service has been verified, no paid service has been activated, and the cron pipeline remains disabled by default. Customer sign-up remains disabled pending email configuration. Customer account recovery/deletion, deployment of the private renderer, creation/configuration of the private R2 bucket binding, payment checkout/webhooks/refunds and trusted entitlement grants remain outstanding. The separate non-watermarked sale-edition renderer and owner publication gate are implemented in code but disabled pending configuration and validation. End-to-end production verification remains outstanding. The fulfilment endpoint is intentionally fail-closed until those release and payment gates are complete. Do not represent the product as live or saleable.

## Current build artefacts

- On-demand generation pipeline: `ON-DEMAND-GENERATION-ENGINE.md`
- Generation request/risk/release-gate core: `src/generation-core.ts` and `src/generation-core.test.ts`
- Authenticated customer request API adapter: `../../src/topic-pdf-request-api.ts` and guard tests: `../../src/topic-pdf-request-api.test.ts` (disabled by default; requires migration and explicit feature activation)
- Entitlement-gated customer fulfilment API and tests: `../../src/topic-pdf-fulfilment-api.ts` and `../../src/topic-pdf-fulfilment-api.test.ts`; private library/download endpoints require a published record and an active purchase entitlement
- D1 generation job/event/publication schema: `../../migrations/0032_topic_pdf_generation_jobs.sql`, execution/review fields: `../../migrations/0033_topic_pdf_job_execution_and_reviews.sql`, idempotency/specialist evidence: `../../migrations/0034_topic_pdf_idempotency_and_specialist_evidence.sql`, private PDF metadata: `../../migrations/0035_topic_pdf_render_storage.sql`, customer-auth throttling: `../../migrations/0036_topic_pdf_customer_auth_limits.sql`, purchase entitlements and download audit: `../../migrations/0037_topic_pdf_customer_fulfilment.sql`, sale-edition and publication release metadata: `../../migrations/0038_topic_pdf_sale_edition_release.sql`
- Candidate discovery queue: `INITIAL-TOPIC-QUEUE.md` and `topics.candidates.json`
- Product metadata contract: `product-record.schema.json`
- Catalogue validator: `validate-catalog.mjs`
- Reusable ReportLab proof renderer: `render-pdf.py` (stamps every page EDITORIAL DRAFT — NOT FOR SALE)
- Reusable manuscript template: `TOPIC-GUIDE-MANUSCRIPT-TEMPLATE.md`
- Storefront prototype validator: `validate-storefront.mjs`
- Release checklist: `RELEASE-CHECKLIST.md`
- First product record: `products/TPDF-001-household-budget.json`
- First editorial draft: `drafts/TPDF-001-household-budget.md`

The first guide is a South African editorial draft with a watermarked PDF proof. Its rights review and editorial review are pending; no non-watermarked sale edition has been released or approved for sale.
