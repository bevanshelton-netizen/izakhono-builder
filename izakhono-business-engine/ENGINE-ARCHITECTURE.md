# IZAKHONO BUSINESS ENGINE™ — V1 Architecture

## Customer flow
0. Passwordless Supabase Auth sign-in; verified email is required before workspace or payment actions.
1. Business onboarding
2. Workspace creation
3. Growth objective + budget
4. AI growth-plan generation
5. Provisioning handoff
6. Website / domain / forms
7. SEO + paid + social activation
8. CRM + WhatsApp lead routing
9. AI operations and reporting

## API foundation
- `POST /api/onboarding` requires a verified owner and binds the workspace to the authenticated user.
- `POST /api/growth-plan` requires a verified owner and checks workspace ownership before persisting a campaign.
- `POST /api/commercial/onboarding` derives the owner identity from the verified session; request-body owner IDs are never trusted.
- Checkout and payment-status routes require the same verified owner and return no other customer's order data.
- iKhokha signed payment events remain the only authority for paid-order activation.

## Production evolution
The API layer is intentionally provider-neutral. Persistent tenants, authentication, billing, CRM records and automation state are connected through the IZAKHONO control plane. Supabase Auth currently supplies verified owner identity; its URL and public anonymous key are browser configuration, while the service-role key remains server-only. The customer UI sends the verified access token to owner-scoped API routes. Configure `NEXT_PUBLIC_APP_URL` and allow that exact origin in Supabase Auth redirect settings before enabling email links. External ad/AI providers remain replaceable adapters.

## Commercial principle
The customer buys a connected business-growth outcome, not disconnected agency tasks.
