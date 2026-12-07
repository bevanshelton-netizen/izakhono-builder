# IzaCoin Private Utility Ledger — Implementation Slice v0.1

**Status:** design/implementation-ready specification for a private, non-production prototype. No token issuance, payment, transfer, cash redemption, wallet custody, public chain or production deployment is enabled.

## Scope

Implement a closed-loop ledger simulator only after a real funded-benefit use case is selected. Keep all balances server-calculated from immutable events. Use mock accounts and mock campaign data in tests. No connection to payment gateways, wallets, exchanges, chain RPCs or live customer accounts.

## Data model

### ledger_event
- id: UUID primary key
- account_id: UUID (tenant/account scoped)
- event_type: enum: grant, reserve, redeem, release, reverse, expire, adjustment
- amount_units: positive integer in the smallest internal unit; never floating point
- campaign_id: nullable UUID
- redemption_id: nullable UUID
- idempotency_key: unique per account and operation
- reference_event_id: nullable UUID for reversal/release links
- actor_id: service or authorised operator identity
- reason_code: required bounded enum
- metadata: validated allowlisted JSON; no secrets or unnecessary personal data
- created_at: server timestamp

Ledger rows are append-only. Corrections are compensating events; update/delete is prohibited at the application and database permission layers.

### campaign_budget
- campaign_id, status (draft/approved/paused/closed)
- approved_units, reserved_units, redeemed_units
- contingency_units
- start_at, end_at
- approval_actor, approved_at
- benefit description and fulfilment cost basis
- terms_version

Budget invariant: reserved + redeemed + contingency commitment must not exceed approved funded capacity. Campaign must be approved and funded before grants are available.

## Balance derivation

Available balance is derived from the event journal:
- grants and released reservations increase available;
- reservations, redemptions, reversals of grants, and expiry decrease available;
- redemption is finalized only after eligibility and benefit capacity checks;
- no client-supplied balance is accepted.

Use integer units and database transactions with row locking or serializable isolation to prevent double-spend races. Reject negative available balance.

## API contract (private test environment)

- POST /internal/utility/grants — service-only; approved campaign, verified qualifying event, idempotency key required.
- POST /internal/utility/redemptions — authenticated user; only published benefit IDs; reserve then fulfil/commit.
- POST /internal/utility/redemptions/:id/cancel — release reservation only when fulfilment has not completed.
- POST /internal/utility/reversals — privileged service/operator; reason and original event required.
- GET /internal/utility/balance — read derived balances and recent event history.
- GET /internal/utility/campaigns — return only active, approved benefits.

These routes must be absent or feature-flagged off in production until all programme gates and explicit owner approval are recorded.

## Required tests

1. Idempotent grant: duplicate request creates exactly one journal event.
2. Idempotent redemption: retry cannot redeem twice.
3. Concurrent redemption: two requests against one balance cannot overspend.
4. Budget guard: issuance cannot exceed approved funded campaign budget.
5. Unknown/inactive benefit: rejected without journal mutation.
6. Cancel before fulfilment: reservation released once.
7. Cancel after fulfilment: rejected; use reviewed reversal/refund workflow.
8. Reversal: requires original event, bounded amount and reason; no silent edits.
9. Tenant isolation: account cannot read or redeem another account's balance.
10. Reconciliation: aggregate event balances match campaign reserved/redeemed totals.
11. Audit: every privileged operation records actor and reason.
12. Production guard: no live external wallet/payment/chain integration is configured.

## Release gate

A private test build is acceptable only with mock data, automated tests, feature flag off by default, and no production secrets. A real opt-in pilot requires an approved use case, documented benefit terms, verified campaign funding, legal/accounting review, privacy review, security review, recovery/support procedures and explicit owner approval. Transferability, sale, exchange, cash redemption and token price remain out of scope.
