# I-PAY — Complete Product and Engineering Specification

**Owner:** IZAKHONO AFRICA (PTY) LTD  
**Product:** I-PAY  
**Positioning:** Independent, affordable South African merchant-payments application and payment-services business.  
**Architecture principle:** IZAKHONO-owned product and infrastructure; regulated acquiring and payment rails supplied through approved partners until the required permissions and certifications are in place.

## 1. Product outcome

I-PAY is a standalone merchant application. A merchant must be able to discover I-PAY, register, complete business verification, receive approval, accept supported payments, manage sales and refunds, reconcile settlements, manage staff and obtain support without joining IZAKHONO ONE or using another provider's customer-facing app.

The mobile experience is the primary merchant workspace. A responsive web/PWA experience is the first cross-device delivery surface; Android and iOS store applications may use the same versioned API and design system. Native contactless acceptance is a separately certified payment capability, not a feature that can be enabled by ordinary application code.

## 2. Product surfaces

- Public product website, pricing, legal notices, help centre and merchant registration.
- Standalone merchant mobile workspace, installable as a PWA.
- Android and iOS app shells sharing the same authenticated API contracts.
- Hosted customer checkout, payment links and invoice payment pages.
- Merchant web console for administration, exports and developer integration.
- Partner operations console with least-privilege access, review queues and audit history.
- Developer portal, API documentation, webhook configuration and sandbox tools.
- IZAKHONO owner operations console for product configuration, support, risk and partner health.

## 3. Merchant lifecycle

1. Discover product and review fees, terms, supported payment methods and settlement timelines.
2. Register with verified email and mobile contact.
3. Create business profile: legal/trading name, entity type, registration details, physical/business address, beneficial ownership and business activity.
4. Complete identity, CIPC, bank-account and FICA/KYB checks through approved data providers.
5. Complete risk assessment, sanctions/PEP screening, adverse-media review and any enhanced due diligence required by policy.
6. Submit acquiring application and required partner disclosures.
7. Receive an explicit status: draft, submitted, information-required, under-review, approved, rejected, suspended or offboarded.
8. Bind the approved merchant account to the acquiring provider and permitted payment channels.
9. Activate only the features the merchant and acquiring partner have approved.
10. Maintain ongoing monitoring, periodic reviews, training and auditable changes.

No merchant may accept live payments merely because an app account was created.

## 4. Merchant app modules

### Home and business overview
Daily/weekly/monthly sales, transaction counts, pending authorisations, refunds, chargebacks, settlement status, fees, net proceeds and clear empty/error/loading states. Every metric must identify its source and time window.

### Accept payments
- Payment link creation, expiry, fixed or customer-entered amount where permitted, description and reference.
- QR generation only from an I-PAY-hosted payment URL; no third-party QR script.
- Hosted checkout with approved payment methods and clear merchant identity.
- Invoice payment, partial payment where configured, reminders and receipts.
- In-person card acceptance through certified partner terminals.
- Tap-to-Phone/SoftPOS only after acquirer, scheme, device and solution certification.
- Cash and manual payment records clearly labelled as non-I-PAY electronic payments.

### Transactions
Search, filter, detail view, status timeline, provider reference, merchant reference, amount/currency, fee and net amount where evidenced, receipt, export and dispute status. A redirect, screenshot or client callback must never be treated as proof of payment.

### Refunds and disputes
Full/partial refund requests, reason codes, maker-checker controls where required, idempotency, refund status tracking, evidence upload, dispute deadlines, response history and immutable audit records. A refund request is not a completed refund until the provider confirms it.

### Settlements and reconciliation
Payout account, expected settlement, actual settlement batches, gross amount, provider fees, adjustments, refunds, chargebacks, net amount, payout reference, settlement status, bank-statement matching, exception queues and downloadable reports. Never label a payment as settled solely because it was authorised.

### Business tools
Product catalogue, stock counts, price/discount controls, tax settings, invoices, customer directory, saved customer references only where consent and provider tokenisation permit, staff accounts, role permissions, shifts, cash-ups, tips where supported, and daily close reports.

### Staff and access
Owner, administrator, manager, cashier, finance and read-only roles; least privilege; MFA for privileged actions; session expiry and revocation; device/session visibility; API key issuance, one-time secret display, hashed storage, rotation and revocation.

