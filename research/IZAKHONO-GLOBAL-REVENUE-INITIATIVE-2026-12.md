# IZAKHONO Global Revenue Initiative — Research & Build Brief
**Date:** 4 December 2026  
**Status:** Internal research and implementation brief — not a launch approval  
**Owner:** IZAKHONO Africa (Pty) Ltd  
**Policy:** Owned-first, externally reversible; NODE01 is software, not hardware.

## Executive decision

Build two connected revenue lines, in this order:

1. **Cash-flow line: IZAKHONO VOICE / AI Business Services.** Productise an inbound AI receptionist and lead-capture service for small businesses. Sell a paid setup plus recurring monthly service. Start with inbound calls, FAQs, appointment requests, lead qualification, missed-call recovery and human handoff. Do not begin with unsolicited AI outbound marketing calls.
2. **Scale line: IZAKHONO COMMERCE LIVE.** Extend the existing IZAKHONO AFFILIATE and CREATOR OS foundations into a global creator-to-merchant commerce network. Start with tracked product links, storefronts, merchant catalogues, campaign/commission rules and reconciliation. Add livestream shopping and checkout integrations only after the first affiliate flows are proven.

This is not a claim that either market is empty. TikTok Shop itself does not list South Africa among its supported Shop markets in its June 2026 help material. However, Plug Central is already a South African creator-commerce competitor, so the opportunity is differentiation and international expansion, not being first in all creator affiliate commerce.

## Infrastructure inventory checked

### Existing owned-first foundation
- Repository: `bevanshelton-netizen/izakhono-builder`.
- Its README defines IZAKHONO-native Builder and IZAKHONO HOST as owned-first, with GitHub as optional mirror/export rather than system of record. It explicitly says NODE01 is a logical software identity, not a physical host.
- Existing product module: `products/izakhono-voice`. Its README describes provider-neutral call orchestration, caller context, RAG, human handoff, SMS/callbacks, post-call synthesis and FORTRESS audit hooks.
- Voice production boundary document says a real SIP/telephony gateway, credentials, inbound number, webhook configuration, security review, data-protection controls and end-to-end test call are still required. It explicitly states the voice product is not production deployed.
- Existing product module: `products/izakhono-affiliate/affiliate-engine.v1.json`. It defines publisher and IZAKHONO-network modes, first-party attribution, approved offer feeds, reconciliation, fraud controls and owner approval gates. External affiliate adapters (Awin, CJ, impact.com, Rakuten, FlexOffers, ClickBank, eBay Partner Network, Tradedoubler, Partnerize and Verifone/2Checkout) are listed but disabled and require account approval/credentials.
- Existing `products/creator-os` sets a 10% platform / 90% creator default for its creator revenue administration, unless an approved written agreement overrides it. Do not automatically apply that rule to unrelated merchant-commerce products.
- Existing Vercel projects found: `izakhono-one`, `izakhono-voice`, `izakhono-cash-generation`, and `izakhono-community-connect`. The retrieved project metadata showed latest deployments in READY state for these projects, but SSO protection is enabled for all except custom domains. READY is not proof of public accessibility, production acceptance, live telephony, payment processing or customer sales.
- Supabase project inventory showed only I-CONNECT and IZAKHONO WebStart as ACTIVE_HEALTHY among the listed projects. FAISReady and Edu-Build 360 were INACTIVE. No dedicated active database for Voice or Affiliate was verified in that inventory.
- No NODE01 runtime health, public DNS delegation, TLS, backup restore, or physical-device acceptance was established by this review.

### Build rule
Do not create a duplicate voice, affiliate, creator or cash-generation platform. Inspect and extend the existing product modules and the IZAKHONO-owned Builder/Host control plane. Vercel may remain a reversible execution/preview environment while the owned runtime is validated; it must not silently become the permanent system of record.

## Market and competitor findings

### TikTok Shop gap
TikTok's June 2026 documentation describes Shop as native product sales through in-feed videos, LIVE and Showcase. Its listed Shop markets do not include South Africa. Seller Center's supported-market list likewise excludes South Africa. Official source:
- https://ads.tiktok.com/resources/help/article/tiktok-shopping-and-showcase?lang=en
- https://ads.tiktok.com/resources/help/article/set-up-tiktok-shop-using-tiktok-seller-center?lang=en

This supports a market-entry opportunity for a South African operator, but does not mean South African consumers cannot buy through other channels or that no competitors exist.

