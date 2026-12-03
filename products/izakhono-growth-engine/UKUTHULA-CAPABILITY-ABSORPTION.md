# IZAKHONO Growth Engine — Service Business Orchestration

**Status:** architecture/integration specification; not a claim of production deployment.  
**Benchmark source:** publicly supplied description of Ukuthula Sales Solutions. This document captures general market capabilities only. It does not copy their brand, copywriting, assets, code or proprietary implementation.

## Decision

Do not create another standalone CRM, marketing platform, website builder or AI receptionist product. The repository already contains the relevant foundations:

- `products/izakhono-growth-engine` — campaign command centre, Growth Check, lead capture, landing/enquiry pages and CRM hand-off.
- `products/izakhono-crm` — entity/platform-scoped CRM, pipelines, activities, automation rules, outbox and audit.
- `products/izakhono-marketing-os` — campaign/creative orchestration, social command, paid-media workflows, analytics and replaceable distribution adapters.
- `products/izakhono-business-studio` — business onboarding, website factory, provisioning and commerce workflow.
- `apps/izakhono-crm-factory` — multi-workspace CRM factory and workspace provisioning.
- IZAKHONO Studio / CREATE remains the creative source of record; IZAKHONO ADS remains the advertising distribution and spend-control layer.

The improvement is a connected service-business operating journey across these products, with a clear customer-facing entry point and durable event hand-offs. Do not fork these foundations or duplicate their data models.

## Target customer journey

`Business onboarding → audit/diagnostic → offer & website → consented lead capture → qualification → AI-assisted response → booking/quote → CRM opportunity → approved payment → fulfilment → review/referral → revenue analytics`

Every step must be observable and recoverable. A lead must never disappear because an external messaging or CRM provider is temporarily unavailable.

## Capability map

| Capability | System of record / owner | Integration rule |
|---|---|---|
| Business profile, offer, industry template | Business Studio / workspace | One canonical business profile; version changes audited |
| Website and landing pages | Website Factory + Growth Engine | Reusable conversion components; verified destination required before public campaign |
| SEO and organic content | Marketing OS + Studio/CREATE | Draft and approval workflow; no fabricated claims |
| Paid Google/Meta campaigns | IZAKHONO ADS / Marketing OS adapters | Draft first; explicit owner approval for spend, targeting and publication |
| Lead capture and attribution | Growth Engine | Consent-aware intake; record source and campaign metadata without covert tracking |
| Contacts, deals, pipeline, activities | CRM | CRM is source of truth for customer relationship and sales state |
| AI receptionist / sales assistant | New channel adapter, orchestrated by Growth Engine | Begin with bounded FAQ, qualification, callback request and booking hand-off; human escalation mandatory |
| WhatsApp, email, voice, web chat | Channel adapters | Provider-neutral interfaces; opt-in, approved templates, rate limits, opt-out and delivery receipts |
| Booking | Booking adapter / CRM activity | Confirm only after authoritative calendar/booking provider confirms |
| Quotes, invoices and payments | Commerce + approved payment adapter | iKhokha preferred where account/API access is verified; never store card credentials |
| Reviews and referrals | CRM + consented messaging adapter | Request only after eligible completed service; no review gating or fabricated reviews |
| Analytics | Marketing OS + Growth Engine | Distinguish observed results from projections and benchmark examples |

## Missing or unverified capabilities — do not represent as live

The existing READMEs establish foundations, not end-to-end production proof. Before launch, verify:

1. A working multi-tenant business onboarding flow with server-enforced entity/workspace isolation.
2. Public website publishing through owned HOST/EDGE and the existing Provisioner, including DNS/TLS checks.
3. End-to-end lead intake from each enabled channel into Growth Engine and CRM with idempotency. The Growth Engine persists queued leads, exposes an admin-only bounded retry endpoint with exponential backoff and dead-lettering after eight failed attempts, and the CRM intake adapter suppresses duplicate side effects for a replayed external reference. A trusted scheduler and production storage durability still require deployment verification.
4. A real AI receptionist runtime with approved knowledge sources, guardrails, escalation, transcript retention policy and cost controls.
5. Calendar availability and booking confirmation through a connected provider.
6. WhatsApp Business and email provider credentials, webhook signature checks, opt-in and opt-out handling.
7. Google/Meta account connections and campaign preview/approval; paid spend remains disabled until an authorised owner approves a specific budget.
8. iKhokha payment initiation, webhook verification, reconciliation and refund handling; no payment status may be inferred from a browser redirect.
9. Data export, deletion, retention, consent evidence and audit across all linked services.
10. Backup/restore, load/security tests and independent public HTTPS acceptance on an approved execution host.

## Canonical integration events

Use versioned, tenant-scoped events. Each event includes `event_id`, `event_type`, `schema_version`, `occurred_at`, `entity_id`, `platform_id`, `workspace_id`, `correlation_id`, `idempotency_key` and a minimised payload.

Initial event vocabulary:

- `business.workspace.created.v1`
- `growth.audit.completed.v1`
- `growth.lead.captured.v1`
- `growth.lead.qualified.v1`
- `conversation.handoff.requested.v1`
- `booking.requested.v1`
- `booking.confirmed.v1`
- `sales.opportunity.created.v1`
- `sales.quote.issued.v1`
- `commerce.payment.confirmed.v1`
- `service.completed.v1`
- `customer.review.requested.v1`
- `marketing.campaign.approved.v1`
- `marketing.campaign.published.v1`

Events must be written to an outbox before dispatch. Consumers must be idempotent, retry with bounded backoff, dead-letter failures and expose reconciliation status. Never put secrets, payment credentials, full health records or unnecessary personal information in event payloads.

## AI receptionist operating policy

The assistant is a supervised business agent, not an unrestricted autonomous salesperson.

- It may answer only from owner-approved business information and clearly disclose uncertainty.
- It may collect only the minimum information needed to respond to the enquiry.
- It may classify intent, qualify a lead against approved criteria, offer available slots and request a callback.
- It may confirm a booking only after the booking system confirms it.
- It may issue no binding quote, discount, warranty, diagnosis or regulated recommendation unless the business has explicitly configured an approved rule and legal review.
- It must hand off complaints, emergencies, sensitive matters, uncertainty, requests for a human and high-value exceptions.
- It must honour consent, quiet hours, opt-outs and channel-specific messaging rules.
- Calls and transcripts require a clear lawful basis, notice, access controls and a retention schedule.
- Human review is required before sending unusual promises, public replies or commercial commitments.

## Privacy, safety and entity boundaries

- Enforce tenant isolation server-side; never trust client-side filters.
- Preserve separate legal-entity ownership and accounting. IZAKHONO is the parent/platform operator, not an excuse to merge customer records between ventures.
- Apply POPIA principles and applicable local rules: purpose limitation, minimisation, access/correction, retention limits, security safeguards and operator agreements.
- Health practices must not send patient records or clinical details to the general marketing/CRM layer. Use a separate compliant clinical system and only minimal, consented business enquiry metadata.
- Do not use children’s data for advertising audiences.
- Financial-services and other regulated offers require compliance review and approval gates.
- No scraped lists, spam, fake testimonials, fabricated ratings, dark patterns or covert behavioural tracking.

## Commercial packaging

- **Launch:** website/landing page, audit, consented lead capture and basic CRM pipeline.
- **Growth:** approved campaign operations, AI-assisted reception, booking workflows and sales follow-up.
- **Enterprise:** multi-branch workspaces, advanced permissions, integrations, reporting and service-level controls.

Separate subscription, setup/managed-service fees and media spend. Media spend is paid directly by the client or through an explicitly approved arrangement; it is never silently bundled or initiated by automation. Do not promise a fixed lead volume, revenue uplift or time-to-results.

## Delivery sequence and acceptance gates

### Phase 1 — Connect existing systems
Map existing Growth Engine lead capture to CRM intake/outbox and Marketing OS campaign identifiers. Add contract tests for tenant scope, idempotency, retries and audit. Do not introduce a second CRM.

**Accept when:** one synthetic lead traverses website form → Growth Engine → CRM contact/deal/activity → auditable status, with duplicate submission producing no duplicate deal or activity; a simulated CRM outage leaves the lead queued and an authorised due-retry call later delivers it without duplicate side effects.

### Phase 2 — Business workspace and vertical templates
Connect Business Studio onboarding to the existing CRM Factory workspace provisioning. Ship reusable templates for construction/home services, brick-and-mortar, steel/fabrication/mining, education and professional services. Keep health template data minimised and separate from clinical systems.

**Accept when:** a new workspace has isolated users, a branded conversion page, pipeline and owner-approved service catalogue.

### Phase 3 — Human-supervised receptionist
Implement provider-neutral web/WhatsApp/email/voice adapters one channel at a time. Start with web chat and callback/booking request; enable other channels only after provider access and compliance checks.

**Accept when:** consent, handoff, opt-out, failed-delivery retry, transcript policy and booking confirmation tests pass.

### Phase 4 — Commerce and reporting
Connect quotes and approved payment adapter; verify webhooks and reconciliation. Attribute campaign results to actual CRM opportunities and reconciled payments.

**Accept when:** a test payment can be reconciled to the right entity/workspace and reports distinguish leads, booked appointments, won deals and settled revenue.

### Phase 5 — Owned infrastructure release
Deploy through existing IZAKHONO HOST/APP FABRIC/NODE01 software identity, with the runtime host kept separate and replaceable. FORTRESS governs identity/access and audit; EDGE/TLS fronts private services. External services remain reversible adapters.

**Accept when:** owner-approved runtime passes security, isolation, backup/restore, health, independent HTTPS and end-to-end conversion tests. No DNS cutover, paid cloud provisioning or campaign spend occurs without separate authorisation.

## Implementation rule

First inspect and reuse the existing modules listed above. Add only missing integration contracts, adapters, tests and UI surfaces. Do not rename or replace NODE01, CRM, Marketing OS, Studio, Growth Engine or HOST foundations. Keep the work on a feature branch until CI and owner review pass.
