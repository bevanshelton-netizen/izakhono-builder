# IZAKHONO Portfolio Execution Continuation — 2026-12-20

This continuation updates the draft evidence-led portfolio register with work completed after the initial addendum. It is documentation only.

## Newly opened / updated review branches

| PR | Project | Change | Evidence / status |
|---|---|---|---|
| #1092 | IZAKHONO DEVICE COMMAND | Shizuku AIDL transaction-ID correction | Three workflow checks passed: OpenAI Independence CI, NODE01 Architecture Invariant and Device Command tests. Cloudflare branch preview reported success. Runtime Shizuku permission/pairing remains unverified. |
| #1096 | Portfolio register | 2026-12-20 portfolio, infrastructure and publishing evidence addenda | Draft, stacked on the existing portfolio-register review branch. Documentation only. |
| #1102 | THE BUSINESS OF MUSIC campaign | Gate purchase CTA pending verified iKhokha checkout and ebook delivery | Draft. Business of Music Revenue Validation run 10 passed; NODE01 Architecture Invariant run 14721 passed; OpenAI Independence CI run 7457 passed. Builder CI run 10368 and Application Manifest Validation run 6244 were still queued at the last observation. |
| #1103 | APP FABRIC external probe | Check registry_public_platform_count rather than the bridge-adapter map size | Draft. Preserves the >=25 active-public-platform threshold. CI had not yet returned a run at the last observation. |
| #1100 | THE BUSINESS OF MUSIC duplicate sales-page path | Closed as superseded | It modified an unused root folder, not the canonical campaign path. No merge or deployment. |

## THE BUSINESS OF MUSIC — canonical campaign path

The canonical source is products/business-of-music-campaign, which contains the interactive five-question assessment, sales page, campaign plan, iKhokha payment normalization, sales-confirmation tests, delivery contract and fail-closed delivery adapter.

The dedicated revenue-validation workflow previously passed (run 1). The dedicated GitHub Pages deployment workflow failed twice:
- Run 2, 2026-10-22: Configure Pages failed with “Get Pages site failed … Not Found”.
- Run 13, 2026-11-02: Configure Pages failed with the same Not Found error.

The repository's Pages site is not enabled/configured for that workflow. No successful GitHub Pages deployment is established. The campaign notes also reference a Vercel URL, but it could not be independently opened; no Vercel deployment was used or claimed.

The canonical campaign page previously exposed three live iKhokha links and said “Instant digital purchase”. Given the missing delivery asset and absence of verified receipts, draft PR #1102 removes the checkout links, disables the purchase controls, removes the instant-delivery claim, marks the page noindex/nofollow and updates the acceptance test. The R149 price and interactive assessment remain. The Pages deployment workflow triggers only on push to main, not on this draft PR.

## Business of Music payment and fulfilment evidence

Read-only WebStart database inspection found:
- No row in business_of_music_assets.
- Two paid orders, both test_mode=true and fulfilment_status=ready.
- Zero iKhokha receipts for platform_slug=business-of-music.

The deployed fulfilment functions require a verified, signature-valid iKhokha receipt for R149 ZAR, a non-test paid order and a versioned content asset. They create a 30-minute one-time token and require unused/unexpired token state before returning the ebook. This is a meaningful backend foundation, but it is not evidence of a live purchasable/deliverable product.

The candidate checkout URL could not be independently opened. Do not activate or publish it until the canonical manuscript is packaged as a versioned asset and an authorised iKhokha test transaction verifies the full receipt-to-download path.

## APP FABRIC live health

A fresh rerun of the external bridge probe on 2026-12-20 returned HTTP 503 from the deployed WebStart function endpoint. The rerun job log confirms curl exit code 22 / HTTP 503.

Deployed Edge Function source version 16 shows that the GET health route queries active public rows in iz_portfolio_growth_platforms and then probes the owned Fabric OPTIONS endpoint. The external OPTIONS probe is caught and represented as fabric_bridge=false; the route returns HTTP 503 when the registry database query throws. Supabase unified-log query returned a backend error, so the exact runtime database exception is still unavailable.

The deployed response code currently sets:
- public_platform_count = 11 configured fabric bridge adapters.
- registry_public_platform_count = 21 active public registry rows (confirmed by aggregate SQL).

The existing CI release threshold is >=25. PR #1103 changes the probe to check registry_public_platform_count >=25, preserving the threshold. The current registry is four below the threshold even before the unresolved HTTP 503 is cleared. Do not add placeholder platform records or weaken the threshold to force a pass.

## Publishing file checks added

- MONEY, MADE PLAIN: 176-page 6 × 9 interior validated; white and cream cover PDFs each match their documented one-page full-wrap dimensions.
- QADASH — SET APART: 75-page 6 × 9 print interior validated; EPUB metadata and embedded cover identify Bevan Shelton; ISBN remains pending.
- FAITH PERSONIFIED: current embedded EPUB cover identifies Bevan Shelton; older mockups with Bevan Harris and placeholder ISBN are excluded. July 29 EPUB and July 30 merged master differ in chapter structure and must be reconciled.
- A RING DOESN'T MARRY YOU... COVENANT DOES!: 92-page print PDF is 1.1622 pt taller than 6 × 9. A local crop-only 6 × 9 QA candidate was generated; text extraction is unchanged, but owner visual proof and matching cover/ISBN remain outstanding.

## Current infrastructure boundaries

- WebStart and I-CONNECT report ACTIVE_HEALTHY in Supabase control plane; application routes and payments are not thereby certified.
- FAISReady and Edu-Build Institute 360 report INACTIVE. No restore or spend.
- WebStart and I-CONNECT linter findings remain in the infrastructure review document. No grants, RLS, Auth settings or database schema changed.
- I-CONNECT has deployed Stripe-named functions despite the iKhokha-only policy. They were not used or modified; review call paths and keep them out of approved routing.
- Ubuntu Folk remains independent and outside IZAKHONO.
- NODE01 remains a software-defined identity, not a physical runtime dependency.

## Safety record

No PR was merged. No production deployment, GitHub Pages enablement, Vercel deployment, DNS change, payment activation, customer communication, database mutation, security permission change, project restoration, billing change or legal/commercial commitment occurred.
