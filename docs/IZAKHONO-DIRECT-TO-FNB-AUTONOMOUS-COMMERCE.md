# IZAKHONO Direct-to-FNB Autonomous Commerce Architecture

Status: approved architecture baseline; implementation and live bank integration are not yet verified.
Owner: IZAKHONO AFRICA (PTY) LTD
Primary collection destination: the nominated IZAKHONO FNB business account.
Explicit exclusion: iKhokha is not part of this payment architecture.

## 1. Objective

Build an IZAKHONO-owned AI commerce engine that can research opportunities, create and maintain businesses and storefronts, market approved offers, acquire and support customers, accept orders, coordinate fulfilment, reconcile receipts, and report realised contribution and net profit. The commercial objective is verified profitable receipts into the nominated FNB business account, not activity metrics or gross turnover.

## 2. Money-flow invariant

All customer collections for this programme must settle directly into the nominated FNB business account. Do not introduce iKhokha, Stripe, PayFast, Paystack, or another payment aggregator as a collection intermediary.

Supported collection methods are conditional on FNB account eligibility and written/technical approval:
- EFT / bank transfer directly to the nominated FNB account using a unique order reference.
- PayShap to the nominated business account, only after FNB confirms the account and Shap Name eligibility.
- FNB business payment-request or other first-party collection capability, only where FNB confirms availability for this account and use case.

Do not represent an API, payment rail, notification service, or payment request as enabled until FNB has approved and credentials/configuration have been tested.

## 3. Logical architecture

1. Customer channels: IZAKHONO-owned storefronts, landing pages, catalogue, checkout instructions, customer portal and support.
2. Commerce API: products, offers, carts, orders, pricing, tax configuration, refunds and fulfilment state.
3. Payment orchestration: creates immutable payment instructions and unique references; records expected amount/currency and expiry; never stores online-banking credentials.
4. FNB integration adapter: provider-neutral interface with an FNB-specific implementation enabled only after bank onboarding. Prefer official FNB APIs/notifications where approved. A controlled statement-import/reconciliation fallback may be used if permitted and securely operated.
5. Reconciliation service: matches confirmed bank credits to orders by reference, amount, currency, account and transaction identity; handles partial, duplicate, late, reversed and ambiguous payments.
6. Fulfilment orchestrator: releases digital goods or service entitlements only after verified settlement; creates fulfilment jobs for physical goods and tracks supplier evidence.
7. AI operations: opportunity research, product development, storefront generation, content, campaign planning, customer service, supplier coordination and performance optimisation.
8. Finance ledger: immutable double-entry or equivalent auditable transaction records, fees, refunds, cost of goods, fulfilment, marketing spend, tax liabilities and owner reporting.
9. Security and audit: FORTRESS policy enforcement, least privilege, encryption, secrets vault, signed webhooks, replay protection, idempotency, tamper-evident audit and human approval gates.

## 4. Payment state machine

```text
DRAFT
  -> AWAITING_PAYMENT
  -> PAYMENT_DETECTED (untrusted signal only)
  -> PAYMENT_VERIFIED (authoritative bank evidence)
  -> FULFILMENT_QUEUED
  -> FULFILLED
  -> RECONCILED

Exception states:
PARTIAL_PAYMENT, OVERPAYMENT, UNMATCHED_CREDIT, EXPIRED, CANCELLED,
REFUND_PENDING, REFUNDED, REVERSED, DISPUTED, MANUAL_REVIEW.
```

Only PAYMENT_VERIFIED may trigger fulfilment. Customer screenshots, uploaded proof-of-payment, email text, SMS text, or a browser redirect are not authoritative proof of settlement. Duplicate notifications must be harmless. Every state transition must be idempotent and audited.

## 5. Core data entities

- businesses, business_owners, business_settings
- products, offers, price_versions, suppliers, supplier_quotes
- customers, customer_consents, leads, campaigns, campaign_events
- orders, order_items, payment_instructions
- bank_accounts (masked metadata only), bank_transactions, reconciliation_matches
- fulfilment_jobs, delivery_events, entitlements
- ledger_accounts, ledger_entries, expenses, refunds, tax_records
- agent_runs, approvals, audit_events, integration_health

Never store FNB usernames, passwords, PINs, OTPs, card credentials or session cookies. Store only approved account identifiers/masked details and bank-issued transaction references needed for reconciliation.

