# LEGACY VOICE — Release Package 1.0

**Release class:** Preview / release candidate  
**Product:** LEGACY VOICE — Your life. Your voice. Your story.  
**Source repository:** `bevanshelton-netizen/izakhono-builder`  
**Release branch:** `feature/legacy-voice-member-studio-preview`  
**Member studio route:** `/studio/`

## Package contents

This release candidate is the complete product and engineering handover for the first adult-only, invitation-only family heritage pilot.

### Experience layer
- `member-studio/index.html` — responsive member studio preview; illustrative content only.
- `member-studio/README.md` — scope, customer promises, preview boundaries and next gates.
- Public concept site: https://legacy-voice-bevan2.vercel.app

### Product, governance and technical specifications
- `MULTI-GENERATIONAL-FAMILY-HERITAGE.md` — family branches, family timeline, elders' voices, traditions, descendant experience and heritage books.
- `POSTHUMOUS-CONTINUITY-AND-GUARDIANSHIP.md` — member-directed continuity, guardian roles, verification and controlled release.
- `GENERATIONS-EXPERIENCE-EXCELLENCE-BUILD-BLUEPRINT.md` — end-to-end product, data and acceptance blueprint.
- `INTERNATIONAL-QUALITY-TRUST-AND-PRODUCT-STANDARD.md` — international quality and assurance targets.
- `PRIVATE-FAMILY-PLATFORM-ARCHITECTURE-AND-SECURITY-DESIGN.md` — proposed tenant, identity, access and security architecture.
- `ADULT-PILOT-API-CONTRACT-AND-PERMISSION-MATRIX.md` — adult-pilot API and action-level permissions.
- `ADULT-PILOT-DATA-MODEL-AND-RLS-DESIGN.md` — proposed data model and row-level security.
- `ADULT-PILOT-PRIVACY-DATA-INVENTORY-AND-RETENTION-REGISTER.md` — data inventory and retention decision register.
- `backend/SERVER-API-CONTRACT-V1.md` — versioned server API contract.
- `backend/RELEASE-GATES-AND-OPERATIONS.md` — operations, recovery, incident and pre-launch gates.
- `COMMERCIAL-OFFER-AND-UNIT-ECONOMICS.md` and `PRIVATE-FAMILY-SERVICE-AND-PRESERVATION-SCHEDULE.md` — internal commercial framework; confidential schedule must never be published.

## Intended deployment boundary

The member studio is a static, non-indexed preview. It contains no production member data and must not be treated as a functioning member service. Vercel deployment-level SSO is a developer/owner gate only; it is not member authentication.

The release candidate is not approved for public registration, family onboarding, real recordings, uploads, payments, future-message delivery, guardian activation, posthumous release, child access, AI persona or voice/likeness generation.

## Mandatory production gates

1. Provision and verify the IZAKHONO-owned runtime/source-of-truth first. External hosting remains a reversible preview/fallback.
2. Provision a dedicated LEGACY VOICE backend and storage environment. Never reuse the shared IZAKHONO WebStart database.
3. Complete authentication, verified invitations, family tenant isolation, server-enforced permissions, consent records and audit trails.
4. Implement private media ingestion, encryption, retention, export, deletion, backup and tested restore.
5. Complete privacy impact, threat-model, legal and safeguarding reviews.
6. Pass the acceptance tests in the release operations runbook.
7. Keep child access, AI identity, voice/likeness generation and posthumous release disabled unless separately approved and specifically consented.
8. Obtain explicit production release approval after evidence is recorded.

## Verified deployment position (9 December 2026)

- Existing public concept website: https://legacy-voice-bevan2.vercel.app. Vercel confirms its production deployment is READY and the alias `legacy-voice-bevan2.vercel.app` is assigned.
- Existing member-studio preview deployment: https://legacy-voice-oqmt9h0h5-bevan2.vercel.app/studio/; Vercel still reports the deployment as READY.
- A fresh Vercel deployment request was rejected by the team's free-plan daily deployment quota. The reported retry window is 24 hours from the rejection; no billing or plan change was made.
- The existing Vercel project has no Git repository connection in the current project metadata. No new production project or alias was created.
- IZAKHONO-owned SentinelX runtime check: no connected host. The enrolled owner laptop remains offline; last disconnect was 9 December 2026 at 01:46 UTC. No owned runtime was available for deployment.
- Supabase recheck: two active healthy projects (I-CONNECT and IZAKHONO WebStart) and two inactive projects. The organisation's free-plan active-project limit is still exhausted. No existing project was paused, deleted or upgraded.
- No dedicated LEGACY VOICE database has been created; no database migrations or live API routes have been applied.
- Static source-level preflight review passed 16/16 boundary predicates.
- GitHub Actions workflow `LEGACY VOICE preview boundary checks` completed successfully on 9 December 2026 (latest verified run #14, head commit `b060e8c075ab6ad19edae21b7f9fd5d1dd829a4c`; job `preview-boundary`; all steps completed successfully).
- The successful CI run validates the committed static regression checks only. It is not a penetration test, independent security assurance or production approval.
- Latest checked source remains a preview-only release candidate. No production release was made.


- Existing public concept website is available at https://legacy-voice-bevan2.vercel.app.
- Existing member-studio preview deployment was previously verified READY at https://legacy-voice-oqmt9h0h5-bevan2.vercel.app/studio/.
- A fresh deployment request was attempted against the existing Vercel project, but the Vercel API rejected it because the team's free-plan daily deployment quota has been exceeded. Retry is available after the reported 24-hour window; no plan or billing change was made.
- The existing Vercel project has no Git repository connection in the current project metadata; no new production project or alias was created.
- IZAKHONO-owned SentinelX runtime check found no connected host. The enrolled owner laptop was offline. No source-of-truth runtime was available for an owned-first deployment.
- The dedicated Supabase project has not been created because the organisation's Free plan active-project limit was reached. No existing project was paused, deleted or upgraded.

## Release decision

**Status: RELEASE CANDIDATE — PREVIEW ONLY. NOT PRODUCTION APPROVED.**

Do not represent this product as launched or operational until all mandatory production gates pass and a fresh deployment is independently verified.

## Preview regression gate

- Added `tests/preview-boundary.test.mjs` and the repository command `npm run legacy-voice:preview-check`.
- Added `.github/workflows/legacy-voice-preview-check.yml` to run the static boundary check on branch pushes and relevant pull-request changes.
- The current committed source passed a 16-condition static preflight review covering non-indexing, preview disclosures, no form submission, no camera/microphone capture, no network or browser persistence integration, no client service-role credential, private schema, RLS and server identity requirements.
- GitHub Actions run #12 for `LEGACY VOICE preview boundary checks` completed successfully; the `preview-boundary` job and its static regression-check step both passed.
- These checks are regression guards, not penetration testing, independent security assurance or production approval.
