# Provisioner database contract reconciliation

Status: **NOT DEPLOYABLE** until the standalone Node service is reconciled with the live Supabase contract.

## Live database components

The connected Supabase project contains two distinct provisioning flows. They must not be conflated.

### Paid IZAKHONO order queue (`public.orders`)

- This is the separate IZAKHONO site-order flow. Its order fields include `owner_id`, `site_id`, `package`, `once_off_cents`, `monthly_cents`, `currency`, `status`, `provider`, `provider_reference`, `external_transaction_id`, `paid_at`, and `billing_type`.
- Do not assume this is the cash-checkout source table or that its trigger is the cash-order trigger described below. Confirm its own trigger and queue contract before changing it.

### Paid cash-checkout provisioning queue (`public.izakhono_cash_orders`)

- The live trigger `trg_queue_paid_izakhono_provisioning` is an `AFTER UPDATE` trigger on `public.izakhono_cash_orders`, not `public.orders`.
- It inserts into `public.izakhono_provisioning_jobs` only when the cash order transitions to `status='paid'` and its `metadata.provisioning` object explicitly has `payment_verified='true'` and `state='queued'`.
- The queue is idempotent on `external_transaction_id`.
- The claim path further restricts offers to `digital-meishi` and `business-website-starter`, and revalidates provider, transaction reference, amount, currency, customer email, and manifest before binding an authenticated owner/site.
- The paid cash-order queue has its own status contract: `queued`, `processing`, `blocked`, `completed`, `failed`.

Never accept a caller-supplied transaction ID as proof of payment. The source cash order, verified payment state, manifest, and queue record must be checked transactionally.

### General hosting Provisioner

- Queue: `public.provisioner_jobs`.
- Steps: `public.provisioner_steps`.
- Events: `public.provisioner_events`.
- Existing operations include `provisioner_create_job`, `provisioner_claim_next_job`, `provisioner_claim_next_step`, `provisioner_complete_step`, `provisioner_requeue_step`, and `provisioner_owner_control`.
- `provisioner_owner_control` validates the hashed IZAKHONO ONE access token and scopes list/get to the matching ONE account. It is read-only.
- `provisioner_create_job` is not a paid-order verifier; it accepts job parameters and must not be exposed as a public paid-order creation endpoint.

## Adapter readiness observed

At the time of this audit, the registry had a ready hosting publish adapter (`izakhono-webstart-publish-v1`) but domain, DNS, email, and SSL adapters were planned without verified execution endpoints. A registry status of ready is not proof that a complete website/domain/mail package can be provisioned.

## Standalone Node service mismatch

The Node service previously called four functions that do not exist in the connected project:

- `ic_provision_from_payment`
- `ic_provisioner_complete_step`
- `ic_provisioner_fail_step`
- `ic_build_provisioning_handover`

These must not be created as thin aliases without mapping and validating the underlying paid-order, queue, step, and ownership contracts.

## Worker contract verification (17 December 2026)

A read-only inspection of the live function definitions confirms that `public.provisioner_claim_next_job()` returns the identifier as `job_id`, and the currently deployed `public.provisioner_run_once(integer)` reads `v_job->>'job_id'` and casts that value to UUID. The previously reported `id` versus `job_id` mismatch is therefore **not present in the currently deployed function**; the earlier warning in this document was stale and has been corrected.

The current worker remains deliberately conservative: internal `control` steps may complete; non-control service steps are marked `blocked` with `EXECUTOR_NOT_IMPLEMENTED` and `external_side_effect_attempted=false`. This is a safe stop, not a completed external operation. Do not add an adapter merely because a registry row has an endpoint. An adapter may only be completed after a real, authenticated, idempotent provider operation returns a verifiable result bound to the job and running step.

The live cron job `izakhono-provisioner-worker` remains inactive. Do not activate it until worker authentication, ownership binding, provider adapters, retry behavior, and controlled end-to-end fulfilment have been verified.

## Standalone API fail-closed status (17 December 2026)

The standalone Node API has been hardened to avoid invoking unimplemented RPC names. Its `/v1/provisioning/start`, `advance`, and `handover` routes now return HTTP 501 with `provisioning_contract_not_implemented` until the paid-order and queue contracts have an owner-bound, independently tested implementation. The root endpoint reports `not_ready` when its Supabase service configuration or explicit operator allowlist is absent; when present, it reports `configured_not_certified`, not production-ready.

This prevents the API from accepting an apparent provisioning request and then attempting calls to nonexistent database functions. It does not complete provisioning or certify the runtime.

## Live RPC privilege inventory (17 December 2026)

A read-only privilege check confirms that the general hosting queue mutation and execution functions are restricted to `service_role` (including claim, complete, requeue, adapter resolution, and worker execution). The owner-facing `provisioner_owner_control` is executable by `anon`, `authenticated`, and `service_role`; its implementation requires an IZAKHONO ONE access token, hashes it, checks an active account, and scopes returned jobs to that account. Preserve that customer-token contract only with the existing token entropy, hashing, rate-limiting and transport protections; do not treat its public EXECUTE grant as proof of operator authorization.