## 6. AI autonomy and approval policy

AI may autonomously:
- research markets and draft business plans, products, copy, SEO, creative assets and campaigns;
- build and update storefronts in staging;
- answer routine customer questions from approved business policies;
- classify leads, prepare quotations and recommend supplier options;
- reconcile only against authoritative bank transaction evidence;
- generate reports and recommend pricing, inventory and campaign adjustments.

Human approval is required for:
- publishing a new business or materially changing customer-facing claims/prices/terms;
- committing advertising spend or increasing a budget beyond a pre-approved cap;
- supplier contracts, purchase orders, stock commitments and credit;
- refunds, chargebacks, bank transfers, withdrawals or any movement of funds;
- tax/legal filings, regulated claims, identity verification and binding agreements;
- changing bank settlement details, API permissions, secrets or security policies.

The AI must not initiate withdrawals or transfers from the FNB account. Read-only bank access is the default.

## 7. Bank integration onboarding gates

Before live collection automation:
1. Confirm the exact legal account holder is IZAKHONO AFRICA (PTY) LTD and the account is an eligible FNB business account.
2. Obtain FNB's written confirmation of permitted integration products, API scopes, notification mechanisms, transaction-history access, rate limits, costs and production onboarding.
3. Register the integration through FNB's official channel; use OAuth/mTLS/signature requirements exactly as FNB specifies. FNB's public Transaction History page says business, commercial, corporate and investment customers in South Africa may qualify, requires Online Banking Enterprise or platform registration, and documents OAuth 2.0 access tokens. The API supports the client's own integration without a technology intermediary, subject to eligibility and approval.
4. Store credentials only in the IZAKHONO secrets vault; rotate and audit them. Never send FNB client secrets, authorisation codes, refresh tokens or access tokens through chat or source control.
5. Validate account ownership and settlement destination using FNB's official process.
6. Test incoming EFT/PayShap references, delayed settlement, duplicate events, reversals, partial/overpayments and statement reconciliation in a bank-approved test process.
7. Obtain owner approval for production activation and perform a low-value real transaction with documented consent. Ask FNB to confirm whether API Real Time Notifications, Transaction History and Payment Request are available for this exact business account, along with pricing, polling limits, event authenticity and reconciliation rules.
8. Confirm actual cleared credit in the nominated FNB account and reconcile it to the order before claiming success.

No banking credentials or one-time passwords are to be requested from the owner in chat.

## 8. Transaction-history adapter boundary

The collection module no longer accepts caller-supplied evidence objects carrying an `authoritative: true` flag, and its public reconciliation methods do not accept a reader or transaction records as arguments. The `FnbTransactionHistoryReader` is injected once when the collection service is constructed in trusted server composition; the public methods then use that private dependency. Credit confirmation is private to the collection service. Browser requests, customer uploads and proof-of-payment images must never be wired as this reader.

The normalised record contract includes the bank transaction ID, destination account identity, booking/value dates, transaction details, reference, amount, currency, credit/debit direction and settlement classification. This is IZAKHONO's internal adapter contract, not a claim about FNB's raw JSON property names. FNB's public page confirms that Transaction History returns transaction ID, value date, booking date, transaction details, reference, amount, currency, debit/credit indicator and balances, and that the API is polled. The account-specific OpenAPI document and onboarding configuration must be obtained through the approved FNB subscription before implementing the raw-response mapper. A transaction is not treated as cleared merely because an arbitrary caller says so.

The authenticated reader must be composed only in trusted server code using approved credentials from the IZAKHONO secrets vault. The reader must validate the FNB response, account identity and booking state, handle pagination/date overlap, and preserve transaction IDs for idempotent replay. The current code has only the private injected reader contract; the authenticated raw FNB adapter is not implemented until the account-approved specification is supplied. The public FNB API description does not expose the complete account-specific schema, endpoint, token parameters or exact settlement-state semantics; these are deliberately not guessed in this implementation.

## 9. Revenue-first launch sequence

Phase A — Asset and product audit:
- inventory existing IZAKHONO products, prices, content rights, customer channels, fulfilment capability and live URLs;
- select one low-complexity, high-margin digital offer as the first pilot;
- verify the final product file, terms, price, tax treatment, delivery and support process.

