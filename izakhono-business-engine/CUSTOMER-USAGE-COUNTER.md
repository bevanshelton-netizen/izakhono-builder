# IZAKHONO Business Engine — Customer & Usage Counter

The owner-only counter is available at `/owner-metrics` in the Business Engine.

## What it counts

- **Packages selected:** all commercial orders, including pending/unpaid selections.
- **Paid orders and customers:** only orders in verified gateway-activated states (`paid`, `provisioning`, `active`). Customer count is deduplicated by normalized business email.
- **Active customers:** verified paid customers whose commercial order state is `active`.
- **Customers who used the system:** paid workspaces with at least one recorded feature-use event.
- **Package breakdown:** selected orders, paid orders, paid customers, active customers and verified initial order value per package.
- **Usage breakdown:** event totals, distinct paid workspaces and most recent event by feature.

The value displayed is the initial verified order value (setup plus first monthly amount), not MRR, lifetime value or settled bank balance. Refunds, chargebacks and recurring invoice settlement are not yet netted into this counter.

## Security and configuration

Set these server-side environment variables in the approved Business Engine runtime:

- `BUSINESS_ENGINE_METRICS_SECRET`: owner key required by `GET /api/owner-metrics`. Never expose it as a `NEXT_PUBLIC_*` variable.
- `BUSINESS_ENGINE_USAGE_INGEST_SECRET`: server-to-server key required by `POST /api/usage-events`.

The owner page holds the supplied key in page memory only; it does not write it to local storage. The metrics API is uncached and rejects missing/incorrect keys. The usage ingestion endpoint is server-to-server only.

## Database migration

Apply `supabase/migrations/20261204001000_business_engine_customer_usage_counter.sql` to the correct IZAKHONO Business Engine Supabase project after reviewing the target project and migration permissions. It creates an RLS-enabled usage event table and service-role-only functions. Do not apply it to an unrelated project.

## Usage event contract

Internal services call `POST /api/usage-events` with header `x-business-engine-usage-key: <BUSINESS_ENGINE_USAGE_INGEST_SECRET>` and JSON:

```json
{
  "workspaceId": "canonical-business-engine-workspace-id",
  "eventType": "lead_captured",
  "eventKey": "growth-engine:lead:<stable-lead-id>",
  "source": "growth_engine",
  "metadata": { "channel": "website" }
}
```

Allowed event types:
- `growth_plan_generated`
- `lead_captured`
- `crm_record_created`
- `booking_requested`
- `booking_confirmed`
- `reception_conversation_handled`
- `website_published`
- `campaign_published`

Every event key must be stable and unique to the underlying action. Replayed requests are idempotent. The database rejects events for workspaces without a verified paid commercial order. Do not include names, email addresses, phone numbers, message text, patient data, card data or other personal/sensitive information in event metadata.

Growth-plan generation is wired to record usage for a paid workspace. Other owned services can report events through the internal endpoint after their workspace mapping is verified. Do not send browser-originated usage events directly.

## Release requirements

1. Apply and verify the migration in the correct database.
2. Configure both secrets in the approved runtime secret store.
3. Verify owner key access and rejection of invalid keys.
4. Run a test payment through the approved iKhokha test path and verify that only the signed payment event changes paid counts.
5. Generate a growth plan in a verified paid workspace and confirm one usage event is counted; replay must not duplicate it.
6. Connect lead, CRM, booking, receptionist and website events only from their trusted server-side services.
7. Verify the owner dashboard through the actual approved runtime before describing it as live.

This PR does not apply the database migration, configure secrets, connect every event source, or deploy the dashboard.
