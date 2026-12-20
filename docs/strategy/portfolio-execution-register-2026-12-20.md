# IZAKHONO Portfolio Execution Register — 2026-12-20 Addendum

This addendum extends the evidence-led register in this pull request. It records source, CI and publication-file checks observed on 2026-12-20. It is not a production certification or public availability statement.

## Status definitions

- SOURCE / DRAFT: implementation exists in a repository or draft pull request.
- CI VERIFIED: named automated checks passed for the exact commit listed.
- PREVIEW VERIFIED: a provider reported a successful preview build; this is not production.
- BLOCKED: a specific acceptance gate remains unresolved.
- OWNER GATE: a decision, credential, legal/commercial approval or physical proof must come from the owner.

A successful workflow or preview applies only to its named commit and scope.

## Highest commercial priority — books and publishing

| Title | Latest source evidence inspected | Technical result | Remaining gate / disposition |
|---|---|---|---|
| THE BUSINESS OF MUSIC | Library contains two promotional graphics. One graphic includes candidate iKhokha URL https://pay.ikhokha.com/izakhono/mpr/businessofmusiceb and the approved South African R149 offer. | Payment page could not be independently opened or verified. No canonical manuscript was located in the retrieved Library results. | BLOCKED: retrieve canonical latest manuscript and independently verify title-specific checkout, amount, fulfilment and merchant test transaction. Do not publish the link or claim sales until verified. Preserve approved international prices US$12 / GBP10 / EUR10. |
| MONEY, MADE PLAIN | Expanded EPUB, 176-page 6 × 9 inch print interior, cover options and production ReadMe. | EPUB ZIP/CRC integrity passed; 78 manifest items, 75 spine entries, no missing manifest targets; creator metadata is Bevan Shelton. PDF opens, has exactly 176 pages, and every page is 432 × 648 pt (6 × 9 inches). | ISBN remains pending in the EPUB and ReadMe. Select white or cream stock only when preparing final retailer proof; validate cover against chosen stock and inspect a physical proof. |
| FAITH PERSONIFIED: MY JOURNEY — LEAP ANYHOW | Expanded EPUB plus later FAITH_PERSONIFIED_MASTER_MERGED_MANUSCRIPT.docx (modified 2026-07-30). | EPUB ZIP/CRC integrity passed; 49 manifest items, 45 spine entries, no missing manifest targets; creator metadata is Bevan Shelton. | BLOCKED: editorial reconciliation. EPUB navigation ends with No Amen; later merged master TOC includes The Acts Continues and The Amen Is Not Mine. Do not call EPUB final until later master is reconciled and ebook/print exports are regenerated and revalidated. |
| QADASH — SET APART | QADASH_SET_APART_FINAL_EBOOK.epub, QADASH_ISBN_PENDING_FINAL_PUBLICATION_MASTER.docx, application pack and launch pack. | EPUB ZIP/CRC integrity passed; 40 manifest items, 38 spine entries, no missing manifest targets; metadata creator is Bevan Shelton; embedded cover visibly credits Bevan Shelton. | ISBN explicitly pending. Verify final print interior page count, generate page-count-matched full-wrap cover after ISBN assignment, then run EPUB preview and physical proof. An unrelated older promotional PNG with a different author credit is excluded from production. |
| THE ARTIST AS A BUSINESS | No canonical latest manuscript located in this Library retrieval. | Not assessed. | Locate canonical manuscript and editorial direction before editing or packaging. |
| A RING DOESN'T MARRY YOU... COVENANT DOES! | Earlier Library search surfaced November manuscript, ebook PDF, print interior and metadata references. | Not revalidated in this execution pass. | Retrieve latest canonical set, reconcile manuscript/PDF/metadata and run format/cover checks. Do not adopt unconfirmed prices. |
| LET US GO BACK TO CHURCH | No canonical latest manuscript located in this Library retrieval. | Not assessed. | Locate canonical manuscript and editorial direction. |
| THE ARTS & CULTURE BUSINESS MANUAL | No canonical latest manuscript located in this Library retrieval. | Not assessed. | Locate canonical manuscript and editorial direction. |

### Publishing release controls

- Existing prices are preserved; no prices or payment methods were changed.
- No ISBN has been invented or assigned.
- No retailer upload, retailer agreement, legal declaration, public campaign or payment activation was performed.
- EPUB integrity checks above are archive/resource checks, not a complete retailer preview, accessibility review, copyedit or proof approval.
- No publication, sales or revenue claim is made.

## IZAKHONO portfolio — repository and project evidence

Repositories visible to the connected GitHub account on this pass include izakhono-builder, Downloads (contains IZA-TV/KORA project source), allegro-vibez, edubuild-ecd360, SHELTON-FORTRESS, nextradefinx, the-chancellor and bevanshelton-netizen-legacymart. The register keeps each project's own repository, data and deployment route distinct. Ubuntu Folk remains outside IZAKHONO and is not included as an IZAKHONO project.

