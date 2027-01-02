# ALLSPORT TOURS build status

**Status:** FOUNDATION_IN_PROGRESS  
**Production ready:** No  
**Public booking:** Disabled  
**Payments:** Not connected  
**Deployment:** Not performed or verified

## Completed in this branch

- Product brief and business boundaries
- Public mobile-first expression-of-interest website
- PostgreSQL baseline schema and ordered migrations 0001–0005 for tenants, users, suppliers, evidence, commercial terms, events, packages, quote costing, customers, groups, bookings, GroupPay, payment ledger, visa workflow, traveller incidents, consents and audit
- Native IZAKHONO service architecture and API surface
- Bookability, payment, privacy and commercial safety invariants
- Deterministic static foundation self-test
- Node.js API foundation with RS256 IZAKHONO AUTH token verification and tenant-user role binding
- Tenant-scoped supplier, evidence verification, supplier commercial terms and supplier approval workflows
- Event catalogue, public bookable-package catalogue, customer records and booking intake
- Quote calculation, owner margin approval, component verification and package bookability gates
- Group travel and contribution allocations with over-allocation prevention
- Visa-support case and traveller-incident workflows
- PostgreSQL row-level security policies, including transaction-scoped tenant isolation for public enquiry inserts
- Public enquiry collection fails closed until an approved privacy-notice version is configured and the visitor acknowledges the notice; draft notice is explicitly marked for owner/legal review
- Automated domain, HTTP parsing, JWT and API syntax tests
- Mobile-first private operations workspace source for enquiries, supplier prospects, booking records and aggregate operations metrics
- Token held in page memory only, same-origin API requests, no browser persistence, role-specific panel failure handling, and a manual disconnect/page-close token clear
- Operations workspace static security/structure checks wired into the product validation command

## Additional operations workspace boundary

The operations workspace is source-complete as a first read/controlled-prospect interface, but is not yet runtime-integrated. It expects the API to be reverse-proxied on the same origin at `/api`, and requires a valid IZAKHONO AUTH token. It does not persist tokens, upload supplier documents, approve suppliers, create packages, accept bookings, or collect payments. Role checks remain server-side. No AUTH issuer/key/audience or API origin binding has been verified, so the workspace must remain inaccessible to public visitors and must not be described as live.

## Blockers to application completion

1. The native Builder currently documents deterministic website generation and scaffold validation; this API application has been authored as a portable product source package, but native Builder full-stack generation is not yet evidenced.
2. No connected, operational IZAKHONO runtime target is available to apply migrations, provision identity/storage, run the API or deploy.
3. No verified domain binding, PostgreSQL endpoint, IZAKHONO AUTH public-key/issuer/audience binding, private object storage, mail transport or iKhokha merchant integration is available in this build context.
4. No legal entity registration details or business bank account have been supplied yet; these are required for supplier onboarding and merchant verification, not for building the source foundation.
5. Payment intent, signed iKhokha webhook, settlement reconciliation, refunds, notification delivery and full booking confirmation flows remain unimplemented.

## Next execution order

1. Connect the product to IZAKHONO AUTH and provision the owner/staff identities.
2. Provision PostgreSQL through IZAKHONO DATA and apply migrations 0001–0004 with least-privilege roles.
3. Bind private object storage for supplier evidence and travel documents.
4. Bind the private operations workspace to verified IZAKHONO AUTH and same-origin API routing; then complete package, customer, booking, GroupPay and supplier evidence screens in the PWA.
5. Implement iKhokha payment intent, signed webhook, settlement reconciliation and refund handling after merchant onboarding.
6. Implement booking confirmation, supplier due-date controls, customer notices and itinerary/document delivery.
7. Complete privacy, security, abuse, tenancy, integration and end-to-end tests.
8. Deploy through IZAKHONO HOST and verify public HTTPS, backup/restore, rollback and production monitoring.

This record is intentionally explicit: source files are not a deployed platform, and a public enquiry form is not a booking engine.
