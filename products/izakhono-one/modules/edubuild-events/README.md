# IZAKHONO ONE — EDU-BUILD 2027 Events & Proposals Workspace

## Purpose

This is a separately permissioned workspace configuration for **EDU-BUILD INSTITUTE SHELTON CAMPUSES** to review its 2027 event proposals. It uses IZAKHONO ONE as the platform and IZAKHONO DOCFLOW as the human-approved document workflow engine.

**This is not an ownership transfer.** EDU-BUILD is independently owned by the user's wife. IZAKHONO is not its parent, subsidiary, owner, financial controller or automatic data recipient. The workspace must preserve independent legal ownership, governance, finances, customer records, contracts and approvals.

## Source assets

- `catalog.json` — eleven independently reviewable 2027 event proposal records.
- Canonical document workflow: `products/izakhono-docflow`.
- ONE access layer: `products/izakhono-one`.
- Workflow orchestration: IZAKHONO FLOW / FLOWIQ, only after its runtime and policy gates are verified.

## Workspace identity

- Workspace ID: `edubuild-shelton-campuses`
- Display name: `EDU-BUILD 2027 Events & Experiences`
- Display/legal entity label: `EDU-BUILD INSTITUTE SHELTON CAMPUSES` (confirm exact registered legal name before generating externally issued documents).
- Owner/approver: EDU-BUILD's authorised owner or delegate, to be explicitly provisioned.
- IZAKHONO workspace: separate `izakhono-africa` identity; never merge records.

## Required product behaviour

1. Display the eleven event proposals as separate records/cards.
2. Open each proposal independently with its concept, date, audience, event format, commercial model, cost headings, delivery plan, risks, success measures and recommendation.
3. Allow editing of dates, audience, format, pricing assumptions, venue, attendance targets, budgets, sponsor packages and delivery assumptions. All unconfirmed items remain visibly marked as proposed or to-be-quoted.
4. Support the decision states: `draft`, `review`, `approved_for_development`, `approved_for_delivery`, `revision_required`, `deferred`, `declined`, `cancelled`.
5. Keep the approver, timestamp, decision note and prior revisions in an append-only audit trail.
6. Generate a separate print-ready PDF for each proposal, with EDU-BUILD branding and an approval/sign-off page. PDFs must state that dates, prices, suppliers, venue and attendance assumptions are unconfirmed until approved.
7. Export only the selected proposal; optionally provide a portfolio index PDF separately.
8. No ticket sales, supplier bookings, sponsor commitments, public announcements, payments or event launch actions are triggered by proposal approval.
9. A separate delivery approval gate must require a costed budget, break-even calculation, supplier quotations, venue/capacity verification, safety/compliance checklist, cancellation/refund terms and cash-backed funding.
10. Keep event-level budgets and actuals as EDU-BUILD management data. Do not use IZAKHONO bank, accounting or customer records.

## Security and tenancy requirements

- Enforce workspace membership server-side; do not trust a browser-supplied `workspace_id` or `legal_entity`.
- EDU-BUILD users can access only EDU-BUILD workspace records; IZAKHONO users cannot see EDU-BUILD records by default.
- Use verified identity and explicit workspace-role grants. Do not use editable user metadata as an authorization source.
- Apply row-level security to all exposed database tables and test cross-tenant denial.
- Keep service-role keys and document-generation secrets server-side.
- Record reads of sensitive proposals, edits, exports, approvals and status changes in audit history.
- PDF files must be private by default, stored in an EDU-BUILD-scoped private object path, and served with short-lived authorised access.
- No email sending or signature execution is implied by PDF generation or approval.

## Financial guardrails

EDU-BUILD has separately disclosed a R124,000 Head Office balance being repaid as cash permits. The events workspace must show an event's cash exposure and approval status, but must not assume a repayment schedule or current cash availability. Each event must be costed independently. No event is to be funded from money required for core teaching, payroll, rent, utilities or existing obligations. No borrowing is assumed.

## Dates and calendar review

The dates in the catalog are planning suggestions only. Before public announcement, verify the official 2027 public-holiday and school calendar, venue availability and supplier availability. In particular, the proposed March summit falls near the Human Rights Day long weekend and should be reconsidered if it harms attendance.

## Implementation sequence

- Phase 1 — source/catalog: preserve the eleven proposal records in version control (this change).
- Phase 2 — DOCFLOW: add event-proposal document type, proposal metadata, revision history and print/PDF export.
- Phase 3 — ONE workspace: authenticated tenant switcher and EDU-BUILD-scoped Events & Proposals interface.
- Phase 4 — security: server-side tenant enforcement, RLS tests, audit and private PDF storage.
- Phase 5 — acceptance: owner review on mobile and desktop; verify each of the eleven PDFs; test that EDU-BUILD and IZAKHONO cannot cross-read records.
- Phase 6 — deployment: owned IZAKHONO NODE first; any external preview is reversible and not production authority. Do not mark live until NODE health, HTTPS, backups/restore and acceptance evidence pass.

## Current status

**Source/catalog scaffold only. Not deployed.** This addition does not create a live workspace, database migration, authenticated access, PDF files, public route or production service. Those require the subsequent implementation and verification phases.
