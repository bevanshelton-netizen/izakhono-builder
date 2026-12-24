# IZAKHONO Alias and Release Gate Review — 24 December 2026

## Vercel alias findings
- KORA: custom domain streamkoraafrica.com is assigned to READY production deployment dpl_Hw8gnqXk7Yi2uaKYxmSmZZT8obgY (commit 97473dbb..., bookstore iKhokha checkout change). The newer IZA-TV feature branch deployment dpl_yURCR1FnPhne96qwRefAgxvBRz5N is READY but target=null and has only its feature-branch preview alias. It is not the current custom-domain release.
- Allegro Vibez: allegrovibez.com and www.allegrovibez.com are aliases of READY production deployment dpl_8uxGRAF3iwfFULH4iEBC1Q2xBws3 (main branch).
- IZAKHONO NAV: custom domain nav.izakhono.africa is verified and attached to the project, but list_aliases returned no alias.
- IZAKHONO PAY: custom domain pay.izakhono.africa is verified and attached to the project, but list_aliases returned no alias.
- Project-level live flags remain false for KORA, NAV and PAY in the inspected Vercel responses. Do not interpret domain verification or a READY build as a live customer-facing service.

## Release gate
- KORA/IZA-TV newer preview has not been promoted to the custom domain.
- NAV and PAY need production alias/release verification.
- No aliases were assigned, deployments promoted, domains changed, or payment settings activated.
- Continue with route health, acceptance tests, correct release target and owner-gated production promotion.
