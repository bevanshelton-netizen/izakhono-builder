# I-BANK ↔ I-PAY Integration Contract (Draft v0.1)

## Purpose
I-PAY is the integrated payment and merchant-services engine for I-BANK. Integration is server-to-server through a versioned contract. The two products retain independent deployment, data ownership, release gates and audit trails.

## Responsibility split
| Capability | I-BANK | I-PAY | Authorised partner |
|---|---|---|---|
| Customer banking experience | Owns | — | Contracted support |
| Banking account issuance | Experience/reference only | — | Owns regulated function |
| Merchant checkout and payment links | Consumes | Owns | Acquirer/provider executes |
| Payment intent and idempotency | Consumes status | Owns | Executes under authority |
| Deposit custody and settlement | No | No | Owns |
| Payment reconciliation metadata | Consumes | Owns orchestration record | Supplies authoritative reports |
| Risk decision | Requests/consumes | Enforces payment gate | Contractual controls |
| Customer support and complaints | Owns front door | Supplies payment evidence | Regulated escalation |

## Proposed API surface — not yet implemented
- POST /v1/banking/payment-intents — I-BANK requests an I-PAY payment intent.
- GET /v1/banking/payment-intents/{id} — retrieve current payment state.
- POST /v1/banking/payment-intents/{id}/cancel — request cancellation where supported.
- POST /v1/banking/provider-events — authenticated event callback to I-BANK.

## Required request fields
request_id, customer_reference, merchant_reference, amount_minor, currency, purpose, consent_reference, idempotency_key and created_at. Amounts use integer minor units. Currency must be explicit. Every money-related command requires an idempotency key and server-side authorisation.

## Required response fields
payment_intent_id, status, amount_minor, currency, provider_reference when available, created_at, updated_at and status_source.

I-BANK must never infer success from a browser redirect or unverified client callback. Only I-PAY's verified, reconciled state may be displayed as a provider-confirmed payment; settlement must be separately evidenced.

## Security
- Mutual TLS or equivalent approved service identity, short-lived credentials and explicit audience/scope.
- Request signing and replay protection.
- Strict schema validation, bounded payloads and rate limits.
- No service-role keys, provider secrets or bank credentials in browser code.
- Correlation IDs across I-BANK, I-PAY, FORTRESS and the sponsor bank.
- Append-only audit events for payment state transitions.
- Fail closed if authentication, risk decisioning, provider verification or reconciliation is unavailable.

## Release gates
This is an interface proposal, not an active connection. Before enabling integration: approve the API schema, confirm provider and sponsor-bank permissions, complete threat modelling, implement contract tests, configure secrets in the trusted runtime, verify webhook signatures, run external end-to-end tests and obtain owner/regulatory approval where required.

## Current I-PAY dependency status
The repository's I-PAY documentation records iKhokha as its only supported external provider, with zero active provider connections and live money movement disabled. I-BANK must preserve that state and must not bypass I-PAY's launch gates.