| Project / workstream | Exact evidence | Status and next action |
|---|---|---|
| IZAKHONO DEVICE COMMAND | Builder PR #1092 commit f09de83e9319e1036622b4409448397a778572ef; OpenAI Independence CI run 7406, NODE01 Architecture Invariant run 14621 and Device Command tests run 101 all completed successfully. Cloudflare Workers integration reported successful commit/branch preview for this commit. | CI VERIFIED + PREVIEW VERIFIED. PR remains open/unmerged. Preview is not production. Shizuku/Sui runtime permission and actual Android pairing remain unverified; privileged package mutation is intentionally not exposed. |
| IZAKHONO OTT / IZA-TV station directory | Builder PR #1077 commit 2b58958e9b2e0d0399cb2aa35315f3165c716660; Builder CI 10165, manifest validation 6041 and NODE01 invariant 14383 passed. | CI VERIFIED; draft PR open/unmerged. Does not establish live feeds, rights, playback or production availability. |
| ALLEGRO VIBEZ identity shell | Builder PR #1074 commit 0d0e8d9b0f1b01079bb5c7703fe4afb5d5c689f7; Builder CI 10160, manifest validation 6036 and NODE01 invariant 14369 passed. | CI VERIFIED; draft PR open/unmerged. Separate allegro-vibez repository also has open platform/radio/domain/artist-page PRs. No public launch or artist/partner claims inferred. |
| IZA-TV independent engine | Downloads PR #577 commit ba8642ab2ef36dc59944401b3627da2f0973887b; IZA-TV Policy Tests 475 and NODE01 invariant 1403 passed. | CI VERIFIED for source/policy scope. Draft PR targets feature/kora-yhvh-production-services-desk, not main; keep project boundary explicit. Dedicated production database, owned runtime, real stream and commercial release remain unverified. |
| KORA homepage / commercial pathways | Downloads PR #583 commit c6964c1885ee17c5bc6184d09afaa45efcf7d01f; KORA CI 417, TV CI 462, release gate 250, partner gateway 473, owned runtime 277, central alpha 605, production excellence 708, infrastructure authority 289 and NODE01 invariant 1315 all passed. | CI VERIFIED; non-draft PR open/unmerged. No production deployment or payment activation. |
| KORA live-status labels | Downloads PR #582 commit a8ef468810c6731de7c30d192d054c5afe12db40; KORA CI 412, TV CI 452, release gate 245, partner gateway 468, owned runtime 272, central alpha 600, production excellence 700, infrastructure authority 286 and NODE01 invariant 1302 all passed. | CI VERIFIED; PR open/unmerged. Makes unverified channels standby; does not prove any channel is broadcasting. |
| EDU-BUILD 360 | Private repository PR #131 commit 827ab5ae47eaa5247d0da7ccbaf3448616be993d; PR description reports successful preview, but ECD360 Security CI 300, Production Excellence 180, NODE01 invariant 108 and Build to Alpha 248 all completed with failure. | BLOCKED. Workflow job-log endpoint returned HTTP 404 BlobNotFound in this session, so precise failure cause is not established. Do not infer or patch a cause without logs. Dedicated database remains an independent owner/infrastructure gate. |
| FORTRESS CI repair | Private repository PR #166 commit 4625a6620140f307d996e37526acb94ff2b73b3e; NODE01 Architecture Invariant run 1031 failed. | BLOCKED. Workflow job-log retrieval returned HTTP 404 BlobNotFound; exact cause unavailable. PR is stacked on PR #162 feature branch. Do not merge either until checks pass. |
| NEXTRADEFINX | Repository metadata currently reports Public; open PRs #15–#10 include position validation, ingestion/storage, simulation/monitoring and portfolio engines. | SECURITY HOLD inherited from register v1: resolve public/private mismatch before controlled-beta seed data or sensitive material. No visibility change made. |
| IZAKHONO Command Centre / Builder / NODE01 / HOST / EDGE / DEPLOY | Builder contains many independent open PRs, including #917, #996, #986, #991, #989, #859 and #838. | SOURCE / DRAFT. Maintain NODE01 as software identity. Review each workstream against current main and owner-owned runtime authority; do not infer a production host or merge duplicate/stale branches. |
| FAISReady / I-Pay | Builder PRs include #990, #992, #993 and #975; FORTRESS repo includes partner-led financial foundations. | SOURCE / DRAFT. Keep iKhokha-only gateway policy. Payment activation remains disabled until merchant readiness, compliance, security and test transactions are evidenced. |
| The Chancellor | Independent repository has open PR #67 for brand-specific visual refinement. | SOURCE / DRAFT; preserve independent identity and deployment path. |
| LegacyMart | Independent repository has open PR #19 for visual rollout. | SOURCE / DRAFT; no customer or commerce readiness inferred. |
| Other portfolio projects | Repository inventory and open-PR discovery found additional project workstreams in Builder, Downloads and FORTRESS. | Continue canonical mapping and branch/test review; do not create duplicate engines or treat open PRs as accepted implementation. |

## Current owner gates and blockers

1. THE BUSINESS OF MUSIC: provide/locate canonical manuscript and complete independent verification of the candidate iKhokha checkout, including amount, product identity, fulfilment and a test transaction.
2. FAITH PERSONIFIED: approve the later merged master as the editorial source of truth, then reconcile the differing chapter structure and regenerate publication exports.
3. MONEY, MADE PLAIN: complete ISBN decision and retailer proof workflow; choose paper stock before final cover selection.
4. QADASH: obtain official ISBN and confirm final print page count before full-wrap cover production.
5. EDU-BUILD: recover failed workflow logs and resolve failures based on exact evidence; keep dedicated database separate and inactive until authorised.
6. FORTRESS: recover invariant job logs and repair only the verified defect on its existing non-production branch.
7. NEXTRADEFINX: resolve repository visibility/security hold through an explicitly authorised owner action.
8. No paid/inactive infrastructure, billing, DNS, production runtime, public route, live payment or legal/commercial commitment was changed.

## Execution policy

Continue with focused changes on non-production branches, run relevant tests and security checks, and update this register with exact commit/run evidence. Never merge, promote, publish, activate payments, alter DNS, incur spend or claim a product is live without the specific approval and proof required.
