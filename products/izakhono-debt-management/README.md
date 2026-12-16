# IZAKHONO DEBT MANAGEMENT

A compliance-first debt-management product of IZAKHONO AFRICA (PTY) LTD.

**Positioning:** Debt recovery. Built on trust.

## Product surfaces
- Public website: this directory's `index.html`.
- IZAKHONO DEBT OS: planned authenticated creditor and internal case-management workspace.
- IZAKHONO DEBT CARE: planned debtor self-service portal for statements, disputes and payment-arrangement requests.

## Initial markets
1. Education and training institutions.
2. Property managers, rental portfolios and body corporates.
3. SMEs and commercial invoice creditors.

## Current release status
This branch contains a static public-facing MVP and implementation specifications. It is not a production debt-collection system, does not accept real debtor information or payments, and does not represent that IZAKHONO or its personnel are registered with the Council for Debt Collectors (CFDC).

## Safety gates before live collections
- Verify company, director, officer and collector registration requirements with the CFDC and complete all applicable registrations.
- Obtain South African legal review of creditor mandates, permissible fees, trust-account obligations, notices, prescription controls, complaints and debt-sale restrictions.
- Implement POPIA-compliant privacy notices, lawful-basis assessment, access control, retention, data-subject request handling and breach response.
- Complete security review, audit logging, backup/restore testing and payment-provider reconciliation testing.
- Use only authorised creditor mandates and validated account records; quarantine disputed, prescribed or legally uncertain matters.
- Obtain creditor and operational acceptance before enabling production workflows.

## Build principles
- IZAKHONO-owned-first, provider-neutral and independently deployable.
- NODE01 is a logical software identity, not a physical machine.
- No tracking pixels, advertising IDs, profiling or analytics beacons.
- No production secrets or real debtor data in source control.
- No public-live claim until DNS, HTTPS, intended-content and acceptance evidence exist.

## Run locally
Open `index.html` in a browser. The page uses only local HTML, CSS and JavaScript and requires no third-party scripts or fonts.
