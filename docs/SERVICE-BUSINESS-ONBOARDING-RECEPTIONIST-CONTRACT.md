# Service-Business Onboarding and Supervised Receptionist Contract

**Status:** implementation contract and acceptance specification. This document is not evidence that the integrations, channels, AI runtime or public service are deployed.

**Parent capability:** IZAKHONO Growth Engine  
**Existing systems to compose:** Business Studio, Business Engine onboarding, CRM Factory, IZAKHONO CRM, AgentFlow, Booking v2, Marketing OS, Website Factory, HOST/Provisioner and FORTRESS.

## 1. Build decision

Extend the existing products. Do not create a second CRM, website builder, booking database, campaign manager or standalone receptionist SaaS.

The customer-facing service is a guided business-growth workspace. The control plane and canonical records remain in IZAKHONO-owned application logic and schemas. External hosting, model, messaging, calendar and payment providers are replaceable adapters.

Ukuthula Sales Solutions is a market-capability benchmark only. Do not reuse its identity, copy, artwork, customer claims, metrics or proprietary implementation. No benchmark result is an IZAKHONO performance claim.

## 2. Existing capability inventory

| Need | Existing implementation | Current evidence / limitation |
|---|---|---|
| Business setup and blueprint | `products/izakhono-business-studio` | Idea-to-business workflow and provisioning control plane exist; its README describes an MVP/prototype, not public production. |
| Business workspace onboarding | `izakhono-business-engine/app/api/onboarding` | Creates/reuses a Business Engine workspace and queues an onboarding job. Auth, ownership binding, duplicate/race behaviour and tenant isolation need verification before public exposure. |
| Commercial onboarding | `izakhono-business-engine/app/api/commercial/onboarding` | Calls a database RPC; owner identity and budget authorization require server-side verification. |
| CRM tenant provisioning | `apps/izakhono-crm-factory` | CRM workspace, membership roles, RLS and default pipeline provisioning are documented. CRM UI and the Business Studio-to-CRM link remain integration work. |
| Lead capture and retry | `products/izakhono-growth-engine` | Server-side lead queue, admin-only retry endpoint, bounded backoff and CRM idempotency are implemented. PR #901 is merged. Production persistence and trusted scheduler are not verified. |
| Receptionist workflow | `products/agentflow` | Browser workflow/demo supports guided service intake and industry packs. It is not proof of a connected LLM, live web-chat, WhatsApp, telephony or production agent runtime. |
| Booking | `products/izakhono-booking-v2` | API and schema support services, availability, idempotent booking requests, owner-gated confirmation, reminders and iKhokha-ready checkout. Live calendar/provider and payment credentials are not verified. |
| Website generation/publishing | Website Factory + Business Studio Provisioner | Blueprint/provisioning contracts exist. Public HOST runtime, DNS/TLS and site publishing still require evidence on an approved execution host. |
| Creative and campaign distribution | IZAKHONO Studio/CREATE + Marketing OS + IZAKHONO ADS | Keep content creation separate from distribution and spend approval. Paid spend remains disabled absent explicit owner approval. |

## 3. Canonical workspace contract

Create one workspace identity and reference it everywhere; never let each product invent its own tenant identifier.

Minimum immutable identity:
- `workspace_id`: canonical UUID minted by the authorized onboarding service.
- `legal_entity_id`: the actual contracting/legal entity; distinct from the workspace and from the IZAKHONO parent.
- `owner_user_id`: derived from authenticated server-side identity, never trusted from an unauthenticated request body.
- `business_name`, `business_email`, `country_code`, `timezone`, `primary_language`.
- `industry_template_id`, `template_version`, `service_catalog_version`.
- `created_at`, `created_by`, `status`, `consent_policy_version`.

Every child record and event must carry `workspace_id` and `legal_entity_id` where applicable. Authorization must be enforced server-side using verified membership and role; a client-supplied workspace or owner ID is a selector, not proof of access.

### Onboarding state machine

`DRAFT → IDENTITY_VERIFIED → WORKSPACE_PROVISIONED → CRM_LINKED → PROFILE_CONFIGURED → WEBSITE_DRAFT_READY → RECEPTIONIST_CONFIGURED → OWNER_ACCEPTED → ACTIVATION_ELIGIBLE`

- Failure states retain the last successful step and a recoverable reason.
- Retries are idempotent by a server-issued onboarding idempotency key.
- Do not mark a step complete merely because a job was queued.
- Website publication, external channel connection, payment enablement and campaign publication are separate approvals and health gates.
- Payment verification is required before any paid provisioning order, consistent with the Business Studio orchestrator.
- No automatic domain purchase, public DNS change, paid hosting, campaign spend or provider subscription.

### Provisioning sequence

