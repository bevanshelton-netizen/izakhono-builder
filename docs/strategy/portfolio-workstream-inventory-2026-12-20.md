# IZAKHONO Master Workstream and Project Register — 2026-12-20

This register reconciles the current Builder main-branch portfolio workstream registry, growth registry, marketing registry, repository inventory and the project evidence gathered in this execution pass.

## Source-of-truth rules

- The portfolio workstream registry is the grouping authority.
- The growth registry defines product audience, CTA, activation, retention, revenue and regulatory classification.
- The marketing registry distinguishes 22 current internal products.
- A product listed in a registry or source directory is not automatically a completed, active, deployed or revenue-generating product.
- Each operating product retains its own engine, brand, data, payment boundary, regulated permissions and deployment path.
- Ubuntu Folk is outside IZAKHONO.
- Edu-Build Institute / Shelton Campuses remains a separate entity; do not merge its legal, accreditation, learner, finance or customer records into IZAKHONO. ECD360 is a distinct platform.
- NODE01 remains software-defined; no hardware or disconnected-host runtime is assumed.

## Portfolio workstreams

| Workstream | Registered products | Current evidence-based status |
|---|---|---|
| Sovereign Infrastructure & Operating System | izakhono-one; izakhono-os; izakhono-builder; izakhono-code; izakhono-forge; izakhono-core; izakhono-control; izakhono-cloud; izakhono-node; izakhono-edge; izakhono-work; izakhono-tasks; izakhono-send; izakhono-domains; izakhono-access; izakhono-id; izakhono-ai-gateway; izakhono-ledger; izakhono-revenue; izakhono-pay; izakhono-clearset | Source staged across Builder and infrastructure roots. DEVICE COMMAND PR #1092 has three passing checks and a successful branch preview. WebStart/I-CONNECT Supabase projects are ACTIVE_HEALTHY; FAISReady and Edu-Build Supabase projects are INACTIVE. APP FABRIC health endpoint returns HTTP 503; 21 active public registry rows vs threshold 25. No owned production runtime cutover verified. |
| Media, Music, Entertainment & Creator Economy | kora; kora-cinema; kora-kids; yhvh-gospel-tv; allegro-vibez; allegro-radio; music-school; recording-studio; creator-os; izakhono-artist-protect | KORA homepage and status-label PRs have passing commit-scoped checks; IZA-TV station directory PR #1077 passed named CI checks. Allegro identity PR #1074 passed named CI checks. All remain unmerged; channel rights, live feeds, playback and production routes are not verified. |
| Education, Training & Qualifications | edu-build-institute; edubuild-ecd360; faisready; matric-rewrite-academy; studypal; digital-finance-academy; blockchain-digital-finance-education | Edu-Build Institute is a separate entity. ECD360 repository exists but its Supabase project is INACTIVE; PR #131 preview description is not production proof and four CI checks failed. FAISReady Supabase project is INACTIVE; external bridge probe returns HTTP 503. Other education products are registry/source entries only until individually verified. |
| Growth, Creative, Advertising & Business-Building | izakhono-create; izakhono-ads; izakhono-creative-suite; zeely-style-platform; business-websites; supercool; growth-os; the-chancellor; social-command | IZAKHONO CREATE and ADS are registered internal products; distribution defaults paused until conversion verified. The Chancellor has independent repository and open PR #67; current live route not re-verified in this pass. Remaining entries are registry/source footprints, not launch claims. |
| Commerce, Apparel & Marketplaces | izakhono-clothing; bevan-shelton; legacymart; edu-build-shop; portfolio-merch | LegacyMart independent repository has open PR #19; prior register records it as not yet public. Bevan Shelton / clothing roots exist; current sales/fulfilment routes not verified. |
| Trust, Finance, Security & Business Operations | izakhono-fortress; doxa-sure; super-accountant; financial-resilience; enterprise-trust-apis | FORTRESS independent repository exists; PR #166 NODE01 invariant failed and logs were unavailable. I-Pay is iKhokha-only; payment activation remains gated. DOXA-SURE and other finance/security products remain subject to product-specific compliance and evidence gates. |
| Work, Services & Opportunity Platforms | worknow; yenzanow; employment-recruiter-tools; international-work-readiness | WorkNow source root exists; no independent live-route or customer workflow verification in this pass. Other entries are registry-listed only. |
| Mobility, Automotive & Industrial Programmes | auto-ai; learner-driver-sa; pimp-my-old-car; shelton-motor-company; jkmr-mining | Product roots and registry entries exist; no current production deployment, commercial contract, manufacturing approval or regulated transport operation is verified. SheltonAir and Shelton Vehicle Manufacturing are separately listed in the growth registry. |

## Growth registry products (43)

The following products are explicitly represented in the current growth registry:

CONNECTA; FAISReady; KORA; ALLEGRO VIBEZ + Allegro Radio; Edu-Build Institute; Edu-Build 360 / ECD360; StudyPal / WeLearn; Matric Rewrite Academy; DOXA-SURE; The Chancellor; BEVAN SHELTON; Izakhono Africa Clothing Manufacturing; SHELTON Vehicle Manufacturing; SHELTON CAD Engineering OS; IZAKHONO Cloud / Core / Sovereign Infrastructure; IZAKHONO Containers; IZAKHONO Code; IZAKHONO PAY; SHELTON Fortress; Roaches With Attitude; SHELTONAir; JKMR Holdings; Creator OS; FAISReady v1; IZAKHONO Access; IZAKHONO ADS; IZAKHONO AI Gateway; IZAKHONO Artist Protect; IZAKHONO CLEARSET; IZAKHONO Control; IZAKHONO Core; IZAKHONO Fortress; IZAKHONO ID; IZAKHONO Intelligence; IZAKHONO Ledger; IZAKHONO Node; IZAKHONO Revenue; IZAKHONO Runner; IZAKHONO SEND; IZAKHONO Tasks; IZAKHONO WORK; IZAKHONO CREATE; IZAKHONO Domains.

