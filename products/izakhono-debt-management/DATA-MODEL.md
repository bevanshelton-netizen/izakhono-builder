# IZAKHONO DEBT OS — logical data model

This is a logical schema specification, not a production database migration. All identifiers are opaque UUIDs. Use synthetic fixtures only until legal, privacy and security release gates are approved.

## Core entities
- `organisations`: creditor client and tenant boundary; legal name, registration reference, contact and status.
- `users`: authenticated staff identities; organisation scope, role, MFA state and lifecycle status.
- `mandates`: creditor instruction, signed-document reference, scope, effective dates, approval state and expiry.
- `accounts`: creditor-side account reference, debtor reference token, original creditor, currency, principal, verified balance and review status.
- `account_documents`: evidence metadata, immutable object reference, hash, uploader, timestamp and access classification.
- `ledger_entries`: append-only charges, credits, payments, reversals and adjustments with source reference and authorisation.
- `cases`: workflow state, assigned reviewer, priority, next action and hold reason.
- `communications`: channel, template version, recipient validation, send status, delivery evidence and actor.
- `disputes`: category, received date, description classification, owner, resolution and contact-hold state.
- `prescription_reviews`: last relevant event, review date, reviewer, legal opinion reference and decision; no automatic legal conclusion.
- `payment_receipts`: provider reference, amount, date, reconciliation state and matched ledger entry; never store card credentials.
- `arrangements`: proposed/accepted payment plan, creditor authority reference, dates and status.
- `complaints`: channel, category, severity, investigator, response deadlines and outcome.
- `audit_events`: append-only actor/action/object/time/reason/result records.
- `retention_jobs`: category, retention rule, legal hold and deletion evidence.

## Required tenant and access rules
- Every creditor-owned record is scoped to an organisation ID.
- Internal roles: owner, compliance officer, supervisor, collector, finance/reconciliation, read-only auditor.
- Creditor roles: administrator, account manager, finance viewer.
- Debtor portal identities can access only accounts proven to belong to them after identity verification.
- Cross-tenant reads/writes are denied by default and covered by automated tests.
- Privileged access, exports, overrides and status transitions are audited.
- Disputed, prescribed/uncertain, wrong-party, deceased-estate, insolvency and vulnerable-person cases can be placed on hard hold.
- No workflow can bypass a required mandate, registration, review or authorisation gate.
