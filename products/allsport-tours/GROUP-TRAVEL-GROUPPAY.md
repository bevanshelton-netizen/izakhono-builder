# ALLSPORT TOURS — Group Travel and GroupPay

**State:** group workflow and ledger specification; payment collection is disabled.

## Purpose

Group travel supports families, friends, supporter clubs, schools, universities, academies, teams, corporates and sponsor-funded journeys. GroupPay makes the shared financial plan transparent without turning customer contributions into an informal credit product or unrestricted business cash.

## Group lifecycle

`FORMING → QUALIFYING → QUOTING → AWAITING_DECISION → CONFIRMED → PRE_TRAVEL → TRAVELLING → COMPLETED`

Controlled alternatives: `DECLINED`, `CANCELLED`, `EXPIRED`, `DISPUTED`.

A group can be formed from a non-binding enquiry. Formation does not reserve tickets, seats, hotel rooms or transport. Group confirmation requires an accepted quote, applicable release gates, written supplier confirmations and the approved customer terms.

## Roles

- **Group organiser:** creates the group request, invites participants and sees the agreed group-level summary and contribution status.
- **Group member:** accepts or declines an invitation, sees their own obligations and permitted shared trip details, and manages their own traveller profile.
- **Travel consultant:** coordinates the enquiry, supplier quotes and customer communications.
- **Operations:** manages supplier availability, rooming/seat lists, deadlines and fulfilment tasks.
- **Finance:** reconciles verified receipts, refunds and supplier milestones.
- **OWNER:** approves non-standard commitments, financial exceptions and package release.

An organiser is not automatically authorised to see another member's passport, visa, date of birth, accessibility information or private contact data.

## Invitation controls

Invitations use a random, single-purpose token. Store only a cryptographic hash of the token, never the raw token. Tokens must be short-lived, single-use, revocable and scoped to one group and one invited email address. Acceptance must verify the invitee identity and email ownership, record the accepted principal and timestamp, and create or link a group membership. Do not expose invitation tokens in logs or analytics.

## GroupPay ledger

GroupPay consists of:
1. a published group quote and immutable terms version;
2. each member's agreed contribution obligation;
3. dated payment milestones aligned with supplier deadlines;
4. append-only expected, received, refunded and adjustment ledger entries;
5. verified iKhokha transaction references and reconciliation outcomes once live;
6. supplier settlement references and evidence;
7. owner/finance exception approvals.

Each ledger entry is a separate event. Never edit a received amount to make a reconciliation balance; create a reversal/refund/adjustment with a reason and actor. A contribution is attributed to a group and member, with ISO currency code and booking reference where applicable.

### Payment schedule

A schedule records amount, currency, due date, supplier payment deadline, funded amount, status and customer-facing explanation. It may support:
- one full payment;
- deposit plus balance;
- weekly or monthly instalments;
- group contributions;
- sponsor/corporate payments.

The schedule must respect supplier deposit, name-list, ticket issue, hotel release and final-payment deadlines. It must not offer a customer instalment date later than the supplier deadline unless an approved source of working capital and contractual arrangement covers the gap.

A scheduled amount is not money received. Only a verified provider transaction or a finance-approved, evidenced permitted payment method can increase the funded amount. Initial payment provider is iKhokha only. Keep all customer payment initiation disabled until the merchant account, credentials, signature verification, idempotency, refunds, settlement reconciliation and security acceptance are complete.

### Money protection

- Customer contributions are trip-specific liabilities, not unrestricted working capital.
- Keep group funds and supplier obligations reconciled by group, booking, member and currency.
- Do not mix currencies without a timestamped FX record and disclosed rate.
- No deposits to suppliers, ticket purchases, room blocks, minimum-volume guarantees or exclusivity without explicit owner approval.
- Do not provide regulated credit, lending or buy-now-pay-later functionality.
- Clearly disclose refund/cancellation rules, supplier deadlines, missed instalments, group shortfalls and consequences before customer acceptance.
- A shortfall must trigger a warning and owner/finance review; never silently increase another member's share.

## Group operations

The operations view should show target size, confirmed members, open invitations, rooming/seat-list deadlines, quote expiry, payment milestones, supplier deadlines, outstanding documents and unresolved support/safety cases.

The organiser view shows only the information necessary to coordinate the group. The member view shows that member's own contribution history and the shared information explicitly approved for the group.

## Acceptance before activation

- One-use invitation token hashing, expiry, revocation and email/principal binding tests.
- Group organiser cannot read another member's private traveller records.
- Ledger is append-only at the application and database-permission layers.
- Duplicate webhook and duplicate contribution tests are idempotent.
- Schedule funded amount cannot exceed the obligation; fully funded and supplier-paid states require evidence.
- Supplier deadlines and customer schedule conflicts are detected.
- Refunds, cancellations, disputes and group withdrawal have tested paths.
- iKhokha end-to-end payment, refund and settlement acceptance before payment initiation.
- Finance and owner approval boundaries are enforced server-side.

Until these checks pass, GroupPay is a planned ledger and schedule, not a live payment service.