1. Authenticate the owner and verify authority over the legal entity.
2. Validate and normalize the business profile; record consent and terms versions.
3. Create/reuse the Business Engine workspace using a unique idempotency key.
4. Provision CRM Factory workspace, owner membership and industry pipeline.
5. Persist the cross-product mapping in an integration registry; never infer IDs from names or email addresses.
6. Create an initial Growth Engine profile and lead-capture configuration.
7. Generate a website/landing-page draft from the approved business profile and template.
8. Prepare AgentFlow receptionist configuration in disabled/test mode.
9. Attach booking only when a business owner has configured services, timezone, availability and an authoritative calendar policy.
10. Present a single owner acceptance summary with all pending external dependencies.

## 4. Industry template contract

Templates configure questions, service catalogue fields, pipeline stages, response boundaries and booking defaults. Templates do not change tenant authorization or data retention rules.

| Template | Qualification fields | Receptionist boundary |
|---|---|---|
| Construction / home services | Service type, job location, scope, site access, urgency, photos only when needed, preferred visit window | No structural/safety diagnosis, fixed quote, warranty or site commitment. Emergency/safety issue → human escalation. |
| Brick-and-mortar retail | Store/branch, product/service category, stock enquiry, opening-hours question, collection/delivery preference | Stock/price claims only from current approved catalogue; never invent availability. |
| Steel fabrication / mining supply | Material/specification, drawing revision, dimensions/tolerances, quantity, certification requirement, delivery site and procurement contact | No engineering certification, compliance assurance, production promise or binding price without authorized review. |
| Education / training | Programme, intake, entry requirements, campus, preferred contact method | No guaranteed admission, accreditation claim or bursary promise unless verified in approved source data. |
| Professional services | Service category, broad matter type, urgency, jurisdiction/location, callback preference | No legal, tax, investment or other regulated advice; route regulated questions to an authorized professional. |
| Healthcare enquiry (restricted) | Clinic, service category, appointment preference and minimal callback details only | No diagnosis, triage, patient-record collection or clinical details in Growth Engine/marketing CRM. Use a separate compliant clinical system. |

## 5. Supervised receptionist contract

Start with a website text-chat and callback-request adapter. Add WhatsApp, email and voice separately only after provider access, webhook verification, consent, retention and operational acceptance are demonstrated.

### Allowed actions
- Answer factual questions from owner-approved, versioned business knowledge.
- Identify intent and ask only the minimum questions needed for the enquiry.
- Create a consented lead and attach source/campaign metadata.
- Prepare a structured job brief for human review.
- Offer booking choices from authoritative availability.
- Request a callback or transfer to a human.
- Create a CRM task or booking request using idempotent integration events.

### Prohibited without explicit business configuration and human authorization
- Binding quotes, discounts, guarantees, warranties, delivery dates or contract acceptance.
- Clinical diagnosis, legal/tax/investment advice or other regulated recommendations.
- Confirming a booking before the booking system confirms it.
- Claiming a product is in stock or a team is available without current source data.
- Publishing public replies or campaigns, spending money, or changing customer records outside the caller's authorized scope.

### Mandatory safety behaviour
- Identify itself as an automated assistant when interaction begins.
- Make a human option available throughout the conversation.
- Escalate complaints, emergencies, threats, sensitive matters, uncertainty, high-value exceptions and explicit human requests.
- Honour channel opt-in, opt-out, quiet hours, approved message templates and rate limits.
- Do not initiate unsolicited bulk outreach or scrape lead lists.
- Calls/transcripts require a lawful basis, notice, restricted access and a defined retention/deletion schedule.
- Store a minimal conversation summary in CRM; keep raw transcripts in a separately permissioned store only when necessary.
- Never send patient records, card data, identity documents or secrets into general-purpose model prompts or marketing CRM.

## 6. Provider-neutral interfaces and event envelope

Define interfaces before wiring providers. Provider-specific credentials remain server-side and are never committed to the repository or exposed to the browser.

Suggested adapter boundaries:
- `ReceptionChannelAdapter`: receive inbound message, send approved reply, verify webhook, report delivery receipt.
- `KnowledgeSourceAdapter`: return approved content with source ID, version, freshness and permitted audience.
- `HumanHandoffAdapter`: create an owner/team callback or transfer request and record acknowledgement.
- `AvailabilityAdapter`: read authoritative availability and return a provider-confirmed reservation result.
- `WorkspaceProvisioningAdapter`: create/reconcile Business Engine and CRM Factory workspace mappings.
- `LeadSinkAdapter`: idempotently deliver a lead to Growth Engine/CRM.

Every event uses:
`event_id, event_type, schema_version, occurred_at, workspace_id, legal_entity_id, correlation_id, idempotency_key, actor_type, actor_id, payload`.