### Direct competitor to benchmark
Plug Central markets creator storefronts, merchant integrations for Shopify/WooCommerce/Wix, affiliate tracking, creator discovery, automated DMs and sales attribution in South Africa. Its public site reports 530+ creators, 5,300+ products and 561+ stores; these are vendor-reported figures, not independently audited. Its public terms state a 20% share of creator commission/click earnings. Benchmark its onboarding, tracking, merchant value proposition, creator payouts and category coverage before fixing IZAKHONO's feature or fee strategy.
- https://www.plugcentral.co.za/
- https://www.plugcentral.co.za/how-it-works/
- https://plugcentral.co.za/terms/

Other global competition includes TikTok Shop, Instagram/Facebook commerce, Shopify Shop, Whatnot, YouTube Shopping, affiliate networks and creator platforms. IZAKHONO must compete on merchant control, creator portability, transparent attribution, local payment access, multi-country settlement partners and its own owned-first infrastructure—not by copying a single social network.

### AI receptionist competition
RingCentral markets an AI receptionist at $49/month standalone with 100 minutes included on its public product page; a recent Spectrum bundle announcement quoted $39 per 100-minute bundle. Smith.ai publicly lists a free 25-call tier and a $150/month Pro tier with 75 calls. These are competitor list prices, not a guarantee of comparable features, taxes, regional availability or total cost.
- https://www.ringcentral.com/media/ai-receptionist
- https://smith.ai/pricing/ai-receptionist

The product must not compete only on low price. Initial differentiation: done-for-you setup, business-specific knowledge, appointment/lead capture, human handoff, local language testing, WhatsApp follow-up with consent, auditable call summaries and customer-owned data/export.

## Payment and monetisation route

### Phase 1 — iKhokha-first
iKhokha's official material says its online products accept South African and international debit/credit cards. The current published online rate is 2.85% for South African cards, 3.25% for international cards, 2% for instant EFT, excluding VAT; a R2.50 payout fee is listed. The gateway/API is available for custom integrations. iKhokha's help material says payouts go to the declared bank account, generally within two business days.
- https://www.ikhokha.com/pricing
- https://help.ikhokha.com/your-money/rates-and-fees/understand-your-transaction-rates-and-fees
- https://developer.ikhokha.com/
- https://help.ikhokha.com/ik-payment-gateway/how-to-get-paid-with-the-ikhokha-payment-gateway

Operational conditions:
- Use the existing IZAKHONO iKhokha merchant account only after confirming its approved business profile, product permissions, international-card setting, API credentials, settlement account, refund/dispute procedures and live transaction test.
- Price in USD for international buyers only if checkout clearly discloses the ZAR settlement/conversion outcome and the gateway's supported currency behaviour. Do not promise multi-currency settlement or local acquiring abroad.
- iKhokha documentation reviewed does not establish marketplace split payouts, escrow, creator wallet custody or global vendor disbursement. Initially charge the merchant directly or invoice the merchant; do not hold or pool third-party funds or promise automated creator payouts until a regulated payment partner and legal structure are approved.

### Stripe contingency
Stripe's global availability page currently labels South Africa as an “Extended network” market, not in the same category as its standard supported-country list. Do not assume an ordinary South African Stripe account can be opened on the same terms as a fully supported country. Confirm exact onboarding route, merchant eligibility, settlement, fees and product access before relying on it.
- https://stripe.com/global

### Revenue model — test prices, not established facts
AI Business Services:
- Starter: US$49/month, capped call minutes, FAQ answering and lead capture.
- Growth: US$99/month, higher usage, appointment requests, CRM handoff and follow-up automation.
- Managed: US$199+/month, multi-location/workflow setup and agreed service levels.
- One-time onboarding: US$99–US$299 depending on setup scope.
All prices are hypotheses for paid willingness-to-pay tests. Calculate telephony, speech, model, storage, payment, support and tax costs before setting final margins. Charge usage overages transparently and enforce caps to avoid loss-making unlimited plans.

Commerce Live:
- Creators join free at first.
- Merchant pilot: no fixed subscription during validation; charge a disclosed commission or SaaS fee only after merchant value and attribution are proven.
- Test a 5–10% platform service fee on tracked commission revenue, with creator commission set by each merchant and disclosed before promotion. This is a hypothesis; benchmark against Plug Central and global networks.
- Do not charge creators upfront to access unverified earnings or require them to buy inventory.

## Legal, privacy and operating gates

This is an operational checklist, not legal advice. Obtain South African legal/tax review before public launch and country-specific advice before entering other markets.

