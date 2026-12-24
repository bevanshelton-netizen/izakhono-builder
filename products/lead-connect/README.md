# IZAKHONO LEAD CONNECT

A multi-tenant customer acquisition, QR campaign, lead routing and conversion platform. EDU-BUILD Institute Shelton Campuses is the founding pilot customer; it remains a separate organisation and owns its brand, education content and student relationships.

## Pilot rules

- QR codes are advertising assets, not application forms.
- EDU-BUILD pilot QR destinations lead to the official website application form: https://edubuildshelton.org.za/form/
- Campaign parameters identify source, medium, campaign and creative/campus.
- No campus is advertised as operational until its status, address, contact details and course offering are verified.
- Student application data stays in EDU-BUILD's official application process unless an authorised integration and lawful data-sharing basis are approved.
- The platform records QR scan events without storing raw IP addresses or precise geolocation.

## Architecture

- Existing IZAKHONO I-CONNECT project: multi-tenant control plane and backend.
- Private PostgreSQL schema: `lead_connect`.
- Public QR redirect Edge Function: `lead-connect-redirect`.
- Internal RPC: `lead_connect_resolve_and_log_qr`, executable only by `service_role`.
- Existing IZAKHONO Builder repository is the source-controlled implementation home.

## Initial pilot records

- Customer: `edu-build-shelton`
- Campaign: `edu-build-pilot-main`
- QR identity: `edu-build-main`
- Campaign destination: official EDU-BUILD application form with UTM tracking.
- Initial campaign and QR record are active in the database. The direct QR image is separately supplied as a scan-tested static fallback.

## Commercial product boundaries

Each paying customer receives isolated customer, location, campaign, QR, lead and reporting records. Roles are owner, admin, campaign manager, lead manager, analyst and viewer. Commercial billing and paid lead distribution remain gated until pilot evidence, pricing, terms, POPIA controls and payment integration are accepted.

## Verification status

Database migration and schema grants were applied and checked. The Edge Function is deployed and source-controlled. The QR image payload was independently decoded. A live HTTP redirect from an external scanner has not yet been independently verified; do not describe dynamic redirection as end-to-end verified until that test passes.
