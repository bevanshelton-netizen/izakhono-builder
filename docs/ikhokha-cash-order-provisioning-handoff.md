# iKhokha cash-order provisioning handoff — 17 December 2026

The deployed Supabase Edge Function `izakhono-core-ikhokha-webhook` is version 17. The deployed checkout `izakhono-ikhokha-checkout` is version 21.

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

## Queue access boundary and consumer prerequisites

- Direct table privileges on `public.izakhono_provisioning_jobs` have been revoked from `PUBLIC`, `anon`, and `authenticated`; only the trusted service role retains queue access. RLS remains enabled and there are no client-facing policies.
- The queue row currently contains an order ID, external transaction ID, offer code, manifest, status, current step, attempts, and timestamps. It does not contain a verified tenant ID, site ID, chosen domain, business profile, or an authenticated owner binding.
- The current webhook manifest is a payment-verification/offer manifest, not a completed customer setup form. It deliberately marks domain, DNS, email, SSL, and handover as blocked pending verified provider/customer data.
- A consumer must re-read and lock the source cash order, require `status='paid'`, match `external_transaction_id`, require the stored provider paylink reference, and validate the manifest against the exact allowlisted offer before any state transition or external side effect.
- Before provisioning, the customer must supply and verify the required business identity, contact email, domain choice/ownership, and any product-specific setup data. The worker must create a durable tenant/site/owner binding from an authenticated checkout or verified customer-claim flow; it must not infer ownership from an email string.
- Until that intake contract and a worker with idempotent, authenticated adapters exist, queue jobs must remain safely blocked/awaiting customer setup. Do not activate the cron consumer or translate these jobs into the general `provisioner_jobs` queue by guesswork.

## Authenticated paid-order customer claim

- Added `claim_paid_website_order`, callable by authenticated users only; anonymous execution is revoked.
- The caller must have a confirmed Supabase Auth email matching the email recorded on the paid cash order.
- The RPC rechecks the paid state, paid timestamp, iKhokha provider, provider transaction reference, exact product code, exact ZAR price, and payment-verified manifest before accepting a claim.
- Only `digital-meishi` (R499) and `business-website-starter` (R1,499) are claimable through this website setup path. Other products remain excluded.
- The RPC creates an owner-bound WebStart site and reuses the existing site-insert host provisioning trigger. It then links the paid-order queue record to the authenticated owner, site, and host tenant. Repeat claims by the same owner are idempotent; a different owner is rejected.
- The database function and schema migration are deployed. A transactional end-to-end claim test has not yet been completed; the queue consumer remains inactive and provider-side fulfilment is not claimed.

## Checkout and customer-facing handover work in the PR

- The deployed checkout remains version 21 until the revised source passes CI and is deployed.
- The checkout form requires the buyer's name and email, captures an optional phone number, and writes those details to the order record before creating the iKhokha payment link.
- Supabase has 100/100 Edge Function slots occupied. The separate `izakhono-cash-order-claim` endpoint cannot be deployed without deleting an existing function; none was deleted.
- To avoid consuming another function slot, the PR now adds the customer claim page as a dedicated `?claim=1&ref=...` route inside the existing `izakhono-payment-result` function. The ordinary payment-result route and existing AI/product routes are preserved in the source.
- For `digital-meishi` and `business-website-starter`, the revised checkout source redirects successful payment returns to that integrated claim route. Other products retain the existing payment-result route. The Business of Music fulfilment redirect is unchanged.
- The claim page supports account creation/sign-in, then calls the authenticated `claim_paid_website_order` RPC. The database independently verifies the confirmed account email, paid order, provider reference, exact offer/amount and manifest.
- The claim page and checkout are public HTML endpoints; authorization is enforced by Supabase Auth and the database RPC, not by trusting the public page.
- The integrated payment-result source and revised checkout are source-controlled in this PR but **not yet deployed**. CI, public browser testing, email-confirmation return behaviour, and a controlled authenticated claim test remain deployment gates.
- The Arts & Culture webhook branch is deployed in webhook version 17, but its live payment path has not been validated with a real/sandbox callback.
- No real payment or paylink was created for testing. Do not report customer setup or hosting fulfilment as live from this source change alone.

- The claim RPC locks the source paid cash-order row and the matching provisioning-queue row while it performs the owner/site binding. It re-reads the inserted site after the existing AFTER INSERT trigger updates host tenant/job linkage.
