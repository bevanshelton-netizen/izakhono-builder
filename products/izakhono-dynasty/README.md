# IZAKHONO DYNASTY VAULT — Founding Market Pilot

## Purpose

A premium **Family Continuity Operating System** proposition for family offices, established business families, private clients and professional advisers. The proposed differentiator is the DYNASTY Continuity Graph: a permission-aware map of people, responsibilities, entities, knowledge, decisions and succession dependencies. See `COMPETITIVE-POSITION.md`, `DISCOVERY-INTERVIEW-GUIDE.md` and `GO-TO-MARKET-INITIAL.md`.

The first release is a **demonstration and demand-validation product**, not a production repository for confidential family records.

## Included in this pilot

- A responsive, mobile-first premium product page and interactive demonstration.
- A product thesis for the Continuity Graph and Stewardship Rehearsal, to be validated with buyers.
- A market map and competitor review that avoids claiming wealth aggregation, document vaults or AI as unique.
- Clearly fictional sample family, property, company and archive records.
- A privacy-gated private-briefing enquiry form, disabled in the public demonstration by default.
- Explicit consent capture, input validation, a honeypot and a best-effort in-process throttle; production-grade persistent throttling remains a release gate.
- Owner-authorised enquiry retrieval.
- No financial balances, net-worth estimates, account numbers, identity documents or actual family documents are collected.
- No third-party analytics, advertising pixels, tracking cookies, external fonts or external scripts.

## Next product increments after discovery

1. Synthetic Continuity Graph with explicit links between people, roles, entities, knowledge and decisions.
2. Stewardship Rehearsal for single-person dependencies, missing handovers and readiness actions.
3. Permission-aware family knowledge assistant with source citations, only after production security and privacy gates pass.
4. Controlled onboarding and annual continuity review as a premium managed service.

## Explicitly not enabled

- Real family document uploads or storage.
- Real asset valuations or investment feeds.
- Legal, tax, fiduciary or investment advice.
- Automated transfers, payments or changes to ownership.
- Death/incapacity-triggered release of confidential material.
- AI access to customer records.
- Continuity graph over real family records or automated stewardship decisions.
- Customer account registration or production family tenancy.

Those capabilities require authenticated tenant-scoped services, encryption/key management, recovery tests, independent security review, legal review and verified operational controls.

## Security boundary

The demo data is static and synthetic. The public enquiry endpoint collects only name, organisation, business email, optional phone, enquiry category and a short message. It must not invite wealth, asset or identity-document disclosures. Enquiries are private and available only through the owner-authorised endpoint. Retention, access and deletion procedures must be operationally confirmed before public promotion.

## Run tests

```sh
node --test products/izakhono-dynasty/src/public-interest.test.mjs
```

## Commercial hypotheses (not validated prices)

| Edition | Test price |
|---|---:|
| Dynasty Private | USD 25,000 initial implementation hypothesis |
| Dynasty Executive | USD 75,000 initial implementation hypothesis |
| Dynasty Family Office | USD 150,000+ bespoke implementation hypothesis |

These are initial implementation/founding-scope hypotheses, not annual subscriptions, published offers or quotes. Any recurring annual platform, stewardship, support and recovery service must be priced separately after cost and buyer validation. Final pricing depends on scope, security assurance, legal structure, integrations, service levels and willingness-to-pay evidence.

## Pilot success criteria

- 30 qualified target organisations identified.
- 10 decision-maker demonstrations completed.
- 5 scoped proposals requested.
- 3 paid discovery/design engagements.
- No confidential family information accepted through the demo.

A positive reaction is not purchase validation. A paid engagement or signed procurement commitment is the meaningful signal.
