# Provisioner database contract reconciliation

Status: **NOT DEPLOYABLE** until the standalone Node service is reconciled with the live Supabase contract.

## Live database components

The connected Supabase project contains two distinct provisioning flows. They must not be conflated.

### Paid IZAKHONO order queue

- Source order table: `public.orders`.
- Payment/order fields include `owner_id`, `site_id`, `package`, `once_off_cents`, `monthly_cents`, `currency`, `status`, `provider`, `provider_reference`, `external_transaction_id`, `paid_at`, and `billing_type`.
- `public.queue_paid_izakhono_provisioning()` inserts into `public.izakhono_provisioning_jobs` only when an order transitions to `status='paid'` and `fulfilment_status='queued'`.
- The paid-order queue has its own status contract: `queued`, `processing`, `blocked`, `completed`, `failed`.
- The queue is idempotent on `external_transaction_id`.

This is the payment-linked intake path. Do not create paid jobs by accepting a caller-supplied transaction ID and trusting the caller. The payment receipt/order relationship and verified payment state must be checked in the database transaction.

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

## Additional worker defect to resolve

The live `public.provisioner_claim_next_job()` returns a JSON object whose identifier field is `job_id`. The current `public.provisioner_run_once()` implementation reads `id` when checking and passing the claimed job identifier. That mismatch causes the worker to treat a claimed job as idle before processing steps.

This needs a regression-tested database migration. It must also ensure that non-control steps are not marked successful or left indefinitely running merely because an adapter registry row has an endpoint. An adapter may only be completed after a real, verified provider operation has returned and its idempotency/ownership checks pass.

## Deployment gate

Do not deploy the standalone Node service or reactivate the Provisioner cron until all of the following are true:

1. The API uses the canonical paid-order and general hosting queue contracts.
2. Payment verification is database-enforced and idempotent.
3. Each mutating step is bound to its job and currently-running step.
4. Authenticated owner/admin access is checked against the actual IZAKHONO ONE account/role model.
5. Every external adapter has a verified endpoint, server-side credentials, safe retry semantics, and a tested result verifier.
6. A test order can complete a controlled end-to-end journey without falsely marking an external service active.