### Notifications and support
In-app and email/SMS notifications where configured; payment and settlement alerts; security notices; searchable help centre; ticketing; partner escalation; status page; complaints and incident references.

### Settings
Business profile, verification status, payout account changes with step-up verification, payment methods, receipts, taxes, team, API credentials, webhooks, privacy, data export, account closure and legal documents.

## 5. IZAKHONO payment platform

- Versioned payment-intent state machine with explicit allowed transitions.
- Idempotent creation, capture/authorisation where supported, void, refund and reversal.
- Provider-neutral acquiring adapter contract.
- Merchant/provider account binding and capability checks.
- Authoritative provider status lookup for asynchronous notifications.
- Signed webhook verification, replay protection, event deduplication and raw event provenance.
- Double-entry accounting ledger for funds movement and fee allocation; append-only event/audit log.
- Settlement batch ingestion and bank reconciliation.
- Fee engine with effective-dated pricing, VAT treatment and transparent merchant statements.
- Risk controls, velocity limits, fraud signals, manual review and transaction holds only where contractually and legally permitted.
- Provider health, latency, failure and settlement-quality monitoring.
- No silent provider fallback and no unapproved cross-border routing.

The current sandbox provider must remain explicitly marked as simulation. The iKhokha integration and any WAPPoint/Ecentric/bank adapter must remain disconnected until credentials, contracts, merchant approval, certification and external end-to-end tests are evidenced.

## 6. Provider and bank partner architecture

I-PAY owns merchant UX, merchant records, application APIs, ledger, pricing presentation, reconciliation, support and the commercial relationship subject to the partner contract. The acquiring/sponsoring institution provides the regulated acquiring and settlement services within its authorisation.

Required partner capabilities:
- Written acquiring/sponsorship model and regulatory allocation of responsibilities.
- TPPP/PayFac pathway and any required registration/approval.
- Card-present, card-not-present and e-commerce acquiring.
- Android SoftPOS and iOS contactless roadmap, if available.
- Physical terminal supply, certification, remote key injection and lifecycle support.
- Tokenisation and PCI DSS responsibility matrix.
- Merchant underwriting, KYB, prohibited-business policy and ongoing monitoring.
- Authorisation, clearing, settlement, refunds, chargebacks and scheme reporting.
- Test environment, certification plan, versioned APIs, webhooks and support escalation.
- Wholesale pricing, minimums, reserve/rolling-reserve terms, settlement timing and termination/data portability.

Partner independence must be designed through a stable IZAKHONO adapter contract. No partner may own the I-PAY brand, customer app or unrestricted merchant data.

## 7. Compliance, privacy and security

- FICA/AML/KYC/KYB workflow aligned to the actual accountable-institution and acquiring model.
- FORTRESS COMPLIANCE integration for sanctions, PEP, adverse media, risk ratings, ongoing monitoring and evidence.
- POPIA privacy notices, lawful-purpose records, operator agreements, retention schedules, data-subject request workflow and breach response.
- PAIA and consumer-facing disclosures where applicable.
- Legal review of National Payment System, TPPP/PayFac, payment-system participant and acquiring obligations.
- PCI DSS scope minimisation; never store PAN, CVV, PIN or track data in I-PAY systems.
- TLS in transit, encryption at rest, managed key rotation and secret isolation.
- MFA/step-up authentication, CSRF protection, CSP, secure cookies, rate limits, abuse controls and bot protection.
- Tenant isolation and merchant-scoped authorisation on every request.
- Append-only audit trail for privileged and financial actions.
- Secure software supply chain, dependency scanning, SAST/DAST, penetration testing and vulnerability response.
- Backups, tested restoration, disaster recovery, incident playbooks and rollback evidence.

## 8. Data model domains

Merchant/legal entity, beneficial owner, individual identity, verification case, screening result, risk assessment, acquiring application, provider connection, terminal/device, staff principal, role/grant, payment intent, provider transaction, payment method token reference, payment link, invoice, refund, dispute, fee rule, ledger account, ledger entry, settlement batch, settlement line, reconciliation item, webhook endpoint, webhook delivery, API credential hash, idempotency record, notification, support ticket, consent, audit event and retention/deletion record.

