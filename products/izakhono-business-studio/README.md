# IZAKHONO Business Studio

**From idea to operating business.**

This product combines the strongest patterns observed in AI startup-idea tools and AI website builders into the IZAKHONO Business Creation Engine.

## MVP flow

**IDEA → OPPORTUNITY SCORE → BUSINESS BLUEPRINT → BRAND → WEBSITE → DOMAIN → EMAIL → PAYMENTS → CRM → MARKETING → PROVISIONING**

The front end is deliberately zero-dependency so the workflow can be demonstrated without provider lock-in. Production AI, domain, payment, mail and hosting adapters remain behind IZAKHONO-owned orchestration contracts.

## Competitive benchmark incorporated

- AI website generation should move from a business description to a usable responsive site quickly.
- AI opportunity discovery should search a large idea space, but IZAKHONO adds scoring for pain, revenue, MVP speed and strategic fit.
- Domain/hosting/email should be treated as one provisioning workflow instead of separate technical chores.

## Product modules

- **Idea Foundry** — discover and rank opportunities.
- **Business Blueprint** — turn the selected opportunity into a build specification.
- **Brand Studio** — generate positioning, name direction, colours and messaging.
- **Website Factory** — generate the site structure, copy and conversion blocks.
- **Provisioner** — domain, DNS, SSL, hosting and mail workflow.
- **Commerce** — catalogue, payments, invoices and order flow.
- **Growth** — SEO, social, campaigns and CRM follow-up.
- **FORTRESS** — identity, security, audit and owner-gated operations.

## Ownership rule

IZAKHONO owns the control plane, source-of-truth state, business logic and provisioning workflow. External providers are replaceable adapters.

This MVP is a product/workflow prototype. It must not be represented as a public production deployment until runtime, HTTPS, DNS/TLS, security, integration and acceptance evidence are verified.


## iK Pay API provider adapter

`ikhokha-pay-api.ts` implements the official iKhokha iK Pay API payment-link contract for use by the central IZAKHONO PAY provider router. It is server-only and uses the official Application ID / Application Secret HMAC-SHA256 signing scheme.

- Create links at `POST /public-api/v1/api/payment`, with the exact amount in minor units, currency, unique `externalTransactionID`, and callback/success/failure URLs.
- Accept a create response only when `responseCode=00`, the returned external transaction ID matches, and the returned payment URL uses `https://securepay.ikhokha.red`.
- Verify callback signatures using the callback URL pathname plus the canonical JSON payload, and compare the signed application ID, external transaction ID, payment-link ID and response code.
- After a valid callback, independently query `/public-api/v1/api/getStatus/external` and match payment-link ID and exact expected amount before any order is marked paid. A browser return is never proof of payment.
- The iKhokha status response does not echo a currency field; the order's currency remains fixed in IZAKHONO's immutable order record and is checked against the originally requested market/currency.
- The adapter never writes entitlements, fulfils orders, or stores credentials. Central IZAKHONO PAY remains responsible for provider routing, durable order state, reconciliation and fulfilment.

### Merchant credential setup

The account owner must generate the Application Key and Application Secret in the iK Dashboard under **Integrations → Payment API**. Supply them only through the central IZAKHONO PAY server's secret manager as separate secret bindings (Application ID and Application Secret). Never paste the secret into ChatGPT, source code, browser JavaScript, GitHub issues, logs, or a public environment file. Rotate the secret if it is exposed.

### Activation gates

The adapter is code-only until central IZAKHONO PAY wires it into its provider router and callback endpoint, secrets are securely provisioned, the account's iK Pay API access is confirmed, and the merchant completes a controlled test payment. USD remains disabled for Topic PDFs until iKhokha confirms the account's USD collection/settlement capability and a complete USD test verifies the exact currency end to end. Do not switch production mode or activate real payments without owner approval.
