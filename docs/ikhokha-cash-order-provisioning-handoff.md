# iKhokha cash-order provisioning handoff — 17 December 2026

The deployed Supabase Edge Function `izakhono-core-ikhokha-webhook` is version 16.

## Corrections
- Cash-order updates no longer write `fulfilment_status` to `public.izakhono_cash_orders`; that column does not exist in the live table.
- Payment success still requires a valid signed callback and a provider-status lookup confirming `PAID` and the exact expected amount.
- Provider status must return the same paylink ID as the callback, and the returned amount must be a positive safe integer.
- Cash offer resolution matches the longest configured product-code prefix, so multi-part offers such as `business-website-starter`, `digital-meishi`, and `faisready-re1-re5` are parsed without truncation. The stored order `product_code` must match the resolved offer before payment is accepted.
- For the two auto-provision offers, the verified provisioning manifest is stored in `metadata.provisioning`; the database trigger queues only records transitioning to `paid` with `payment_verified=true` and `state=queued`.
- Other paid cash products do not enter the hosting provisioning queue.
- Queue insertion is idempotent on `external_transaction_id`.

## Current operational state
- Live cash-order count: 0.
- Live paid provisioning job count: 0.
- The cron job `izakhono-provisioner-worker` is inactive.
- No consumer for `public.izakhono_provisioning_jobs` has been identified in the live database function catalog or scheduled jobs.
- Therefore this fixes the verified-payment intake and queueing contract, but does not constitute end-to-end automated hosting fulfilment. The queue consumer and provider adapters must be built and verified before the scheduler is enabled.

Never report customer provisioning as complete from payment verification or queue insertion alone.

## Trigger smoke test
A transactional database smoke test inserted two synthetic cash orders, transitioned both to paid, verified that the explicitly payment-verified auto-provision manifest produced exactly one provisioning job and that a normal paid FAISReady order produced none, then deleted both synthetic orders and the generated job. The test completed without exception. Post-test live counts remain zero.