Sensitive identity documents and provider credentials must not be stored in general application tables. Store references and minimum necessary attributes with access controls and retention rules.

## 9. Commercial model

The product is intended to be more affordable than incumbent merchant offerings. Pricing must be calculated from actual acquiring/interchange/scheme/processor costs, VAT, fraud losses, chargebacks, support, hardware, connectivity and settlement economics. The previously discussed 1.50% in-person and 2.00% online rates and zero monthly subscription/rental are planning targets only, not approved tariffs or promises.

Publish transparent tiers only after written wholesale quotes and a contribution-margin model. No hidden fees; show merchants gross, fee, VAT treatment and net amounts clearly.

## 10. Quality and operational acceptance

- Unit and property tests for money arithmetic, state transitions, idempotency and fee calculation.
- Integration tests for each provider adapter using official sandbox/test credentials.
- Webhook signature, replay, duplicate, out-of-order and timeout tests.
- Database migration tests from clean and existing supported schemas.
- Browser tests on mobile viewport, Android Chrome and iOS Safari; native-device tests for any native capability.
- Accessibility, localisation, low-bandwidth and interrupted-network testing.
- Security tests for tenant isolation, session fixation, CSRF, XSS, rate limits, API-key leakage and privilege escalation.
- Reconciliation tests with provider settlement files and deliberately mismatched records.
- Backup/restore, failover, monitoring, incident and rollback exercises.
- Merchant acceptance tests with real pilot merchants after acquiring approval.
- Release evidence must name commit, build artifact digest, test results, environment, migrations, runtime health, DNS/TLS and owner acceptance.

## 11. Release stages

**Stage A — Product foundation:** brand, public site, mobile PWA, registration, secure authentication, merchant dashboard, support, API documentation and sandbox.

**Stage B — Merchant operations:** KYB workflow, payment links, invoices, catalogue, receipts, staff, transaction history, refund requests, reports and cash-ups.

**Stage C — Acquiring pilot:** one contracted and approved acquiring/sponsoring partner, merchant account binding, live credentials, certification, settlement/reconciliation, chargebacks and controlled real-money pilot.

**Stage D — In-person acceptance:** certified Android SoftPOS, terminals, device management, terminal receipts and operational support. iOS contactless only when an approved South African solution and partner route are available.

**Stage E — Scale:** additional acquiring partners, cost-based routing, larger merchant/API volumes, advanced fraud tooling, multi-currency/cross-border only after legal and partner approval, and international expansion.

## 12. Explicit non-goals until separately approved

I-PAY is not a bank, deposit-taking institution, stored-value wallet, card issuer, independent acquirer or custodian merely because those features appear in the interface. Do not enable deposits, balances representing redeemable funds, transfers, cash-out, pooled merchant funds or cross-border money movement without the required legal structure, authorised partners and approvals.

## 13. Current verified starting point and blockers

The repository already contains a payment-intent and payment-link foundation, invoice/refund/settlement routes, merchant authentication and dashboard components, and an earlier mobile/PWA workspace implementation on a separate open branch. These must be reconciled with current main before promotion.

The current main payment runtime uses the sandbox provider map. The I-PAY live activation gate is NO_GO; no active provider connection or merchant API credential binding is established in the latest inspected evidence. Existing iKhokha code is not proof of an active merchant account or live acquiring route. WAPPoint has been identified as a partnership target only; no executed agreement, certification or connected account is established.

**Production release is blocked until:** approved acquiring/sponsoring agreement; applicable regulatory/legal review and registrations; provider credentials and merchant account binding; certified channels; security review; production database migrations; verified owned runtime; public DNS/TLS; backup/restore; provider-authoritative external end-to-end payment and settlement tests; and merchant acceptance evidence.

## 14. Definition of complete

I-PAY is complete for public launch only when a real merchant can independently register, pass verification and acquiring approval, accept a real authorised payment through a certified channel, see authoritative transaction status, receive a correctly reconciled settlement into its own approved bank account, issue receipts, handle a refund/dispute, export records, manage staff and obtain support — with all security, legal, operational and partner evidence recorded.

A polished demo, successful CI, preview deployment or simulated payment is not production completion.
