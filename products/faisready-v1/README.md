# FAISReady v1

FAISReady v1 is a mobile-first South African regulatory-exam preparation launch product built to run inside the owner-controlled IZAKHONO WORK workspace.

## Included

- RE1, RE3, RE4 and RE5 preparation sections
- Mobile-first blue, white and gold interface
- Learner course selection
- Interactive mock quiz with local scoring
- Readiness/progress dashboard
- Learner launch-list form
- Employer/team enquiry form
- Institutional pilot enquiry option
- Local browser lead storage and CSV lead export
- Direct iKhokha Buy Button checkout for RE5 Complete Preparation at R299
- Follow-up-only or gated payment routes for RE1, RE3, RE4 and the RE1 + RE5 bundle

## Local run

Open `index.html` directly, or serve the project through IZAKHONO WORK preview.

Expected owner preview:

`http://127.0.0.1:9393/preview/FAISReady-v1/`

## Data boundary

This launch build keeps quiz history and a local lead copy in the browser's localStorage. Learner and institutional enquiries are also sent through the existing IZAKHONO gateway-event function and stored in a FAISReady-specific, server-side table in the active IZAKHONO WebStart resilience database. Both forms require explicit contact consent. This is a resilient intake path, not yet the NODE01-authoritative production CRM.

Before public production, connect the approved owner-controlled persistence layer, verify the public route and data-retention controls, and test backup/restore and end-to-end lead delivery. The WebStart copy is an external resilience layer and must remain reversible.

## Payment boundary

The RE5 Complete Preparation button links directly to the recorded iKhokha Buy Button at R299. This is a payment handoff; it is not proof that a customer has paid, and it does not currently trigger automatic learner entitlement.

Current state:

- `RE5_DIRECT_CHECKOUT_LINKED=true`
- `AUTOMATED_ENTITLEMENT=false`
- `OTHER_CHECKOUTS_ACTIVE=false`

RE1 Complete Preparation (R399), RE1 + RE5 Bundle (R549), and RE3/RE4 preparation pathways remain follow-up-only or gated until their exact production checkout destinations and commercial controls are recorded and approved. Do not describe those routes as live checkout.

The paid-learner fulfilment implementation is under controlled review in the FAISReady fulfilment pull requests. Its PostgreSQL migrations, notification recovery and tests are not yet connected to a production database or live mail service. Do not promise automatic post-payment access until iKhokha verification, settlement reconciliation, production mail, protected learner access and the full end-to-end acceptance test have passed.

See `PAYMENT-INTEGRATION.md` and `PAID-LEARNER-FULFILMENT.md` for the detailed gates.

## Claims boundary

FAISReady is an independent preparation product. It must not imply FSCA endorsement, guaranteed exam results, guaranteed passes or official exam administration.

## Current launch purpose

The goal of this version is to generate demand and leads while the payment-verification and production fulfilment layers are completed safely.

## Owner portal and merchandise

- Public owner route: `/owner/`
- Authentication: IZAKHONO Core project `faisready`; no owner password is embedded in browser source.
- Administrative CRM data is proxied server-side so `CRM_ADMIN_TOKEN` never enters the browser.
- Merchandise catalogue: `merch.json`.
- Merchandise orders enter the FAISReady-scoped IZAKHONO CRM pipeline through the server-side ingest token.
- A merchandise cart/order request is not payment confirmation.
- Merchandise checkout links remain fail-closed until an exact approved iKhokha production route is recorded.
- Run `PROVISION-FAISREADY-OWNER.sh` as root on the authorised NODE01 software runtime to create the initial owner account and fail-closed runtime environment.

## Owned publication

FAISReady includes a NODE01 container contract in `.izakhono.json`. The commercial readiness endpoint is `/readiness`. It returns `commercial_ready=true` only when the NODE01 runtime has owner authentication and CRM order intake provisioned and the explicit commercial readiness flag is enabled after final acceptance.
