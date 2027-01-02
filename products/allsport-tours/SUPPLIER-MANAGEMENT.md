# ALLSPORT TOURS — Supplier Management and Partner Lifecycle

**State:** operating specification; supplier appointment and verification are not implied.

## Supplier record

A supplier profile must identify its legal entity, trading name, registration jurisdiction, service categories, primary and authorised contacts, website, operating territories, service coverage, preferred communication channel and internal relationship owner. Keep supplier legal identity separate from an individual contact.

Supported service categories include airlines, hotels, ticketing, sports hospitality, destination management companies, ground transport, cruise, private aviation, yacht charter, attractions, restaurants and other travel services.

## Lifecycle

`PROSPECT → CONTACTED → RESPONDED → DOCUMENTS_REQUESTED → UNDER_REVIEW → VERIFIED → APPROVED → ACTIVE → PERFORMANCE_MONITORING`

Controlled alternatives: `SUSPENDED`, `REJECTED`, `EXPIRED`.

A state change must record actor, previous state, new state, timestamp, reason and related evidence. Skipping a required state is prohibited. Suspension immediately blocks new package use until an authorised reviewer resolves the reason. Reinstatement requires a fresh review; it is not an automatic timer action.

### Meaning of each state

- **PROSPECT:** identified but not contacted or qualified.
- **CONTACTED:** first formal contact sent; no response or appointment assumed.
- **RESPONDED:** supplier has replied; commercial and compliance review is still outstanding.
- **DOCUMENTS_REQUESTED:** required legal, operational or insurance evidence requested.
- **UNDER_REVIEW:** documents and claimed authority are being checked.
- **VERIFIED:** identity and required evidence are accepted for a defined scope and validity period.
- **APPROVED:** owner-authorised commercial relationship with documented terms and permitted use.
- **ACTIVE:** approved supplier may be considered for relevant quotes and packages, subject to live availability.
- **PERFORMANCE_MONITORING:** active supplier subject to service, complaint, fulfilment and compliance review.
- **SUSPENDED:** temporarily blocked; reason and reinstatement conditions required.
- **REJECTED:** not accepted; reason and review history retained.
- **EXPIRED:** required evidence, approval or terms have lapsed; no new package use until renewed.

## Verification evidence

Evidence requirements depend on service category, jurisdiction and proposed scope. The reviewer checklist may include:

- legal entity registration and trading identity;
- tax/VAT details where applicable;
- operating licence or regulator registration;
- professional or trade accreditation where relevant;
- public liability, professional indemnity, aviation, marine or other category-appropriate insurance;
- safety, safeguarding and emergency procedures where relevant;
- authorised signatory and bank-account ownership evidence;
- service territory and subcontractor disclosures;
- privacy/data-processing terms where traveller information is handled;
- cancellation, disruption, refund and complaint procedures;
- written supplier agreement and dated commercial schedule.

Record issuer, issue date, expiry date, evidence hash, private object reference, review decision, reviewer and review timestamp. Evidence files belong in private encrypted IZAKHONO object storage. The database stores metadata and references only. Never expose evidence object keys to supplier users or public APIs.

An accepted document does not verify every service or territory. Approval must state the exact supplier entity, service category, territory, validity dates and restrictions. A self-declared partnership logo, email signature or website claim is not proof of appointment.

## Commercial terms

Capture each version with:
- currency and whether prices are gross, net or commissionable;
- commission percentage and eligible base;
- net rates, rebates and volume thresholds;
- minimum group size and capacity;
- quote and rate validity;
- blackout dates and availability rules;
- payment/deposit milestones;
- cancellation, amendment, refund and no-show terms;
- taxes, surcharges and mandatory fees;
- permitted marketing use and brand/IP conditions;
- booking, ticket issue, transfer and name-change rules;
- permitted referral, resale, transfer and package-inclusion rights;
- governing law, dispute route and authorised signatories.

Commercial terms require a written source and reviewer. Never infer ticket rights from a general agency relationship. Rights must be linked to the event, territory, ticket/hospitality category and validity period. Where no written right exists, the system must restrict use to the explicitly authorised referral path or exclude the ticket from the package.

## Quote and availability controls

Supplier quote requests are individually assigned to the supplier organisation and contain a deadline, requested service scope, date range, party size, currency, response conditions and non-sensitive itinerary requirements.

Supplier responses are versioned and must include:
- validity and response timestamp;
- itemised rates and currency;
- availability/capacity statement;
- taxes and mandatory extras;
- booking/payment deadlines;
- cancellation/refund terms;
- quote reference and authorised contact.

A response is not a confirmed reservation. Availability must be reconfirmed before customer acceptance and again at the supplier's required booking point. Do not display another supplier's quote, internal margin or customer identity documents in the supplier portal.

## Performance monitoring

Measure fulfilment accuracy, response time, rate accuracy, cancellations, disruption handling, customer complaints, safety incidents, refund timeliness, invoice accuracy and compliance/evidence currency. Keep factual incident records and allow a documented supplier response. Poor performance can trigger enhanced review, suspension or rejection.

## Approval boundaries

- Reviewers can accept or reject evidence within their delegated scope.
- Finance reviews commercial calculations and payment/settlement terms.
- Operations can manage contact and quote workflow.
- Only OWNER approval may authorise supplier appointment, non-standard financial commitments, exclusivity, minimum-volume guarantees or use of unverified ticket/resale rights.
- Supplier appointment never means that ALLSPORT TOURS is an official event agent unless the relevant organiser has explicitly appointed it in writing.

## Privacy and access

Supplier portal principals are scoped to one supplier organisation and assigned quote requests. They may update permitted profile fields and submit evidence/rates but cannot approve themselves, change their verification status, access internal notes, see other suppliers' rates, view customer passport/visa documents or change customer-facing package release state.

All sensitive reads and writes require server-side FORTRESS subject checks, tenant scope, audit events and short-lived object access. These policies must be tested at API level; UI hiding is insufficient.
