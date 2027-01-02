# ALLSPORT TOURS — Customer Workspace

**State:** workflow specification and data design; no customer login, portal or live API is claimed.

## Customer experience

The customer workspace is the private place where a traveller can follow an enquiry, compare a versioned proposal, confirm their own trip details and prepare for departure. It must be usable on a phone, accessible, low-bandwidth friendly and private by default.

### Customer areas

- **My journeys:** enquiries, proposals, quote versions, booking status and itinerary.
- **My travellers:** traveller profiles, trip-specific participants and authorised contact details.
- **Documents and readiness:** secure checklist for passport, visa, insurance, consent and other required documents. Files are uploaded only through a protected private-object workflow; no passport uploads through public enquiry forms.
- **My group:** invitations, organiser, member status, contribution schedule and personal ledger entries where the customer is authorised to see them.
- **Payments and receipts:** display only verified iKhokha transaction outcomes and approved schedules after payment integration passes acceptance. A planned instalment is not a payment; a pending transaction is not a receipt.
- **Support:** customer-visible messages, requests, trip notices and escalation details.
- **Safety:** confirmed itinerary emergency information, insurer assistance details and emergency contacts once verified for the trip.
- **Preferences and privacy:** contact preferences, consent records, privacy notice, data correction and lawful retention/deletion requests.

## Customer identity and access

FORTRESS owns authentication, MFA, session security and credentials. The application maps the authenticated FORTRESS subject to an ALLSPORT principal. Customer principals may read and change only permitted fields on their own profile and trip records.

A group organiser does not automatically gain access to every member's passport, visa, date of birth, accessibility notes or emergency contact. Group-level visibility is limited to membership, shared itinerary details and contribution information necessary for the stated group purpose. Each member's sensitive traveller records remain private unless explicit, recorded authorisation and a legitimate operational need permit access.

All protected reads and writes require server-side identity, role, relationship and record-scope checks. Customer portal access must not depend on client-side filtering or hidden controls.

## Enquiry, quote and booking journey

1. Public enquiry is non-binding and records the privacy notice version and required consent.
2. Customer receives an enquiry reference; no inventory is held.
3. Consultant qualifies the request and researches verified suppliers.
4. Customer receives an immutable, versioned proposal with currency, validity, inclusions, exclusions, assumptions and cancellation terms.
5. Customer acceptance records the exact quote and customer-terms versions.
6. A booking record is created only after the release gates and applicable supplier confirmations pass.
7. Payment collection remains unavailable until the iKhokha merchant/API/webhook/refund/reconciliation/security path is verified.
8. After confirmation, the workspace displays fulfilment tasks, traveller readiness and verified trip notices.

A customer clicking "accept" cannot bypass supplier authority, owner release approval or payment controls.

## Traveller documents

- Keep document bytes in encrypted private IZAKHONO object storage; PostgreSQL stores references, hashes, expiry and access metadata only.
- Never cache passport or identity documents in service-worker caches, analytics or public URLs.
- Use short-lived, scoped access; log each document view/download.
- Collect only documents required for the specific journey and purpose.
- Record consent, retention deadline and deletion/legal-hold status.
- Do not ask customers to send passport details through email, WhatsApp or a public enquiry form.
- Visa support is administrative checklist assistance, not legal advice or a promise of visa approval.

## Customer support and safety

Support cases have a customer-visible thread and, where needed, a separately restricted internal note. Customers must never see internal margin, supplier disputes, risk scoring or another customer's case. Traveller safety incidents are handled in the restricted Safety Desk, with only necessary status and instructions surfaced to the customer.

Urgent safety cases must identify severity, acknowledgement owner, escalation path, event history and closure review. Emergency contacts and destination-specific guidance must be verified before departure; no generic placeholder is to be presented as confirmed local information.

## Acceptance before activation

- FORTRESS login, MFA for privileged operations and secure session lifecycle.
- Negative tests for cross-customer, cross-booking and unauthorised organiser access.
- Consent capture, withdrawal, notice-version history and retention/deletion handling.
- Private encrypted document upload/download with access audit and no public object paths.
- Immutable quote and terms snapshots.
- Support visibility separation and safety escalation tests.
- Mobile accessibility and low-bandwidth acceptance.
- iKhokha integration and reconciliation acceptance before any payment controls appear.
- Production database migration, backup/restore and operational security evidence.

Until these conditions pass, this remains a specification and schema foundation, not a customer portal.
