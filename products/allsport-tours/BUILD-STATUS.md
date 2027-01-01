# ALLSPORT TOURS build status

**Status:** FOUNDATION_IN_PROGRESS  
**Production ready:** No  
**Public booking:** Disabled  
**Payments:** Not connected  
**Deployment:** Not performed or verified

## Completed in this branch

- Product brief and business boundaries
- Public mobile-first expression-of-interest website
- PostgreSQL domain schema for tenants, users, suppliers, evidence, commercial terms, events, packages, quote costing, customers, groups, bookings, GroupPay, payment ledger, visa workflow, traveller incidents, consents and audit
- Native IZAKHONO service architecture and API surface
- Bookability, payment, privacy and commercial safety invariants
- Deterministic static foundation self-test

## Blockers to application completion

1. Native Builder currently documents deterministic website generation and scaffold validation; arbitrary full-stack application generation is a separate capability and is not yet evidenced by its adapter.
2. No connected, operational IZAKHONO runtime target is available to apply migrations, provision identity/storage, run the API or deploy.
3. No verified domain binding, PostgreSQL endpoint, mail transport or iKhokha merchant integration is available in this build context.
4. No legal entity registration details or business bank account have been supplied yet; these are required for supplier onboarding and merchant verification, not for building the source foundation.

## Next execution order

1. Extend native Builder with a full-stack application recipe and deterministic file generation.
2. Implement tenant-scoped API and authentication adapters.
3. Add RLS policies and migration runner for PostgreSQL.
4. Add supplier evidence workflow and package BOOKABLE gate.
5. Add quote engine and margin calculation with currency/FX and fee inputs.
6. Add bookings, groups, contribution ledger and refund reconciliation.
7. Add iKhokha adapter only after merchant credentials are configured securely.
8. Add visa-support case workflow and traveller safety module.
9. Run automated unit, integration, security and end-to-end tests.
10. Deploy through IZAKHONO HOST and verify public HTTPS, backup/restore, rollback and production monitoring.

This record is intentionally explicit: source files are not a deployed platform, and a public enquiry form is not a booking engine.