Phase B — Commerce MVP:
- build product page, order creation, unique payment references, direct-to-FNB payment instructions, bank reconciliation interface, secure delivery and finance ledger;
- implement simulated bank events for tests, clearly separated from live payments.

Phase C — FNB onboarding:
- complete official bank approval and integration; do not bypass access controls or scrape online banking.

Phase D — Controlled pilot:
- publish only after owner approval;
- process a real customer order;
- verify bank credit and delivery;
- measure acquisition cost, refunds, fulfilment cost, gross margin and net contribution.

Phase E — AI-managed growth:
- scale marketing only within approved spend limits;
- automate routine operations;
- expand to additional products/businesses only after unit economics and fulfilment reliability are demonstrated.

## 10. Financial reporting

Report separately:
- gross order value;
- confirmed cash receipts;
- refunds and reversals;
- cost of goods/services;
- payment/bank fees, if any;
- marketing spend;
- fulfilment and operating costs;
- tax provisions;
- gross margin, contribution margin and net profit;
- cleared FNB balance movements supported by bank evidence.

Never label gross sales, pending payments, forecast revenue or uncollected invoices as money received or profit.

## 11. Acceptance criteria

The pilot is not complete until:
- no iKhokha or other intermediary is in the collection path;
- the payment destination is the nominated FNB business account;
- bank access is authorised, least-privilege and read-only for reconciliation;
- every paid order maps to one authoritative bank credit;
- duplicate, delayed, partial, unmatched and reversed transactions are handled safely;
- no fulfilment occurs on unverified proof-of-payment;
- digital delivery succeeds and is auditable;
- finance reports reconcile to bank evidence;
- security, privacy, recovery and owner acceptance checks pass;
- a real low-value payment is confirmed in the FNB account.

## 12. FNB public integration references

The following official FNB pages are the current design references; they do not constitute account-specific approval:
- Integration Channel overview and contact route: https://www.fnb.co.za/integration-channel/index.html
- API Transaction History scope and security: https://www.fnb.co.za/integration-channel/catalogue/serviceCatalogue-ZA/services.html?catalogue=serviceCatalogue-ZA&service=Transaction-History&type=API
- Integration Channel service catalogue, including API Real Time Notifications and Payment Request: https://www.fnb.co.za/integration-channel/catalogue/serviceCatalogue-ZA/

FNB lists 087 736 2247, option 3 then option 1, for Integration Channel enquiries on its overview page. Verify the contact route when onboarding.

## 13. Implemented database safeguard

Applied and independently verified in IZAKHONO WebStart (`yfawrenhudjomhnglfhq`): a partial unique index on `iz_payment_intents.provider_payment_id` for `provider = 'fnb_direct_transfer'`. This prevents a single FNB bank transaction ID from being assigned to more than one FNB payment intent. The migration source is recorded at `docs/database-migrations/20261231124507_fnb_direct_bank_transaction_idempotency.sql`. Existing rows were checked for duplicate FNB transaction IDs before applying the index; none were found. This is an additive database safeguard, not an FNB API connection.


## 15. Fulfillment event and concurrency safeguards

A reconciled or already-matched FNB payment can publish the deterministic internal `payment.paid` event. Re-publishing an already-matched credit allows recovery if a prior service-bus delivery failed after the payment state was committed. The event factory rejects non-paid records or records without a provider transaction identity. Fulfillment resolves the payment again from the durable payment store, validates the event's payment-intent identifier, and creates one fulfillment job per payment intent.

Fulfillment workers atomically claim jobs only while their status is `queued` or `failed`. A competing worker cannot claim a job already `running` or `completed`, preventing duplicate concurrent provisioning. The Supabase implementation uses a conditional PostgREST update; the in-memory implementation mirrors the same state transition for tests. Failed jobs remain retryable. Worker-crash lease recovery and a production scheduler still need separate implementation before unattended operation.

## 16. FORTRESS database access hardening

Applied and verified in IZAKHONO WebStart: revoked all table privileges from `anon` and `authenticated` on `iz_payment_intents`, `iz_payment_events`, `iz_fulfillment_jobs`, `iz_reconciliation_records` and `iz_settlement_batches`. Row Level Security is enabled on these tables and no client policies are configured. The `service_role` privileges required by the server-side stores remain intact. The SQL is recorded at `docs/database-migrations/20270101121000_revoke_client_access_from_payment_tables.sql`. This is defense in depth; it does not replace keeping the service-role key exclusively in the trusted server-side secrets vault.


