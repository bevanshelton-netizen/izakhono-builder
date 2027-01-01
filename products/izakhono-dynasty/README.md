# IZAKHONO DYNASTY VAULT — Founding Market Pilot

## Purpose

A premium family-continuity and legacy-management proposition for family offices, established business families, private clients and professional advisers.

The first release is a **demonstration and demand-validation product**, not a production repository for confidential family records.

## Included in this pilot

- A responsive, mobile-first premium product page and interactive demonstration.
- Clearly fictional sample family, property, company and archive records.
- A privacy-conscious private-briefing enquiry form.
- Explicit consent capture, input validation, a honeypot and rate limiting.
- Owner-authorised enquiry retrieval.
- No financial balances, net-worth estimates, account numbers, identity documents or actual family documents are collected.
- No third-party analytics, advertising pixels, tracking cookies, external fonts or external scripts.

## Explicitly not enabled

- Real family document uploads or storage.
- Real asset valuations or investment feeds.
- Legal, tax, fiduciary or investment advice.
- Automated transfers, payments or changes to ownership.
- Death/incapacity-triggered release of confidential material.
- AI access to customer records.
- Customer account registration or production family tenancy.

Those capabilities require authenticated tenant-scoped services, encryption/key management, recovery tests, independent security review, legal review and verified operational controls.

## Security boundary

The demo data is static and synthetic. The public enquiry endpoint collects only name, organisation, business email, optional phone, enquiry category and a short message. It must not invite wealth, asset or identity-document disclosures. Enquiries are private and available only through the owner-authorised endpoint. Retention, access and deletion procedures must be operationally confirmed before public promotion.

## Run tests

\`\`\`sh
node --test products/izakhono-dynasty/src/public-interest.test.mjs
\`\`\`

## Commercial hypotheses (not validated prices)

| Edition | Test price |
|---|---:|
| Dynasty Private | USD 25,000 |
| Dynasty Executive | USD 75,000 |
| Dynasty Family Office | USD 150,000 |

Prices are interview stimuli, not published offers or quotes. Final pricing depends on scope, security assurance, legal structure, integrations, service levels and willingness-to-pay evidence.

## Pilot success criteria

- 30 qualified target organisations identified.
- 10 decision-maker demonstrations completed.
- 5 scoped proposals requested.
- 3 paid discovery/design engagements.
- No confidential family information accepted through the demo.

A positive reaction is not purchase validation. A paid engagement or signed procurement commitment is the meaningful signal.
