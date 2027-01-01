# ALLSPORT TOURS — Product and Delivery Specification

**Brand:** ALLSPORT TOURS  
**Tagline:** MORE THAN THE MATCH.  
**Operating origin:** South Africa  
**Scope:** Global, multi-sport travel and hospitality  
**Product owner:** ALLSPORT TOURS  
**Delivery principle:** IZAKHONO-owned infrastructure first; phone-first; privacy by design; no paid external platform dependency.

## 1. Product promise

The match is the centrepiece. The city is part of the experience. The journey is the product.

ALLSPORT TOURS serves individuals, couples, families, friends, supporter clubs, schools, universities, academies, teams, corporates, sponsors and premium travellers. It supports football, rugby, cricket, tennis, motorsport, athletics, swimming, basketball, netball, golf, hockey, cycling, volleyball and combat sports, with new sports added through controlled catalogue data rather than code changes.

Five collections define the service level, not the richness of the experience:

- **DISCOVERY:** accessible group travel, economy transport, shared or value accommodation and public-transport/group-transfer options.
- **COMFORT:** quality accommodation, convenient transport, organised transfers and good event seating.
- **PREMIUM:** upgraded accommodation, premium seating, curated experiences and personalised support.
- **LUXURY:** five-star accommodation, VIP hospitality, cruises, private transfers and elevated concierge.
- **BESPOKE:** individually designed journeys using private aviation, chartered airliners, superyachts, private residences and dedicated concierge where lawful and commercially available.

Every collection combines sport, destination, local culture, people, lifestyle and practical traveller support. Higher collections add comfort, access, privacy and convenience; they do not remove the city experience from lower collections.

## 2. Platform surfaces

### Public experience
- Brand home, company story, contact and service explanation.
- Global sport and event discovery with sport, country, city, date and season filters.
- Destination pages and city-experience discovery.
- Collection comparison and package detail pages.
- Itinerary previews, inclusions, exclusions and transparent indicative pricing.
- Group travel and GroupPay explanation.
- Interest-only enquiry and group-interest registration.
- FAQs, traveller preparation, privacy notice, terms and cancellation/refund policy.
- Clear distinction between indicative, interest-only, quote-ready and bookable inventory.

### Customer workspace
- Account, traveller profiles and trip preferences.
- Enquiries, quotes, itinerary versions and booking status.
- Traveller document checklist and secure document workflow.
- Group member invitations, contribution ledger and payment schedule.
- Support requests, trip notices and emergency contacts.
- Post-trip feedback and incident reporting.

### Operations workspace
- Role-based dashboard and approval queue.
- Global sporting-event and destination directory.
- Supplier CRM, evidence review and expiry monitoring.
- Package and itinerary builder.
- Supplier quote comparison and availability records.
- Commercial costing, margin and foreign-exchange controls.
- Enquiry, quote, booking and fulfilment pipeline.
- Group management and contribution reconciliation.
- Visa-support case tracking (administrative support only; no promise of visa approval).
- Traveller safety and emergency desk.
- Compliance, audit, reporting and controlled content publishing.

### Supplier workspace
- Supplier organisation and authorised contact profiles.
- Categories, territories, service coverage and operating licences.
- Insurance, accreditation, safety and company-document evidence with expiry dates.
- Rates, currency, validity, blackout dates, capacity and booking conditions.
- Commission, net-rate, rebate, group thresholds and payment terms.
- Written ticketing, resale, transfer and package-inclusion permissions.
- Quote responses, invoice references, service delivery and incident history.

### Luxury Operations Centre
- Cruise and cabin enquiries.
- Private aviation and charter enquiries.
- Yacht and vessel charter enquiries.
- VIP hospitality and premium event access.
- Luxury ground transport and private residences.
- Operator verification, quote comparison, deposits, milestones, cancellation exposure and owner approvals.

## 3. Core domain model

Use PostgreSQL with explicit tenant and ownership boundaries. Core records:

- users, roles, permissions, sessions, consent_records
- traveller_profiles, traveller_documents, emergency_contacts
- sports, competitions, events, venues, destinations, countries, cities
- suppliers, supplier_contacts, supplier_categories, supplier_territories
- supplier_evidence, supplier_rate_cards, supplier_availability, supplier_terms
- ticket_rights, ticket_inventory_references, supplier_quotes
- packages, package_versions, package_components, itineraries, itinerary_stops
- cost_items, currencies, fx_snapshots, quote_versions, margin_approvals
- enquiries, customer_quotes, bookings, booking_components, fulfilment_tasks
- groups, group_members, contribution_ledger, payment_schedules, payment_transactions
- visa_cases, visa_checklist_items, support_cases, incidents, emergency_actions
- reviews, audit_events, notifications, content_pages, policy_versions

