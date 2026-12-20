# Provisioner live-schema reconciliation — 20 December 2026

## Purpose and evidence boundary

This is a read-only inventory of the connected production Supabase project `IZAKHONO WebStart` (project ref `yfawrenhudjomhnglfhq`) captured on 20 December 2026. It records catalog state observed directly from PostgreSQL. It is not a migration, not a claim that repository history is complete, and not permission to mutate production.

The inventory must be compared with the exact historical migration sources before any production migration is approved. The focused CI contract fixture remains a test harness, not a canonical replay of production history.

## Relevant production relations

The live catalog contains these Provisioner and WebStart relations:

- `provisioner_jobs`: UUID job identity; optional order/site/customer email/domain/package; queue state/current step/progress; unique idempotency key; optional owner; error/intervention fields and timestamps.
- `provisioner_steps`: job FK; step key/service type/provider; status/attempt counters; unique idempotency key; dependency array; output/error/retry/timing fields.
- `provisioner_events`: event stream with job/step references, event type, JSON payload and timestamp.
- `provisioner_adapter_registry`: adapter key, service type/provider/status, optional endpoint, owned-first and reversible flags, capabilities and last verification timestamp.
- `izakhono_cash_orders`: unique external transaction ID, product code, amount in cents, ZAR currency, status, iKhokha provider, provider transaction ID, customer contact, payment metadata and paid timestamp.
- `izakhono_provisioning_jobs`: cash-order reference, external transaction ID, offer code, queue status/current step, manifest, attempts/error, owner/site/tenant IDs, customer setup and claim timestamps.
- `sites`: owner/name/slug/industry/theme/package/status; content and generated HTML; publish/QA/verification fields; host tenant/site/job IDs and host provisioning status.
- `host_tenants`: UUID, name/slug/status/branding/created timestamp and optional owner.
- Existing Business Engine bridge relations also exist: `business_engine_provisioner_links` and `business_engine_provisioner_requests`.

## Live trigger relationships observed

- `izakhono_cash_orders`: AFTER UPDATE trigger `trg_queue_paid_izakhono_provisioning` invokes `queue_paid_izakhono_provisioning()`.
- `orders`: BEFORE INSERT `orders_normalize_before_insert`; AFTER INSERT OR UPDATE OF status `trg_orders_paid_provisioner`; and AFTER UPDATE OF status, paid_at `webstart_orders_paid_subscription`.
- `sites`: AFTER INSERT `trg_webstart_enqueue_host` invokes `webstart_enqueue_host_provisioning()`; BEFORE UPDATE `sites_set_updated_at`.
- `provisioner_jobs` and `provisioner_steps`: touch-updated-at triggers.

The `sites` host enqueue trigger is material to the paid-claim flow: the claim function inserts a draft site, then expects the trigger to populate host tenant and host Provisioner job references before the customer claim can be committed.

## Claim RPC security and behavior

Live function signature: `public.claim_paid_website_order(text,text,text,text,text,text)`.

Observed properties:
- SECURITY DEFINER; owner `postgres`.
- Fixed search path: `pg_catalog, public, auth`.
- Requires `auth.uid()` and a confirmed email.
- Validates the transaction reference, business name, theme, industry and phone length.
- Locks and validates the matching paid iKhokha order, customer email, product allowlist, exact ZAR amount, provider transaction ID and verified provisioning manifest.
- Locks the linked provisioning job and checks offer consistency and claim ownership.
- Same-owner replay is idempotent; another owner is rejected.
- Inserts a draft site, verifies host tenant/job fields populated by the site trigger, then records owner/site/tenant and customer setup on the provisioning job.
- This inventory records the observed function body, not a statement that all possible concurrency or malformed-input cases have been exhaustively tested in production.

### Production execute ACL — still open

The repeated read-only privilege check returned:

| Role | EXECUTE |
|---|---:|
| `anon` | false |
| `authenticated` | true |
| `service_role` | true |
| `postgres` | true |
| `PUBLIC` | false |

The new forward-only migration `20261219110000_revoke_service_role_paid_website_claim.sql` revokes execution from `PUBLIC`, `anon` and `service_role`, then grants it to `authenticated`. It passed the isolated CI migration harness, but has NOT been applied to production. The live `service_role=true` grant remains an unresolved security finding.

## RLS policies observed

- `orders`: authenticated owner-only insert/select.
- `sites`: authenticated owner-only select/insert/update/delete; anonymous select restricted to published sites.
- `provisioner_jobs`: authenticated owner-only select.
- `provisioner_steps` and `provisioner_events`: authenticated select constrained through the owning Provisioner job.

## Migration-history reconciliation blocker

The production migration history contains these Provisioner foundation IDs whose exact source files are absent from the repository's expected Git history:

- `20261004063812_provisioner_factory_v1`
- `20261004063850_provisioner_security_v1`
- `20261004064617_provisioner_payment_orchestration_v1`
- `20261004064927_register_provisioner_worker_v1`

Exact-path commit lookups returned no commits, and repository code search returned no indexed matches. This does not establish that no authoritative backup, release artifact, other branch, or original authoring record exists. Recover exact original source before attempting a canonical migration replay. Do not fabricate replacement historical migrations or reorder their timestamps.

The latest production migration recorded during this inspection was `20261219103456`; the proposed forward-only ACL migration version `20261219110000` sorts after it.

## Execution state and guardrails

Previously verified live state remains:
- Provisioner cron worker exists but is inactive.
- Queue consumer safe-stops when tenant, authenticated internal worker contracts, or verified external adapters are missing.
- No customer cash orders or sites existed at the last recorded count.
- Do not activate the cron, create dummy customer/payment records, configure DNS/email/SSL, or perform external side effects while adapters and authentication contracts remain unverified.
- Do not forward the worker service token as a customer Bearer token.
- Do not claim production deployment or customer fulfilment based on CI success.

## Required next gates

1. Recover the exact four missing foundation migration files from original authoring records, authoritative backup, release artifact, or another controlled source.
2. Compare those exact files and the complete production migration history with the live catalog inventory.
3. Review the forward-only ACL migration against that reconciled baseline, including the full function signature and all intended callers.
4. Run canonical replay and focused regression tests in an isolated environment.
5. Obtain explicit controlled approval before applying the ACL migration to production.
6. Recheck execute privileges and confirm `service_role=false`, `authenticated=true`, `anon=false`, `PUBLIC=false` after application.

No production schema, data, permissions, cron state, DNS, payment state, or external-service state was changed to produce this inventory.
