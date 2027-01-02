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
- The main campaign and QR record are active in the database. Campus campaign and QR records are drafts until each campus is verified. Do not use the old static QR image for tracked advertising: it points directly to the form and bypasses Lead Connect scan logging. Tracked artwork must encode the Lead Connect redirect URL.

## Commercial product boundaries

Each paying customer receives isolated customer, location, campaign, QR, lead and reporting records. Roles are owner, admin, campaign manager, lead manager, analyst and viewer. Commercial billing and paid lead distribution remain gated until pilot evidence, pricing, terms, POPIA controls and payment integration are accepted.

## Verification status

Database migration and schema grants were applied and checked. The Edge Function is deployed and source-controlled. The QR image payload was independently decoded. A live HTTP redirect from an external scanner has not yet been independently verified; do not describe dynamic redirection as end-to-end verified until that test passes.


## Customer dashboard API

The `lead-connect-dashboard` Supabase Edge Function provides a read-only workspace API for the future customer dashboard:

`GET /functions/v1/lead-connect-dashboard?customer=<tenant-slug>`

It validates the caller's Supabase access token against Auth, then requires an active `customer_memberships` record for the requested tenant. It returns 30-day scan trends, device and campaign aggregates, lead-status counts, and the tenant's campaigns, locations, and QR-code metadata. It does not return applicant contact details or student application records. Test scans are excluded. Suspended and closed customer workspaces are blocked.

The function uses the service-role key only inside the Edge Function and never returns it. Direct browser access to the private schema remains denied. The API is deployed, but no active customer memberships exist yet, so workspace access currently returns 403 until a verified customer administrator is onboarded. The dashboard interface, role-specific write actions, billing enforcement, and live HTTP integration tests remain outstanding.


The foundation migration is idempotent and seeds all 17 proposed campus records, their draft campaigns and draft QR identities. It also preserves the main institute campaign and QR as active. Campus records remain unverified and unconfirmed by default; no campus may be advertised as operational until EDU-BUILD confirms its details.


## QR resolver source control

The service-role-only `lead_connect_resolve_and_log_qr(text,text,text)` function is defined in the migration `supabase/migrations/20270102130000_source_control_lead_connect_qr_resolver.sql`. It rejects inactive or out-of-window campaigns, mismatched customer ownership, QR/campaign destination mismatches, and destinations outside the customer's approved HTTPS domains before recording a scan. Applying this migration to the target database and completing external HTTP redirect tests are still required before treating the source-controlled resolver as verified in production.