1. **POPIA:** establish lawful processing, clear privacy notices, data minimisation, retention/deletion schedules, operator agreements, security safeguards, data-subject request handling and breach response. Section 72 restricts cross-border transfers unless a statutory condition is met. Voice recordings/transcripts and customer/creator profiles need specific controls.
2. **Direct marketing:** POPIA section 69 restricts unsolicited electronic direct marketing, including automated calling machines. Start with inbound calls and consented callbacks; do not cold-call consumers with an AI agent. Keep proof of consent, sender identity and opt-out controls.
3. **RICA/call recording:** provide clear notice at the start of recorded calls, define purpose and retention, and confirm the lawful basis and provider responsibilities. Human handoff and emergency/urgent-call routes must work.
4. **ECTA and CPA:** provide accurate seller/service identity, full price and material terms, electronic contracting information, cancellation/refund/returns rules where applicable, complaints route and clear responsibility between platform and merchant.
5. **Payments and financial regulation:** keep payment execution and custody with approved providers. No stored-value wallet, escrow, pooled merchant settlement or cross-border money transmission until specialist South African regulatory counsel and the relevant authorised payment provider confirm the model.
6. **Tax:** account for company income tax, VAT where required, invoices and creator/affiliate income reporting. SARS's November 2026 guidance says creator and affiliate earnings are taxable and discusses the R2.3m compulsory VAT-registration threshold; obtain current advice for the actual entity and transaction flow.
7. **International expansion:** do not launch “worldwide” as a single legal market. Select country-by-country launch corridors after reviewing consumer rules, privacy, tax, sanctions, payment acceptance, refunds, telecom rules and data transfers.

Sources:
- POPIA text: https://www.justice.gov.za/legislation/acts/2013-004.pdf
- ECTA: https://www.gov.za/documents/electronic-communications-and-transactions-act
- CPA: https://www.gov.za/documents/consumer-protection-act
- SARS creator tax guidance: https://www.sars.gov.za/businesses-and-employers/small-businesses-taxpayers/social-media-influencers-and-content-creators/
- SARS VAT vendor obligations: https://www.sars.gov.za/types-of-tax/value-added-tax/obligations-of-a-vat-vendor/

## Build sequence and acceptance criteria

### Sprint 0 — verify what already exists
- Map current Voice and Affiliate source modules, routes, schemas, tests, secrets/configuration and deployment linkage.
- Confirm which project/repository is canonical and whether NODE01/IZAKHONO HOST can run the required workloads.
- Check domain ownership, public DNS/TLS, backups and restore evidence.
- No secrets copied into source control or browser code.

### Sprint 1 — paid AI receptionist pilot
- Narrow ICP: appointment-driven small businesses (initially salons, repair shops, property agencies and professional service firms); exclude high-risk medical/legal advice workflows in the first release.
- Inbound-only demo agent with business FAQ, call reason, name/contact capture, booking request, warm transfer and after-call summary.
- Add usage metering, customer dashboard, consent/notice, retention settings, incident log, billing status and manual onboarding.
- Connect one approved telephony provider and one real inbound number. Do not claim live until a real test call, handoff, recording notice, failure fallback and payment test pass.
- Pilot with 3–5 paying businesses before expanding. Measure answered calls, qualified leads, appointments, transfer success, call cost, churn and gross margin.

### Sprint 2 — affiliate/creator commerce validation
- Pilot one merchant vertical and one geography first; use South African merchants and creators as the initial cohort while accepting global visitors only where legal/payment operations permit.
- Merchant onboarding, product feed, campaign terms, unique tracking links, server-side conversion events, refunds/reversal window, creator earnings ledger and transparent payout status.
- Start with merchant-paid commissions and manual bank payouts supported by reconciled statements; automate only after the payment/legal route is approved.
- Test 5–10 merchants and 20–30 creators. Track verified conversion rate, attribution disputes, refund rate, merchant repeat rate, creator activation and contribution margin.

### Sprint 3 — livestream and global expansion
- Add shoppable live video only after demand and moderation capability are evidenced.
- Keep merchant checkout on the merchant/provider rails initially; avoid custody of funds.
- Expand one country corridor at a time, adding supported local payment and tax partners.
- Public launch requires security review, privacy/legal sign-off, tested refunds/disputes, support operations, provider SLAs, backups/restore and owner acceptance.

## Launch blockers / owner approvals

- iKhokha merchant account product enablement and successful live international-card test.
- Telephony provider, phone number, runtime secrets and approved webhook setup.
- Approved pricing, cancellation/refund terms, service-level commitments and usage caps.
- Legal review of POPIA/RICA/CPA/ECTA terms, privacy notices, data processing and cross-border flows.
- Merchant/creator agreements, commission schedule and payout process.
- Public domain/DNS/TLS and external accessibility test.
- No customer contact campaigns, funder submissions, financial commitments or public launch are authorised by this research brief alone.

## Definition of “fastest money”
The fastest route is not “launch a giant marketplace.” It is to sell a narrowly scoped, paid, inbound AI receptionist pilot using the existing Voice foundation, then use verified cash flow and learning to finance the commerce network. First revenue is only achieved when a real customer pays and the funds settle—not when a page is deployed, a lead is captured or a checkout button appears.