Initial events:
- `workspace.provisioning.requested.v1`
- `workspace.provisioning.completed.v1`
- `workspace.crm.linked.v1`
- `website.draft.generated.v1`
- `reception.conversation.started.v1`
- `reception.lead.captured.v1`
- `reception.handoff.requested.v1`
- `reception.handoff.acknowledged.v1`
- `booking.requested.v1`
- `booking.confirmed.v1`
- `customer.consent.updated.v1`
- `customer.optout.recorded.v1`

Write to an outbox before dispatch. Consumers must be idempotent, bounded-retry, dead-letter and reconcile. Events carry references and minimized data, not secrets, full transcripts or regulated records.

## 7. Security, privacy and operational controls

- Enforce workspace membership and legal-entity scope at every server-side read/write and every background job.
- Verify webhook signatures, timestamps and replay protection before processing provider callbacks.
- Separate owner, admin, manager, agent and read-only roles; least privilege by default.
- Audit owner changes, exports, deletion, channel connections, knowledge publication, campaign approvals and payment state transitions.
- Keep raw secrets in the approved secret store; never log tokens, authorization headers or full payment payloads.
- Implement data export, correction and deletion workflows; retention must be configurable per record class and lawful purpose.
- POPIA-aligned notices, operator agreements, purpose limitation, minimization and safeguards are launch requirements.
- Health and other sensitive categories remain outside the general marketing CRM.
- FORTRESS must own or govern authentication policy, access review, anomaly signals and audit integration; do not bypass existing FORTRESS controls.

## 8. Commercial and campaign guardrails

- Setup/subscription/managed-service fees are separate from media spend.
- iKhokha remains the preferred payment route only where server-side credentials, webhook signature verification, reconciliation and refunds are verified.
- A browser redirect is never proof of payment.
- Google/Meta campaigns remain draft/preview until an authorized owner approves the exact creative, destination, audience and budget.
- Organic distribution can be prepared as drafts; no automated spam or misleading claims.
- Do not reuse Ukuthula's stated ratings, revenue, lead volumes or conversion statistics as IZAKHONO results.
- Report observed leads, qualified leads, booked appointments, won opportunities and settled revenue separately.

## 9. Delivery waves and acceptance tests

### Wave A — workspace identity and onboarding hardening
- Inspect auth/session middleware, SQL/RLS policies, uniqueness constraints and service-role boundaries.
- Bind owner identity from the authenticated principal; reject body-only owner identity.
- Add idempotent provisioning and a durable cross-product workspace mapping.
- Add compensation/reconciliation for partial Business Engine ↔ CRM Factory provisioning.

**Accept:** duplicate submissions return the same workspace; unauthorized callers cannot create, enumerate or mutate another workspace; failed CRM provisioning is visible and safely retryable; all cross-product IDs reconcile.

### Wave B — receptionist simulation and web-chat MVP
- Build the adapter contract and deterministic fake adapter first.
- Use only approved knowledge; return cited source IDs internally for audit.
- Persist consent, conversation state, handoff request and delivery status.
- No external model or messaging provider is required for deterministic contract tests.

**Accept:** test conversation captures a lead once, produces a bounded summary, requests human handoff on uncertainty, honors opt-out, and cannot confirm an unverified booking or issue an unapproved quote.

### Wave C — booking and channel adapters
- Link Booking v2 through the workspace mapping.
- Enable web chat first; add WhatsApp/email/voice individually after credentials, signed webhook, opt-in/opt-out and retention tests.
- Keep each channel disabled until its own acceptance evidence exists.

**Accept:** duplicate webhook/message replay creates no duplicate lead or booking; booking confirmation is authoritative; provider outage leaves a recoverable queued event.

### Wave D — website, analytics and owner release
- Generate a preview site from the approved profile; publish only through the verified HOST/Provisioner path.
- Connect Marketing OS attribution to Growth Engine and CRM opportunities.
- Add owner dashboard for onboarding state, leads, handoffs, bookings and verified outcomes.

**Accept:** public website has independent HTTPS/DNS evidence; end-to-end synthetic lead reaches CRM; backup/restore and tenant-isolation tests pass; no spend or public campaign occurs without owner approval.

## 10. Immediate engineering order

1. Review the Business Engine onboarding routes and database policies; close authentication/ownership gaps before public exposure.
2. Inspect CRM Factory provisioning SQL and expose a server-only, idempotent provisioning adapter.
3. Add a durable workspace mapping and reconciliation tests.
4. Add deterministic receptionist contracts and test harness to AgentFlow/Growth Engine; no live model/channel yet.
5. Integrate Booking v2 using authoritative business/service mapping.
6. Add owner acceptance UI and release evidence.

**Release truth:** PR #901's CRM retry delivery is merged and its eight GitHub Actions workflows passed on its head commit. This does not prove production persistence, a trusted scheduler, CRM production connectivity, public chat, WhatsApp/voice, booking-provider connectivity or a live deployment. No external scheduler, paid service, campaign spend, DNS cutover or production activation is authorized by this document.
