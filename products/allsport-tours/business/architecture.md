# ALLSPORT TOURS — application architecture

## Trust boundaries

Public users can read published event/destination/package-interest content and submit enquiries. Public traffic cannot read customer, supplier evidence, costs, payment, passport or incident records. All operational writes require authenticated staff roles and server-side authorization.

## Native service map

- Web/PWA: IZAKHONO Builder-generated mobile-first application.
- Runtime: IZAKHONO HOST; no default Vercel/Cloudflare/Hercules dependency.
- Data: IZAKHONO DATA / PostgreSQL.
- Identity: IZAKHONO AUTH with tenant-scoped role claims.
- Security: FORTRESS default-deny policy, rate limits, CSRF, secure sessions, audit.
- Files: IZAKHONO object storage; private evidence and travel documents encrypted at rest.
- Payments: IZAKHONO PAY adapter; iKhokha preferred; signed webhook verification and idempotency required.
- Messaging: IZAKHONO MAIL/SMS adapters, only after verified configuration.
- Observability: IZAKHONO OBSERVE, redacted logs and actionable alerts.

## Critical invariants

1. No package reaches BOOKABLE unless its event ticket rights, all required supplier approvals, inventory, cost quote, visa feasibility, customer terms and owner approval are present and current.
2. An unverified supplier cannot be attached to a bookable package.
3. Commission, resale and territory rights must be evidenced in a current written agreement.
4. No customer payment can be treated as unrestricted company cash before supplier obligations, refunds and reconciliation are accounted for.
5. GroupPay allocations are bookkeeping obligations, not lending or credit.
6. Passport/document access is least-privilege, time-limited and audited.
7. Visa support is administrative assistance only; decisions belong to official authorities and qualified professionals.
8. Payment webhooks are signed, idempotent and reconciled against provider references.
9. Owner can see all business functions; customer entitlements are distinct from owner permissions.
10. No deployment or launch state is inferred from a successful source commit.

## API surface (v1)

- GET /api/public/events
- GET /api/public/packages
- POST /api/public/enquiries
- POST /api/auth/session (delegated to IZAKHONO AUTH)
- GET/POST /api/admin/suppliers
- POST /api/admin/suppliers/:id/evidence
- POST /api/admin/suppliers/:id/approve
- GET/POST /api/admin/events
- GET/POST /api/admin/packages
- POST /api/admin/packages/:id/quote
- POST /api/admin/packages/:id/transition
- GET/POST /api/admin/customers
- GET/POST /api/admin/bookings
- POST /api/admin/bookings/:id/confirm
- GET/POST /api/admin/groups
- POST /api/admin/groups/:id/contributions
- POST /api/payments/intent
- POST /api/payments/ikhokha/webhook
- GET/POST /api/admin/visa-cases
- GET/POST /api/admin/incidents
- GET /api/admin/reports/owner

## Required tests

- Anonymous user cannot read admin APIs or private data.
- Cross-tenant reads/writes are denied.
- Supplier status cannot skip evidence review to APPROVED.
- Package cannot transition to BOOKABLE when any mandatory evidence is missing/expired.
- Gross margin and contribution calculation includes supplier costs, FX, taxes, payment fees and risk reserve.
- Duplicate payment webhook is idempotent.
- Payment amount/currency/reference mismatch is rejected.
- Group contribution totals cannot exceed booking obligation without explicit credit/refund record.
- Refund lifecycle updates ledger and booking consistently.
- Audit events exist for every privileged mutation.
