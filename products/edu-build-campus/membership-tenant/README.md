# EDU-BUILD Membership & Directory Test Tenant

This package configures **EDU-BUILD INSTITUTE SHELTON CAMPUSES** as the first institutional test tenant for the IZAKHONO Membership & Directory Engine.

EDU-BUILD is a separate institution and brand. Its tenant data, identity mappings, student records, staff records, partner records and content remain institutionally segregated from IZAKHONO and all other tenants.

## Purpose of this test

Validate that the shared IZAKHONO membership engine can serve a real online-first education institution without forcing an unsuitable generic membership model onto academic administration.

## Important institutional design

- Online-first public institutional website and admissions information.
- Student applications and student services connect to the existing EDU-BUILD Digital Campus API contract; they must not be reimplemented as generic directory forms.
- Student learning, cohorts, assignments, results and supervised workplace learning remain governed by EDU-BUILD's academic campus services.
- Student, applicant, alumnus, staff and approved workplace-partner identities are distinct institution-controlled account categories.
- Membership tiers in this test are access classifications, **not tuition products or recurring fees**.
- Tuition, registration charges, instalments and student balances remain in EDU-BUILD student finance and its iKhokha-only payment flow. The generic membership subscription engine must not invoice tuition or mark academic fees paid.
- No public student/member directory by default. Student profiles and records are private.
- The public directory is for approved workplace partners only, and publication requires explicit partner consent, a recorded signed-consent reference and institutional approval. Public location and contact channels are shown only after approval and consent.
- Qualification/programme pages are published only after the existing programme evidence and programme-specific regulatory approval gates pass. No unverified qualification is seeded.
- Physical facilities are not assumed. Workplace experience is coordinated through approved employer/industry partners, supervised evidence/logbooks and authorised assessment.

## Test tenant files

- `tenant.json`: safe, non-production tenant configuration.
- `tenant.schema.json`: JSON Schema contract.
- `site-map.json`: public website, member portal and administration route plan.
- `tenant.test.mjs`: executable tests for separation, privacy, payment boundaries and publication gates.

## Local test

From this directory:

```sh
node --test tenant.test.mjs
```

## Preview deployment

A read-only institutional preview is served by the existing IZAKHONO WebStart renderer:

`https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/webstart-site?slug=edu-build-institute-shelton-campuses`

The page now includes a searchable approved workplace-partner directory wired to the read-only public-listings API. It displays only active, approved, consenting partners; it deliberately shows an inactive empty state while EDU-BUILD remains pending. The route is a static institutional preview only. The existing WebStart renderer is now version 23 and also hosts the FORTRESS-authenticated Membership API at `https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/webstart-site?membership_api=1`. The API validates verified Supabase Auth accounts and delegates mutations to a transactional database function; public clients cannot execute that function or read membership tables directly. It does not collect applications, authenticate students, expose student records, list unapproved programmes, or initiate payments. The existing WebStart renderer was updated additively (version 22); all existing routes were preserved. The renderer is the active IZAKHONO-owned application runtime, not an external site builder.


### Institutional administrator claim

The tenant is pending until the institution claims its administrator. The first claim is restricted to a Supabase Auth account whose email is verified and exactly matches `info@edubuildshelton.org.za`. The claim is one-time, creates the tenant-scoped `tenant_admin` role, changes the tenant to active, and writes an audit event. No password, access token or student data is embedded in this repository.

The server-side API accepts the claim at `/functions/v1/webstart-site?membership_api=1` using a verified bearer token and the tenant ID recorded in `tenant.json`. The API itself performs the verified-user lookup; the database function is executable only by the trusted service role. All other emails are denied.

## Provisioning and release status

This is a configuration and integration test package. A pending test tenant record has been created in the existing IZAKHONO WebStart PostgreSQL database with tenant-scoped RLS and service-role-only table grants. No institutional user has been assigned yet. The first administrator can claim the tenant only by signing in with a verified account matching the institution's published mailbox, info@edubuildshelton.org.za. The claim is one-time, grants the tenant_admin role and is audit logged. Until that happens, administrative actions remain denied. The public directory stays closed while the tenant is pending. No domain is provisioned, no student/staff/partner records exist, no applications are collected and no payment credentials are connected. Those actions must be executed through verified IZAKHONO FORTRESS, PROVISIONER, HOST, EDGE, PostgreSQL, storage and IZAKHONO PAY services after runtime and institutional approval are verified.

The contact address in this configuration is the institution's published contact email: `info@edubuildshelton.org.za`. No private personal contact details are included.


## Campus data ownership boundary

The existing **Edu-Build Institute 360** Supabase project (`tzjnhmrvqbisiegpgxcg`) is currently inactive. This build deliberately does not reactivate it or create a second student database. Applicant, student, staff and alumni records remain owned by EDU-BUILD Digital Campus. The IZAKHONO Membership & Directory Engine stores workplace-partner records only for this tenant; its allowed member category is restricted to `workplace-partner`. The campus integration is deferred until the existing project is safely available and its actual API contract can be verified. No campus records have been copied into IZAKHONO WebStart.

## Admin console

The passwordless institutional admin console is deployed at `https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/webstart-site?slug=edu-build-admin`. It manages partner contact records, public location/contact channels and a signed-consent reference. It does not manage student enrolment, results, attendance, fees, classroom content or academic records. The first administrator claim is limited to the verified institutional mailbox `info@edubuildshelton.org.za`; no sign-in email has been sent automatically.

Before broader authentication rollout, the shared Supabase Auth project still has a leaked-password-protection warning. The admin console is passwordless, but password-based student/staff authentication must not be enabled until that security setting and the redirect/email configuration are reviewed.


## Workplace partner self-service

The passwordless partner portal is deployed at `https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/webstart-site?slug=edu-build-partner-portal`. An existing partner can request a one-time sign-in link to their registered email. The verified email must match an EDU-BUILD workplace-partner record; the server links that identity, grants the member role only when the institution has approved the record, and exposes only that partner's own profile and listings. A partner may submit a public listing with contact details and a signed-consent record reference. Every submission is private and pending until institutional moderation approves it.


The verified ownership and integration boundary for the inactive EDU-BUILD Digital Campus project is documented in [`integrations/campus-system-contract.md`](./integrations/campus-system-contract.md). That contract defines the required logical capabilities without inventing endpoints or duplicating student records.


## Public news and events

The institutional admin console now supports draft-first public news/notices and free event publishing. Only authorised tenant administrators can create and publish content/events. The public preview reads only published public content and upcoming published events. Paid event ticketing is disabled for EDU-BUILD; student-specific notices and academic information remain in EDU-BUILD Digital Campus.
