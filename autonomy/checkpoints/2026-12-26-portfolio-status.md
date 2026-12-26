# Portfolio Status Update — 26 December 2026 (EDU-BUILD, FAISReady, BEVAN SHELTON, THE CHANCELLOR)

## EDU-BUILD Institute
- Candidate deployment `dpl_3LXk7eSHdpnigU9LXo5zLgizvCXS` remains READY with target=null, commit `8ae515a59078f6e06e47dec4e704accfd74f4eb0`, branch `edu-build-conversion-trust-2026-12-22`.
- Existing custom-domain production deployment `dpl_4GeK7ss768RoQ9PPBRDnhu66jVWL` remains READY target production, commit `3abca3d7e145070c991a8c7202be45e9241236fb`.
- Candidate GitHub workflow runs: Vercel checks for candidate build returned success, but NODE01 Architecture Invariant workflow failed. Job logs unavailable (GitHub log endpoint returned NOT_FOUND); do not infer cause.
- No candidate promotion or domain mapping change. Admission/qualification content review still required.

## EDU-BUILD Institute 360
- Supabase project `tzjnhmrvqbisiegpgxcg` remains INACTIVE. No restoration.
- Vercel project `edu-build-360` (`prj_L492uIzXd8Zx6fqO4aaTm1MheYdP`) reports latest deployment `dpl_A3EoSsNrsvwYNpzQwrnGtcTyDCpG` READY target production, project `live=false`, SSO enabled `all_except_custom_domains`, no custom domain. This does not prove its inactive Supabase backend works.
- No promotion, database restoration or access-boundary change.

## FAISReady
- Supabase project `bsbmychzqipurpqxheuv` remains INACTIVE. No restoration.
- Vercel `faisready-site` project has READY production deployment `dpl_4VCyzfxRAwtU1mMU7C2eJ8xaBDSd`, project live=false, SSO enabled `all_except_custom_domains`.
- Separate `faisready-revenue` project has READY production deployment `dpl_4DBR6uz4WXTduF81EfaAc42kcUKy`, alias `faisready.co.za`, SSO disabled. This is a distinct public-facing deployment identity from the protected site; because Supabase is inactive, do not claim full app operation. No changes made.

## BEVAN SHELTON
- `bevan-shelton-storefront`: latest deployment `dpl_BLDH6nLgbSDMzjU1PVytUs2yzfTT` READY target production; project live=false; SSO enabled; no custom domains.
- `bevan-shelton-books`: latest deployment `dpl_4y1GLvGDNqV6RWb1M4q4UnWp2aFj` READY target production; project live=false; SSO disabled; no custom domains.
- Web crawler could not retrieve the Vercel URLs. This is not evidence of public availability or acceptance. No project live or protection changes.

## THE CHANCELLOR
- Two Vercel project identities exist: `the-chancellor` (`prj_dvn7xhXKqMTXBQAJ0n7qhwy6KxZX`) and `the-chancellor-1eiq` (`prj_AvEsZe6ZfQjSp97hw42j02MwPGMc`). Both deploy the same GitHub repository commit `9267261410ae0fd50ee3daa42c665681e973d77e`, both READY target production, both project live=false, both SSO enabled `all_except_custom_domains`, and neither has a custom domain. Treat the second as a duplicate project identity pending owner-approved consolidation; do not delete it.
- GitHub checks on commit `9267261410ae0fd50ee3daa42c665681e973d77e` passed: Production Smoke Check, IZAKHONO Production Excellence, Chancellor v1 CI, NODE01 Architecture Invariant and IZAKHONO Build to Alpha.
- This is stronger source/build evidence, but the SSO boundary and project live=false mean public release/acceptance is not established.

## Actions and exact next steps
- No project promoted, project live flag changed, SSO changed, custom domain attached, Supabase restored or paid service purchased.
- EDU-BUILD: retrieve exact NODE01 invariant failure and resolve; perform admissions content acceptance; only then assess candidate promotion.
- FAISReady/EDU-BUILD 360: keep inactive databases untouched; verify whether existing frontends are intended static/public experiences and prepare a cost-free activation plan before any restoration request.
- BEVAN SHELTON: inspect source repositories, storefront/product flows and privacy/payment boundaries; establish canonical storefront vs books project purpose before release.
- THE CHANCELLOR: preserve passing CI; identify canonical project identity and duplicate; keep SSO while project remains in controlled testing. Any public launch requires owner approval and separate domain/auth acceptance.