All commercially material records must carry stable IDs, timestamps, actor identity, status and an auditable change history. Monetary values must use decimal-safe storage with explicit ISO currency codes. Never use floating-point arithmetic for financial calculations.

## 4. Controlled lifecycles

### Supplier lifecycle
PROSPECT → CONTACTED → RESPONDED → DOCUMENTS_REQUESTED → UNDER_REVIEW → VERIFIED → APPROVED → ACTIVE → PERFORMANCE_MONITORING.

Alternative terminal/control states: SUSPENDED, REJECTED, EXPIRED. A supplier's self-declared claims are not verification. Approval requires recorded evidence, reviewer, scope, territory and expiry/renewal date.

### Package lifecycle
DRAFT → SUPPLIER_QUOTING → VISA_FEASIBILITY → INTEREST_ONLY → READY_FOR_APPROVAL → BOOKABLE → CLOSED.

A package remains non-bookable unless every required gate is evidenced:
1. event and ticket source verified;
2. written ticket authority and resale/transfer/inclusion rights verified where relevant;
3. supplier availability and rates valid for the travel dates;
4. flights, accommodation, transfers and experiences confirmed or explicitly described as quote-dependent;
5. visa feasibility and passport/entry requirements checked against authoritative sources at quote time;
6. travel insurance and assistance arrangements disclosed;
7. full costing, taxes, fees, FX exposure, payment charges and margin approved;
8. cancellation, refund, supplier-failure and customer terms published;
9. payment collection, reconciliation and refund route tested;
10. owner approval recorded.

### Enquiry and booking lifecycle
NEW → QUALIFYING → SUPPLIER_RESEARCH → QUOTING → QUOTE_ISSUED → CUSTOMER_ACCEPTED → PAYMENT_PENDING → BOOKING_CONFIRMED → PRE_TRAVEL → IN_TRAVEL → COMPLETED.

Controlled alternatives: DECLINED, EXPIRED, CANCELLED, REFUND_PENDING, REFUNDED, DISPUTED. A customer enquiry or expression of interest is not a booking and creates no supplier commitment.

## 5. Commercial and payment controls

- Quote every package from itemised supplier costs, taxes, fees, FX assumptions, payment costs, contingency and target contribution.
- Display customer-facing inclusions, exclusions, currency, quote validity and assumptions.
- Proposed gross-margin bands are planning hypotheses only, not approved prices: Discovery 12–18%, Comfort 18–22%, Premium 22–28%, Luxury 25–32%, Bespoke 30–40%. Owner approval is required before these become policy.
- Flag any quote below the approved floor; require an explicit authorised override with reason.
- Support full payment, deposit plus balance, weekly/monthly instalments and group contributions only where the underlying supplier deadlines and applicable law permit.
- Customer instalments are liabilities against the customer's trip, not unrestricted working capital. Ledger them per booking/group and reconcile to supplier milestones.
- iKhokha is the preferred and only initial payment integration. Keep payment initiation disabled until merchant eligibility, credentials, API/webhook verification, refunds, settlement reconciliation and security acceptance are complete.
- Do not activate Stripe, PayFast, Paystack, BNPL or stored-value/credit functionality by default.
- Never store raw card numbers, CVV or payment credentials. Use provider-hosted/tokenised flows and server-side secrets.
- No supplier deposits, minimum-volume guarantees, exclusivity, inventory purchases or consequential commitments without separate owner approval.

## 6. Roles and access

Minimum roles: OWNER, OPERATIONS_ADMIN, TRAVEL_CONSULTANT, SUPPLIER_REVIEWER, FINANCE, CUSTOMER_SUPPORT, SAFETY_OFFICER, CONTENT_EDITOR, SUPPLIER_USER, CUSTOMER, GROUP_ORGANISER.

Apply least privilege, explicit tenant scoping, server-side authorization on every protected action, MFA for privileged accounts, secure session rotation, rate limits and immutable audit events for approvals, money movement, permission changes, document access and supplier/ticket-rights decisions. Customer and supplier portals must not expose internal margin, other customers' data or private supplier credentials.

## 7. Privacy, security and traveller safety

