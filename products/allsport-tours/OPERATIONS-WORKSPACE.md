# ALLSPORT TOURS — Operations Workspace

**State:** workflow and control specification; no authenticated workspace or live API is claimed.

## Purpose

The operations workspace is the internal control centre for researching, qualifying, costing, approving and fulfilling travel journeys. It must make the status of every commercial commitment visible and prevent staff from treating an enquiry, supplier response, indicative rate or expression of interest as a confirmed booking.

## Workspace navigation

1. **Command dashboard** — work queues, overdue actions, upcoming departures, evidence expiries, quote deadlines, unresolved incidents and approval requests.
2. **Events and destinations** — event source, organiser, venue, dates, destination, source-check date, verification status and publication status.
3. **Supplier management** — prospect pipeline, contacts, territories, credentials, insurance, licences, written commercial terms, rights and performance.
4. **Package studio** — itinerary versions, supplier components, quote references, inclusions, exclusions and release-gate evidence.
5. **Commercial desk** — itemised costs, taxes, fees, FX snapshot, payment costs, contingency, margin and approval history.
6. **Enquiry and quote pipeline** — owner assignment, qualification, supplier research, quote versions, customer response and expiry.
7. **Group travel** — organiser, members, invitation status, contribution ledger and supplier payment milestones.
8. **Booking fulfilment** — confirmed supplier references, traveller information checklist, ticket/hotel/transport status and pre-departure checks.
9. **Visa support** — administrative checklist, source links, review dates and outstanding traveller actions; never a promise of visa approval.
10. **Traveller safety** — destination emergency information, insurance assistance, incident severity, escalation owner and resolution log.
11. **Compliance and audit** — access reviews, consent, policy versions, approvals, data access, refunds and reconciliation exceptions.
12. **Luxury Operations Centre** — separate controlled workflow for cruise, private aviation, yacht charter, VIP hospitality and bespoke ground services.

## Role boundaries

- OWNER: final commercial, supplier appointment and package-release authority.
- OPERATIONS_ADMIN: workflow administration and assignment; cannot override owner-only commercial gates.
- TRAVEL_CONSULTANT: enquiries, supplier research and customer proposals.
- SUPPLIER_REVIEWER: evidence, licences, insurance and ticket-rights review.
- FINANCE: costing, margin, payment reconciliation and refund review.
- CUSTOMER_SUPPORT: customer communications and support cases.
- SAFETY_OFFICER: traveller safety and incident escalation.
- CONTENT_EDITOR: approved public information only.
- SUPPLIER_USER: own organisation, own submitted evidence and explicitly assigned quote requests only.
- CUSTOMER and GROUP_ORGANISER: only their own records and consented group information.

FORTRESS authenticates the principal. Every API action must also check the application role, organisation/record scope and permitted action on the server. Hiding a screen control is not authorization. No production access policy is considered complete until the FORTRESS integration and negative access tests pass.

## Operating sequence

### A. New enquiry

1. Validate consent, privacy notice version and contact details.
2. Create a non-binding enquiry reference.
3. Assign a consultant and record qualification questions.
4. Verify event and destination facts against authoritative sources.
5. Identify potential suppliers and written ticket/hospitality rights.
6. Record supplier responses and quote validity.
7. Prepare a versioned, itemised customer quote.
8. Obtain internal approvals before issuing.
9. Record acceptance and terms version before any booking workflow begins.

An enquiry never reserves inventory or authorises supplier spending.

### B. Supplier-to-package process

1. Select only suppliers whose verification and commercial status covers the relevant service, territory and travel dates.
2. Obtain dated availability and rates for each component.
3. Confirm ticket source and written referral/resale/transfer/package-inclusion authority as applicable.
4. Record visa feasibility, insurance, customer terms, full cost and payment/refund readiness.
5. Keep the package in INTEREST_ONLY or READY_FOR_APPROVAL until every required release gate is evidenced.
6. Require owner approval for BOOKABLE.
7. Re-check expiring evidence, availability and quote validity before customer acceptance.

### C. Commercial control

Each quote version must preserve:
- supplier costs by component and currency;
- taxes, fees and non-commissionable charges;
- timestamped FX source/rate and buffer;
- payment processing cost;
- contingency and cancellation exposure;
- customer total, gross contribution and gross-margin percentage;
- quote validity, assumptions and exclusions;
- preparer, reviewer and approval timestamps.

Use decimal-safe arithmetic and ISO currency codes. Never silently overwrite an issued quote. Customer instalments are booking/group liabilities and must be reconciled to supplier milestones; they are not general working capital.

The previously discussed collection margin bands are planning hypotheses, not approved policy. A configurable owner-approved margin floor and documented override are required before live quoting.

## Queue and alert rules

- Supplier evidence expiring within 60, 30, 14 and 7 days.
- Supplier evidence expired or rejected.
- Ticket rights outside their territory, event or validity window.
- Supplier rate/quote expiring before customer decision.
- Package component availability not reconfirmed.
- Customer quote nearing expiry.
- Group contribution shortfall against a supplier milestone.
- Payment webhook or settlement mismatch.
- Traveller document checklist incomplete before internal departure readiness review.
- Safety incident awaiting acknowledgement or escalation.

Alerts must be idempotent, assigned and auditable. Do not expose passport or payment data in notifications.

## Release and commitment safeguards

The workspace must not:
- mark a supplier verified based only on self-declaration;
- treat a supplier's indicative rate as a confirmed reservation;
- imply ticket resale or transfer rights without written authority;
- send a customer quote with unapproved costs or terms;
- publish a package as bookable before all ten release gates pass;
- initiate payments before iKhokha acceptance testing;
- commit deposits, minimum volumes, exclusivity, inventory purchases or supplier guarantees without owner approval;
- imply that a visa, event ticket or supplier service is guaranteed when it is not.

## Acceptance criteria before a live workspace

- FORTRESS-authenticated sessions and server-side least-privilege checks.
- Negative tests proving cross-supplier and cross-customer access is denied.
- Append-only audit controls for approvals, commercial terms, evidence decisions and document access.
- PostgreSQL migrations applied through the IZAKHONO migration runner with backup and restore evidence.
- Responsive phone-first workflows and accessibility checks.
- Idempotent notifications and quote-request processing.
- Operational monitoring, incident response and recovery acceptance.
- Owner-reviewed legal terms and company/travel-business readiness.

Until those checks are evidenced, this document is a build specification, not a live operating system.
