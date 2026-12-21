# FAISReady v1

FAISReady v1 is a mobile-first South African regulatory-exam preparation launch product built to run inside the owner-controlled IZAKHONO WORK workspace.

## Included

- RE1, RE3, RE4 and RE5 preparation sections
- R399 launch-offer positioning
- mobile-first blue, white and gold interface
- learner course selection
- interactive mock quiz with local scoring
- readiness/progress dashboard
- learner launch-list form
- employer/team enquiry form
- institutional pilot enquiry option
- local browser lead storage
- CSV lead export
- RE5 R299 direct iKhokha handoff only; automated entitlement and reconciliation remain disabled

## Local run

Open `index.html` directly, or serve the project through IZAKHONO WORK preview.

Expected owner preview:

`http://127.0.0.1:9393/preview/FAISReady-v1/`

## Data boundary

This launch build keeps quiz history and a local lead copy in the browser's localStorage. Learner and institutional enquiries are also sent through the existing IZAKHONO gateway-event function and stored in a FAISReady-specific, server-side table in the active IZAKHONO WebStart resilience database. Both forms require explicit contact consent. This is a resilient intake path, not yet the NODE01-authoritative production CRM.

Before public production, connect the approved owner-controlled persistence layer, verify the public route and data-retention controls, and test backup/restore and end-to-end lead delivery. The WebStart copy is an external resilience layer and must remain reversible.

## Payment boundary

The RE5 Complete Preparation R299 button is a direct handoff to the recorded iKhokha Buy Button; payment is processed by iKhokha, not by FAISReady itself. No other checkout is active. The R399 offer is presented as a launch-list/follow-up route only.

A successful handoff or browser return is not payment verification. Automated entitlement remains disabled until notification authenticity, amount/reference matching, idempotency, settlement reconciliation and refund handling pass the payment launch checklist in `PAYMENT-INTEGRATION.md`.

## Claims boundary

FAISReady is an independent preparation product. It must not imply FSCA endorsement, guaranteed exam results, guaranteed passes or official exam administration.

## Current launch purpose

The goal of this version is to start generating measurable demand and leads immediately while the payment and production-service layers remain safely gated.


## Owner portal and merchandise

- Public owner route: `/owner/`
- Authentication: IZAKHONO Core project `faisready`; no owner password is embedded in browser source.
- Administrative CRM data is proxied server-side so `CRM_ADMIN_TOKEN` never enters the browser.
- Merchandise catalogue: `merch.json`.
- Merchandise orders enter the FAISReady-scoped IZAKHONO CRM pipeline through the server-side ingest token.
- A merchandise cart/order request is not payment confirmation.
- Merchandise checkout links remain fail-closed until an exact approved iKhokha production route is recorded.
- Run `PROVISION-FAISREADY-OWNER.sh` as root on NODE01 to create the initial owner account and fail-closed runtime environment.

## Owned publication

FAISReady now includes a NODE01 container contract in `.izakhono.json`. The commercial readiness endpoint is `/readiness`. It returns `commercial_ready=true` only when the NODE01 runtime has owner authentication and CRM order intake provisioned and the explicit commercial readiness flag is enabled after final acceptance.
