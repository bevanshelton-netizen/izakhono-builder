# I-BANK — Product Foundation

I-BANK is IZAKHONO's proposed digital-first commercial banking proposition. Initial market entry is partner-led, with a future independent South African commercial banking licence objective.

## Product boundary
- I-BANK owns the customer-facing banking experience, product design, service orchestration, support workflows and its own application engine.
- An appropriately authorised sponsor bank remains responsible for regulated banking services, account issuance, deposit custody, payment execution and settlement within the contracted legal perimeter.
- I-PAY is the integrated payment and merchant-services engine. It remains independently deployable and connects through a versioned API contract.
- FORTRESS supplies risk and security decisioning through a separately authenticated service boundary.
- NexTradeFinX may integrate future cross-border trade workflows only through authorised providers and jurisdiction-specific approvals.

## First build milestone
Deliver a non-production product shell and integration contracts before implementing regulated account or money-movement functionality. All sample balances, transactions and transfer flows are demonstrations. No deposits, transfers, card issuance or payments are live.

## Non-negotiable controls
1. No deposit-taking or representation that I-BANK is a licensed bank before registration.
2. No real-money movement from the prototype.
3. No bank credentials, card PAN, CVV or provider secrets in client code.
4. Sponsor-bank APIs must be authenticated server-to-server and scoped to the signed agreement.
5. Customer identity, consent, audit, complaints, fraud and reconciliation records must be attributable and tamper-evident.
6. Keep I-BANK independently deployable; shared infrastructure must not create a dependency on another product's runtime.
7. Never promote a sandbox, preview or mock status to production readiness.

## Status
Foundation prototype — not a bank, not connected to a sponsor bank, and not authorised for financial transactions.

## Mock adapter implementation
The current source includes mock-only adapters under `src/adapters.mjs`:
- `createSponsorBankAdapter()` exposes no regulated capabilities and rejects account/payment operations.
- `createIPayAdapter()` creates synthetic payment intents only, with idempotency conflict detection.
- `createFortressRiskAdapter()` supplies fixed synthetic risk fixtures.
- `requestMockPayment()` blocks or routes to manual review unless the risk fixture explicitly returns allow.

These are reference implementations for contract and workflow testing, not production connectors. They perform no network requests and cannot move money.

## Repeatable tests
Run `npm run i-bank:test` from the repository root. The command executes the mock-adapter tests and the API-contract boundary tests. A passing local or CI test does not constitute partner certification, regulatory approval or production readiness.

## Current release gate
The product remains a demonstration prototype. Production work is blocked pending a sponsor-bank agreement, approved I-PAY provider connection, FORTRESS integration approval, security and privacy review, end-to-end certification, infrastructure recovery evidence and owner sign-off.

## Isolated prototype runtime

The static demonstration can be served by the small Node runtime in `runtime/server.mjs`.
It exposes `GET /healthz` for readiness and serves only the prototype's static files.
The health response explicitly reports that money movement, sponsor-bank connectivity
and FORTRESS connectivity are disabled.

Run locally:

```bash
node products/i-bank/runtime/server.mjs
```

Run its tests:

```bash
npm run i-bank:runtime-test
npm run i-bank:test
```

Build and start the local-only container:

```bash
docker compose -f products/i-bank/runtime/compose.yml up --build
```

The container binds to loopback port 8080, runs as the unprivileged Node user,
uses a read-only root filesystem, drops Linux capabilities and has a healthcheck.
This is a non-production demonstration package. Before any hosted release,
pin the base image to a verified digest, produce an immutable release artifact,
run vulnerability and configuration scans, test backup/restore and rollback,
and deploy only to a verified approved runtime. No public DNS or production
traffic is enabled by this package.
