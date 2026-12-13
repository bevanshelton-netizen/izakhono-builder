# IZAKHONO VIBE 20.0 — Creator Economy Integration Contract

**Status:** implementation contract / not a live payment or payout service  
**Commercial direction:** 90% creator/rightsholder / 10% IZAKHONO  
**Primary principle:** integrate existing IZAKHONO-owned creator, rights, revenue, ledger and settlement capabilities. Do not create a second royalty ledger inside VIBE.

## 1. Existing owned capabilities to reuse

The repository already contains the following foundations. They are the intended integration points, subject to code-level and runtime verification:

| Capability | Existing product | VIBE responsibility |
|---|---|---|
| Cross-platform creator identity and lifecycle | `products/creator-os` | Reference the Creator Passport and lifecycle; do not create a parallel creator identity. |
| Ownership, rights splits, contributor clearance and disputes | `products/izakhono-artist-protect` | Require cleared ownership/rights state before monetisation; retain evidence and freeze only disputed shares. |
| Commercial offers, statements and creator/platform allocation defaults | `products/izakhono-revenue` | Use the existing 90/10 default and approved written overrides. |
| Double-entry financial records | `products/izakhono-ledger` | Record balanced, entity-scoped postings; no second VIBE-specific general ledger. |
| Obligation classification, reserves and available-cash gate | `products/izakhono-clearset` | Reconcile and classify obligations before any creator balance is labelled available or released. |
| Payment-provider truth | IZAKHONO PAY / approved provider adapter | Treat verified provider settlement and reversals as the external cash source of truth. |

VIBE owns the creator-facing experience, content attribution, monetisation eligibility view and statements presentation. Shared infrastructure owns canonical identity, rights state, financial posting and settlement evidence.

## 2. Revenue policy

For each eligible earning event, calculate:

1. **Gross receipts:** money actually received and attributable to the creator earning, not merely a displayed order, view count, estimate or invoice.
2. **Permitted direct deductions:** separately itemised refunds, chargebacks, actual payment-processing fees, taxes legally collected/remitted and mandatory third-party rights/licensing costs directly attributable to that earning, where the published terms and applicable law permit them.
3. **Distributable base:** gross receipts less the permitted deductions.
4. **Creator allocation:** 90% of the distributable base.
5. **IZAKHONO allocation:** 10% of the distributable base.

No hidden overhead, discretionary operating expense, internal labour, general marketing cost or unapproved fee may reduce the creator's 90%. Any territory-specific tax, VAT, withholding, currency conversion or rights treatment must be reviewed and disclosed before opt-in. A different split requires an approved, signed agreement reference and must never be silently applied.

**Example only:** if ZAR 100.00 is actually received and ZAR 3.00 is a verified, permitted, disclosed direct processing deduction, the distributable base is ZAR 97.00; creator allocation is ZAR 87.30 and IZAKHONO allocation is ZAR 9.70. The ZAR 3.00 is shown separately, not hidden inside the split. This example does not set a processor fee.

Platform-owned subscriptions, advertising, sponsorship or service revenue must be classified separately unless the earning is expressly attributable to a creator under published terms.

## 3. Rights and eligibility gates

A creator earning must not become payable until all applicable checks pass:

- Creator Passport identity is verified to the required level.
- The work is attributable to the creator/rightsholder(s).
- Composition, master, performer and other relevant rights are separately identified; do not collapse them into one generic ownership field.
- Required contributor splits total 100% for each relevant right class and required signatures/permissions are recorded.
- Samples, beats, covers, remixes, collaborations, minors' permissions and third-party licences are cleared where applicable.
- The platform has only the limited, non-exclusive permissions needed to host, process, display and distribute the work.
- A material rights dispute blocks the disputed right/share and preserves evidence. Undisputed creator earnings must not automatically be confiscated because a different share is disputed.
- CLEARSET has classified the obligation and confirmed the settlement/release gates.

No automated system may label a high-risk contract “safe to sign”. Escalate assignment, exclusivity, 360, uncapped indemnity, cross-collateralisation, unclear royalty bases and other high-risk terms for qualified legal review.

## 4. Ledger integration and accounting controls

Use the existing IZAKHONO LEDGER as the financial recording engine, scoped to the correct legal entity and platform. Keep a stable reference for every provider settlement, earning event, creator allocation, reversal and payout. Use a separate creator subledger/reference dimension for each beneficial creator/rightsholder; never pool creator liabilities into IZAKHONO operating revenue.

At minimum, the accounting design must distinguish:

- provider settlement clearing / cash received;
- creator payable liability, segmented by creator and currency;
- IZAKHONO platform revenue;
- actual processor fees and other permitted direct costs;
- refunds and chargeback/reversal clearing;
- disputed creator/rightsholder liabilities;
- tax/VAT and other statutory or contractual obligations.

Every journal must balance. Postings must be atomic, entity-scoped, currency-consistent and idempotent. Corrections are append-only reversing/adjustment entries with reason, actor, timestamp and evidence reference; never edit or delete a posted earning to conceal history.

### Existing ledger alpha limitations to resolve before money is enabled

The inspected ledger alpha has useful entity-scoped double-entry, atomic posting and idempotency foundations, but its current implementation is not yet sufficient to support live creator payouts:

- its amount parser assumes two decimal places; initially constrain supported currency to ZAR until currency exponent handling is implemented and tested;
- an idempotent replay currently returns the existing transaction without verifying that the new request payload matches the original reference payload; reject conflicting reuse of an idempotency reference;
- the inspected API exposes account creation, transaction posting and balances, but no complete creator statement, reversal workflow, payout instruction or settlement reconciliation API;
- the ledger is a recording engine, not a bank, custodian or payment institution.

These are implementation gates, not claims that the features already exist.

## 5. Creator dashboard and statement contract

The VIBE creator dashboard must show, with currency and period clearly labelled:

- earning source and unique earning reference;
- gross receipts actually received;
- each permitted deduction, its amount, reason and evidence/reference;
- distributable base;
- creator 90% allocation;
- IZAKHONO 10% allocation;
- rights/clearance status and any disputed amount;
- pending, reconciled, reserved, available, payout-requested, paid, reversed or held status;
- payout reference and settlement date only after provider/bank confirmation;
- statement history, downloadable records and a support/dispute route.

Never display estimated revenue as cash, a pending amount as withdrawable, or a payout as complete before settlement proof. A creator must be able to understand the calculation from source receipt through to final payout.

## 6. Required service contracts

These are logical integration contracts; they do not assert that these endpoints currently exist.

- `creator_identity_ref`: stable Creator Passport reference.
- `work_id` and `rights_clearance_ref`: VIBE content and ARTIST PROTECT evidence references.
- `earning_event_id`: immutable unique earning event identifier.
- `provider_settlement_ref`: provider-side settlement reference, verified server-side.
- `revenue_calculation_ref`: gross, itemised permitted deductions, distributable base and 90/10 allocations.
- `ledger_transaction_ref`: balanced journal reference in IZAKHONO LEDGER.
- `clearset_obligation_ref`: obligation classification/reserve/release evidence.
- `payout_ref`: provider/bank payout instruction and final settlement evidence.

All service-to-service calls require authenticated server-side identities, explicit entity and platform context, least-privilege scopes, replay protection and audit events. No provider secret, ledger key or payout credential may reach a browser or mobile client.

## 7. Reversal, dispute and settlement behaviour

- Refunds and chargebacks create linked reversing entries and adjust both sides of the original allocation proportionately.
- A reversal must never silently rewrite the original transaction.
- Disputed amounts are held separately; release only after the relevant dispute is resolved and evidence recorded.
- Undisputed shares continue through CLEARSET when legally and operationally permissible.
- Payout requests are instructions, not proof of payment.
- Mark a payout paid only after matching the provider/bank settlement record and amount.
- Reconciliation exceptions go to an operator queue; no automatic release on ambiguous records.
- Maintain an immutable audit trail across identity, rights, revenue calculation, ledger, CLEARSET and payout.

## 8. Acceptance tests before monetisation

1. A fully reconciled ZAR 100.00 distributable base allocates exactly ZAR 90.00 to creator and ZAR 10.00 to IZAKHONO.
2. A ZAR 100.00 gross receipt with a ZAR 3.00 permitted deduction produces a ZAR 97.00 distributable base, ZAR 87.30 creator allocation and ZAR 9.70 platform allocation.
3. No unapproved or hidden deduction can reduce the creator share.
4. The same idempotency reference and same payload returns the original result; the same reference with a different payload is rejected.
5. Every journal balances and remains within one legal entity and currency.
6. Refunds and chargebacks create traceable proportional reversals.
7. A disputed right/share is held without automatically forfeiting unrelated undisputed creator earnings.
8. Incomplete rights clearance blocks monetisation for the affected work.
9. Dashboard statements reconcile exactly to ledger and provider settlement records.
10. CLEARSET prevents “available” status until beneficial ownership, obligations and reserves are confirmed.
11. Payout status remains pending until provider/bank settlement is independently reconciled.
12. Authorization tests prove one creator cannot read another creator's profile, rights, statements or payout details.
13. Audit evidence is retained for every material state transition.
14. No production payment or payout path is enabled before legal, tax, security, fraud, support and owner approval.

## 9. Build sequence

1. Map and test the existing Creator OS, ARTIST PROTECT, REVENUE, LEDGER and CLEARSET code; record exact service contracts and owners.
2. Fix ledger idempotency and currency-exponent handling; add immutable reversals and creator statement queries.
3. Add server-side adapters from VIBE earning events to REVENUE and LEDGER, with rights and CLEARSET gates.
4. Build read-only creator earnings dashboard from reconciled statements; show planned/disabled states until readiness.
5. Add payout instruction and reconciliation only after approved provider integration, compliance review and end-to-end tests.
6. Run a private, non-cash simulation with synthetic test data; do not use real creator funds.
7. Obtain owner approval before enabling monetisation or public creator earnings claims.

## 10. Release status

This contract is a design and implementation guide. It does not mean creator monetisation, a creator earnings dashboard, provider settlement or payouts are live. Public marketing must continue to say **“90/10 creator revenue-share policy planned; monetisation not yet live”** until every applicable gate has passed and the terms are published.