The paid website claim RPC remains the separate exception under review: `anon=false`, `authenticated=true`, `service_role=true` in the live project. The pending migration explicitly removes the service-role grant and is not yet applied.

## Deployment gate

Do not deploy the standalone Node service or reactivate the Provisioner cron until all of the following are true:

1. The API uses the canonical paid-order and general hosting queue contracts.
2. Payment verification is database-enforced and idempotent.
3. Each mutating step is bound to its job and currently-running step.
4. Authenticated owner/admin access is checked against the actual IZAKHONO ONE account/role model.
5. Every external adapter has a verified endpoint, server-side credentials, safe retry semantics, and a tested result verifier.
6. A test order can complete a controlled end-to-end journey without falsely marking an external service active.

## Reproducible database test baseline gap (18 December 2026)

The GitHub Actions database job was inspected from its actual job log. Supabase local services start successfully, but `supabase db reset --local` stops while applying `20261005_i_connect_agent_rpc.sql`: the function references `public.ic_agents` before `20261005_i_connect_control_plane.sql` creates that table. The CLI also explicitly skips the un-timestamped files `i_connect_connectivity_state_machine_v1.sql` and `instant_delivery_control_plane_v1.sql`.

This is not only a filename-ordering problem. A read-only comparison of the live project's `supabase_migrations.schema_migrations` inventory with the repository's `supabase/migrations` directory shows that the live project has canonical timestamped foundation migrations absent from this repository tree, including:

- `20261002172829_instant_delivery_control_plane_v1`
- `20261004063812_provisioner_factory_v1`
- `20261004063850_provisioner_security_v1`
- `20261004064617_provisioner_payment_orchestration_v1`
- `20261004064927_register_provisioner_worker_v1`

The repository instead contains a different, short-date I-CONNECT migration set. Its separate top-level `migrations/` directory is not the directory consumed by `supabase db reset`. Consequently, the current local replay does not reconstruct the live schema contract, and merely renaming the four short-date files in CI would conceal missing foundation history rather than produce a trustworthy integration test.

**Do not** reorder or rename already-applied production migration versions, synthesize replacement migration IDs, create dummy customer/order records in production, or call a stub-schema test a full database integration test.

The database CI gate remains **blocked** until a schema-only, version-controlled Supabase baseline is reconciled against the canonical live migration history (or a clean isolated database is provisioned from a verified schema-only dump). Only then should the Provisioner migrations be replayed and the 13 pgTAP assertions be treated as an integration result. No production migration, data, queue, cron, DNS, or service state was changed during this investigation.

## Isolated Provisioner contract regression harness (18 December 2026)

To test the actual Provisioner PR migrations without pretending the incomplete repository history is a full production baseline, the CI workflow now assembles a temporary Supabase project under the GitHub runner's temporary directory. It contains:

- A test-only schema-contract fixture with schema-only columns read from the live catalog and no production/customer rows.
- The actual Provisioner migration files from this PR, applied in their original timestamp order.
- The existing 13 pgTAP security assertions.

The temporary fixture migration ID exists only inside the ephemeral CI project. It is not added to `supabase/migrations`, is not a production migration, and must never be applied to the live project. Two predecessor queue functions are dependency shims only; their execution behavior is explicitly outside this test's scope. The suite is a focused migration/privilege contract regression, **not** a full repository replay or end-to-end provisioning test.

The separate full-history reconciliation remains open. Keep the PR draft until this isolated suite passes and the canonical production migration source/baseline has been reconciled. No production migration or data is changed by this harness.


## Authenticated claim-flow regression fixture (18 December 2026)

The isolated database workflow now also runs `supabase/tests/provisioner_claim_flow.test.sql`. It inserts synthetic users and a synthetic paid iKhokha cash-order/queue row inside the disposable local database transaction, sets the Supabase JWT subject claim, and calls the actual `claim_paid_website_order` function from the PR migrations.

The test checks:
- First claim creates a site and owner/tenant linkage.
- A replay by the same authenticated owner is idempotent.
- A different authenticated email cannot claim the order.
- The function ACLs and queue table ACLs remain restricted to their intended roles.

The fixture's site-insert trigger is a **test-only substitute** for the live WebStart host-enqueue trigger. It creates local host-tenant and general Provisioner records to exercise the claim function's database binding checks; it does not call an external provider and does not prove that the production host trigger or live tenant service works. Synthetic records are rolled back with the test transaction. No production customer, payment, site, or tenant records are created.

Treat this as a controlled isolated claim-function regression test, not a real payment test or complete customer fulfilment certification. Full canonical migration-source reconciliation and a production-like end-to-end validation remain separate release gates.