## 17. Future public-schema defaults

Also applied and verified: for objects created by the `postgres` role in the `public` schema, default table and sequence privileges are no longer granted to `anon` or `authenticated`, and default function execution is no longer granted to those client roles. The `service_role` defaults are preserved for trusted server-side adapters. This changes defaults for future objects created by `postgres`; it does not revoke existing application access, and it does not alter defaults owned by the platform's separate `supabase_admin` role. New public API surfaces must receive explicit grants and appropriate RLS policies.

## 18. Current limitations and truthful status

This document records the approved design and the specific development/database safeguards described above. It does not mean FNB has approved API access, a Shap Name, payment requests or notifications; that a live FNB account has been connected; or that any revenue has been received. The WebStart database was inspected and the additive FNB transaction-id uniqueness index was applied and verified. The FNB bank adapter remains disconnected pending account-specific FNB onboarding. Prefer IZAKHONO-owned infrastructure and existing portfolio components; external infrastructure is not assumed to be required.

## 19. Durable payment event adapter schema alignment

The deployed `public.iz_payment_events` table uses `event_key`, `event_type`, `payload_hash`, and `payload` columns. The server adapter now maps the payment event contract to those exact columns rather than assuming `fingerprint` and `kind` columns exist. The database's unique `event_key` constraint is the idempotency boundary; lookup uses that same key. The payload hash is calculated as SHA-256 over the serialized event payload and is not confused with the event's human-readable idempotency fingerprint. The service-role-only adapter has regression tests for the inserted row shape, duplicate conflict handling, payload hash, and fingerprint lookup. This change does not grant client access to the payment event table.

## 20. Durable double-entry payment ledger

A dedicated append-only payment ledger has been added to IZAKHONO WebStart:
- `iz_payment_ledger_accounts` stores merchant payable accounts and account status.
- `iz_payment_ledger_transactions` stores immutable journal headers with unique transaction references.
- `iz_payment_ledger_lines` stores the debit and credit lines for each journal.
- `iz_append_payment_ledger_transaction(jsonb)` validates balanced, positive-minor-unit lines and writes a journal header and all lines atomically in one database transaction.

The tables have RLS enabled, no `anon` or `authenticated` table privileges, and server-side `service_role` access only. Journal transaction and line tables grant the service role SELECT/INSERT only—no UPDATE or DELETE—while merchant account rows permit controlled status updates. The RPC function uses `SECURITY INVOKER`, a locked empty search path, and execution is revoked from `PUBLIC`, `anon` and `authenticated`, and granted to `service_role`. The implementation is in `SupabasePaymentLedgerStore`; migration sources are `docs/database-migrations/20270101150000_izakhono_payment_ledger_core.sql`, `20270101153000_lock_payment_ledger_function_search_path.sql` and `20270101160000_enforce_append_only_payment_ledger.sql`.

The database schema and function were applied and verified. A balanced two-line journal was inserted and read inside a transaction, then rolled back; a subsequent query confirmed that no test rows remained. The Supabase adapter has regression tests for merchant-account creation/lookup, atomic journal append, idempotent duplicate reference handling and retrieval of both journal lines.

## 21. Verified FNB credit to merchant ledger bridge

`FnbDirectCollection.reconcileAndPublish` now requires a trusted server-side paid-payment processor. It will not publish a paid event unless that processor has first recorded the payment in the merchant ledger and durable payment-event store. The `OrchestratedFnbPaidPaymentProcessor` bridge delegates to the payment orchestrator and resolves the merchant/service configuration through an injected trusted order-to-merchant resolver; no merchant identity is inferred from a customer-supplied field or hardcoded into the collection adapter.

The payment orchestrator now writes the idempotent ledger transaction before recording the `payment.paid` event marker. If event persistence fails after the ledger append, a replay finds the existing ledger reference and retries event persistence without creating another journal entry. FNB reconciliation republishes the paid event on later polls after a bus failure, and the processor is retried idempotently before each dispatch.

This completes the application and durable-storage bridge in code, but the production composition still needs a trusted order-to-merchant resolver and the approved FNB API reader to be configured. No live bank session, merchant mapping, production payment or delivery is claimed.