- Private by default; collect only information needed for the stated travel purpose.
- Encrypt sensitive traveller documents in transit and at rest; keep encryption keys outside the database and source control.
- Use short-lived, scoped document access; record every view/download.
- Provide consent, purpose, retention and deletion workflows aligned with applicable South African POPIA requirements and relevant destination/privacy laws.
- Separate passport/visa documents from ordinary CRM notes.
- Never expose passport numbers, identity numbers, payment tokens or emergency contact details in logs, analytics or public pages.
- Establish breach response, incident escalation, backup/restore and access-review procedures.
- Visa support is administrative guidance and checklist management, not legal representation or a guarantee of approval.
- Traveller safety content must include local emergency numbers, consular contacts, insurance assistance and escalation paths, verified for each itinerary before travel.

## 8. IZAKHONO architecture requirements

- Register ALLSPORT TOURS as an application/product in IZAKHONO Builder using native templates and the native build pipeline.
- Use IZAKHONO-owned HOST/runtime, PostgreSQL, object storage (MinIO-compatible), Valkey where needed, owned DNS/edge and FORTRESS/GUARDIAN controls.
- NODE01 remains a stable logical software/runtime identity. Never treat it as a physical or virtual machine.
- Keep GitHub as an optional source mirror/export, not the authoritative repository.
- Do not make Vercel, external Hercules, Supabase or another paid SaaS a production dependency.
- Isolate public website, customer workspace, supplier workspace and operations APIs through explicit route and authorization boundaries.
- Use background jobs for notifications, supplier follow-ups, expiry reminders and reconciliation; all jobs must be idempotent and auditable.
- Provide health checks, structured redacted logs, metrics, versioned migrations, backup manifests and tested restore procedures.
- Build PWA support with offline-safe read-only itinerary essentials; never cache passport/identity documents or payment data in service-worker caches.
- Progressive enhancement and responsive layouts must work on current mobile browsers and low-bandwidth connections.

## 9. Integrations

Integrations are adapters behind server-side interfaces and remain disabled until credentials, legal authority and acceptance tests exist.

- iKhokha: payment initiation, verified webhook, refund, settlement and reconciliation.
- Email/SMS/WhatsApp: consent-aware transactional communication with delivery audit.
- Flight/hotel/ticket suppliers: quote/availability APIs or documented manual workflows; no scraping or unlicensed redistribution.
- FX and travel-advisory sources: timestamp, source and quote-time snapshot.
- Identity/document services: optional, minimised and consent-based.

## 10. Delivery phases and acceptance

### Phase 0 — foundation
Application registration, design system, database migrations, identity/access, audit, environments, secrets, backup and health checks.

### Phase 1 — no-cost launch surface
Responsive public website, sport/event/destination directory, collection pages, interest-only enquiry, contact and policy pages. No checkout and no unsupported bookable inventory.

### Phase 2 — operations MVP
Supplier CRM, evidence review, package builder, itinerary builder, cost sheet, margin gate, quote pipeline and owner approvals.

### Phase 3 — customer and group workspace
Customer accounts, traveller checklists, group organiser tools, contribution ledger and payment schedule display. Payment collection remains disabled until provider acceptance.

### Phase 4 — supplier portal and integrations
Supplier self-service, quote responses, document expiry, authorised integrations and iKhokha acceptance.

### Phase 5 — full operations
Booking fulfilment, safety desk, visa case tracking, emergency workflows, luxury operations and post-trip feedback.

Acceptance requires automated tests for authentication, authorization, tenant isolation, supplier approval, ticket-rights gate, package bookability gate, financial calculations, idempotent payment webhooks, refunds, document privacy, audit completeness, mobile usability, accessibility, backup restoration and end-to-end booking simulation.

## 11. Commercial and legal launch guardrails

- Company registration is pending; do not represent the business as registered until evidence is supplied.
- Do not claim IATA, ASATA, SATSA, airline, event-organiser or supplier accreditation/appointment unless granted in writing and current.
- Free directory registration and non-binding supplier discussions are not accreditation or ticket authority.
- No customer funds or bookings until required legal registration, consumer terms, supplier contracts, insurance/financial protection, payment rails and operational capability are verified.
- No guaranteed event tickets, visas, flights, hotel inventory or supplier rates without written confirmation.
- Do not publish supplier logos, partner status or endorsements without permission.
- The first commercial strategy is cashflow-first: use free worldwide supplier/advisor directories and no-cost recognition routes where eligible; defer paid memberships until revenue supports them.

## 12. Launch status vocabulary

Use only these evidence-backed statuses:
- PLANNED — scope approved, no implementation evidence.
- BUILT — source and build artifact exist.
- TESTED — named tests passed on a recorded build.
- STAGED — deployed to a controlled non-public environment and smoke-tested.
- LIVE — public route, DNS, TLS, monitoring and end-to-end acceptance verified.
- BLOCKED — a named dependency or evidence gate prevents progression.

Never infer LIVE from a repository commit, build success or an available URL alone.