## Current internal products (22)

The marketing registry explicitly lists these as internal products:
creator-os; faisready-v1; izakhono-access; izakhono-ads; izakhono-ai-gateway; izakhono-artist-protect; izakhono-clearset; izakhono-code; izakhono-control; izakhono-core; izakhono-fortress; izakhono-id; izakhono-intelligence; izakhono-ledger; izakhono-node; izakhono-pay; izakhono-revenue; izakhono-runner; izakhono-send; izakhono-tasks; izakhono-work; studypal.

## Additional named project roots / owner programmes

| Project | Source evidence | Current status |
|---|---|---|
| IZAKHONO Device Command | products/izakhono-device-command and PR #1092 | CI verified on named checks; branch preview verified; phone runtime permission/pairing not verified. |
| FAISReady | products/faisready-v1 and Downloads repository | Supabase project inactive; bridge health HTTP 503; do not restore or activate payments without owner approval. |
| I-Pay / IZAKHONO PAY | products/izakhono-pay, WebStart checkout and webhook functions | iKhokha-only strategy; actual live mode unverified; payment activation disabled pending merchant, compliance, security and test transaction proof. |
| I-Bank | products/izakhono-bank | Source root exists; no banking licence, partner-bank agreement, customer funds, live banking operation or production route verified. |
| IZAKHONO Debt Management | products/izakhono-debt-management | Source root exists; no live service or customer-data backend verified. |
| SheltonAir | Growth registry and aviation programme references | Registered programme; no current operating licence, aircraft, cargo service or live commercial route verified. |
| Shelton Freight Group | Owner programme outside the confirmed repository list | Keep NDALO excluded from active provider network; its proposal remains conditional / more evidence required. |
| THE BUSINESS OF MUSIC | products/business-of-music-campaign plus WebStart checkout/webhook and fulfilment functions | Sales page draft PR #1102; no content asset, zero verified iKhokha receipts, two test-mode orders only; delivery contract alignment in progress. |
| MONEY, MADE PLAIN | Library production package | 176-page 6 × 9 interior and both stock-specific covers technically validated; ISBN/proof/retailer acceptance outstanding. |
| FAITH PERSONIFIED | Library EPUB and later merged master | Editorial reconciliation and fresh exports outstanding; old wrong-author mockups excluded. |
| QADASH — SET APART | Library EPUB and 75-page print interior | Technical checks passed; ISBN and final cover/proof outstanding. |
| A RING DOESN'T MARRY YOU... COVENANT DOES! | Library assembled DOCX and 92-page PDF | 6 × 9 trim candidate prepared; cover, ISBN and owner proof outstanding. |
| THE ARTIST AS A BUSINESS; LET US GO BACK TO CHURCH; THE ARTS & CULTURE BUSINESS MANUAL | No canonical latest manuscript found in this retrieval | Source retrieval required; no editing or publication claims. |
| Ubuntu Folk | Separate project identity | Explicitly excluded from IZAKHONO ownership, infrastructure and portfolio register. |

## Execution priority order

1. Books and publishing: complete source retrieval, editorial reconciliation, production validation and safe checkout/delivery readiness.
2. FAISReady and I-Pay: restore service only with explicit owner approval; resolve external bridge HTTP 503, receipt reconciliation and iKhokha-only controls.
3. IZAKHONO Command Centre / Builder / NODE01 / HOST / EDGE / FORTRESS: reconcile canonical source and tests; preserve owned-first software infrastructure.
4. KORA / YHVH / IZA-TV and Allegro Vibez: finish independent media engines and verify rights, feeds, playback and delivery.
5. Edu-Build 360: recover exact CI logs and resolve backend/database gates; preserve the separate Edu-Build Institute entity boundary.
6. FORTRESS: retrieve invariant logs and repair verified defect.
7. All other registry-listed products: classify source, owner, independent engine, data, deployment path, test state and commercial gate before treating as active or ready.

## Status vocabulary

- REGISTRY_LISTED: appears in an authoritative portfolio/workstream/growth registry.
- SOURCE_FOUND: canonical repository or product root exists.
- SOURCE_RECONCILED: canonical source and portfolio copy are compared.
- CI_VERIFIED: named checks pass on the exact commit.
- PREVIEW_VERIFIED: non-production preview reports success.
- EXTERNAL_LIVE_VERIFIED: independent external route and health verified.
- OWNED_LIVE_VERIFIED: owned runtime, DNS/TLS, backup/restore and rollback gates pass.
- BLOCKED_SECURITY / BLOCKED_COMPLIANCE / BLOCKED_INFRASTRUCTURE / BLOCKED_SOURCE: explicit blocker recorded.
- OWNER_GATE: approval, credential, ISBN, merchant, legal, financial or other owner decision required.

No registry entry alone is evidence of a live product, sales, revenue, licence, customer acceptance or production deployment.
