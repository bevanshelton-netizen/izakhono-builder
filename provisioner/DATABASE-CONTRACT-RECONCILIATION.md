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


## IZAKHONO ONE account ownership and Provisioner token lifecycle (22 December 2026)

A further read-only inspection of the live ownership model confirms:

- `public.iz_core_vf_one_links` has `user_id` as its primary key and a separate unique constraint on `one_account_id`. The relationship is one Supabase Auth user to one IZAKHONO ONE account, and one account to one user.
- Both columns are non-null. The user foreign key references `auth.users(id)` with cascade delete; the account foreign key references `vf_one_accounts(id)` with cascade delete.
- RLS is enabled. The only row policy observed is authenticated SELECT where `auth.uid() = user_id`. The table grants SELECT to authenticated; INSERT/UPDATE/DELETE are not granted to authenticated or anon. No table triggers were found.
- The only inspected public functions that write the link are `iz_core_ensure_super_accountant` and `iz_one_owner_recover`. The first requires an authenticated user with a confirmed Auth email, serializes creation per user, reuses the user's link or searches for an account by matching owner email, then inserts the link. Its unique-violation handler accepts only the exact same user/account pair and otherwise raises an ownership conflict.
- `iz_one_owner_recover` is executable only by `service_role`. It verifies the active account, normalized owner email and expected current hash, rejects a user already linked to a different account, rotates the account token hash and related product-account hashes, then inserts or verifies the one-to-one owner link. It is not an authenticated self-service recovery endpoint.
- The normal account-creation path currently writes a `core:` + MD5 marker into `vf_one_accounts.access_token_hash`; the owner-control RPC expects SHA-256 of a presented plaintext token. The recovery function is the identified privileged path that can replace the marker with a supplied new hash, but no secure token issuance/delivery caller or end-user flow has yet been verified. Do not assume that a new account created by the normal flow can use the legacy Provisioner token endpoint.
- The current live inventory returned one link, one account, one active account and zero `core:` marker accounts. This is an aggregate snapshot only; no account IDs, emails, or token values are included here.

### Required contract before changing the customer-facing RPC

Do not replace the token-based owner-control contract with `auth.uid()` ownership, remove its anonymous EXECUTE grant, or rotate any live token until every deployed caller and the intended customer journey are verified. The token-based RPC is currently callable by anon, authenticated and service_role, but requires a matching active-account token hash and scopes list/get results to that account. Its anonymous EXECUTE grant is not equivalent to anonymous data access; the token entropy, rate limit, transport, issuance and revocation controls remain to be certified.

The next isolated regression suite must cover the actual ownership and token lifecycle, not only the paid website claim:

1. An authenticated user without an ownership link cannot list or retrieve an account's jobs.
2. A user linked to account A can list/get A's jobs but cannot retrieve account B's job by guessing its UUID.
3. The one-to-one constraints reject a second account for the same user and reject a second user for the same account.
4. Ordinary authenticated and anonymous callers cannot insert, update, delete or reassign ownership links.
5. Account creation with a confirmed Auth identity creates exactly one link; repeated calls remain idempotent; conflicting owner-email/account links fail closed.
6. The privileged recovery path requires the service role, active-account and owner-email proof, the expected current hash, and rejects reassignment to a user already linked elsewhere.
7. A newly created `core:` marker account cannot authenticate to the legacy SHA-256 token RPC until a deliberate token-issuance/rotation path has set a matching SHA-256 hash. The issuance and delivery mechanism must be tested end to end without exposing raw tokens in logs.
8. The legacy token endpoint's list/get response remains scoped to the matching account, and invalid/rotated/revoked tokens fail closed.

These are proposed tests for a verified disposable fixture. The current isolated Provisioner CI fixture does not include the full IZAKHONO ONE account schema, Auth lifecycle, or recovery function, so its existing 29 passing pgTAP assertions must not be represented as coverage of these ownership cases.

### Current production impact

No production rows, tokens, grants, functions, triggers, migrations, cron schedules, Edge Functions, DNS records, or external services were changed during this inspection. The one-to-one constraints and restricted recovery function are positive controls; the token-format mismatch and unverified issuance/delivery path remain an integration blocker for newly created accounts. Keep PR #1062 open and draft pending a complete caller inventory, canonical migration baseline, isolated ownership tests, and controlled production approval.


## Correction: deployed IZAKHONO ONE verified-session path discovered (22 December 2026)

A targeted read-only inspection of the currently deployed `izakhono-one-api` version 36 and its bundled `_shared/owner-auth.mjs` changes the interpretation of the marker mismatch:

- The deployed ONE API has a separate verified Supabase-session owner path. It validates the JWT by calling Supabase Auth `/auth/v1/user`, requires a confirmed email, resolves the signed-in user's row in `iz_core_vf_one_links`, loads the linked active ONE account, and requires the account owner email to match the verified Auth email.
- Therefore a newly created account from `iz_core_ensure_super_accountant` can use this ONE API session path through its existing owner link even though its `core:` marker is not a SHA-256 bearer-token hash. The marker mismatch does **not** establish that the new account is unusable in IZAKHONO ONE.
- For a verified user who has no link, the same deployed resolver supports a legacy-credential linking flow: it checks the supplied old owner token's SHA-256 against an active account, requires the verified Auth email to match the account owner email, generates a fresh 32-byte random replacement credential, hashes it, and calls the service-role-only `iz_one_owner_recover` RPC to rotate hashes and create the one-to-one link. The replacement plaintext is not returned to the browser; subsequent ONE API calls use the verified Supabase session and link.
- The deployed ONE API uses the account hash internally to scope associated module records; this is not the same as calling `provisioner_owner_control`.
- A targeted source scan of ten relevant deployed Edge Functions (ONE API/control/hub/public, Super Accountant API, WebStart app/health/generate, and the iKhokha webhook functions) found no direct call to `provisioner_owner_control`. This is a bounded scan, not proof that no other deployed client or function calls it.

### Revised disposition

The `core:` marker versus SHA-256 mismatch remains a real incompatibility **for the legacy `provisioner_owner_control` bearer-token RPC**, but it is not a demonstrated blocker for the deployed IZAKHONO ONE verified-session flow. Keep the legacy RPC's caller inventory and anonymous EXECUTE review open until all deployed clients and external integrations are checked. Do not revoke its grant solely on the basis of the earlier default-branch search. Preserve the verified-session owner path and the one-to-one link controls.

No deployed function, production data, token, grant, schema object, migration, cron job, or external service was changed by this inspection.


## Deployed owner-session resolver source verification — version 37 (22 December 2026)

The live izakhono-one-api source was re-read after the earlier version-36 note; the current inspected deployment is ACTIVE version 37. Its _shared/owner-auth.mjs implements the following concrete checks:

- Supabase access token must be 80–8192 characters, match the JWT-like character allowlist, and contain exactly three dot-separated segments.
- The resolver validates the token against the project's /auth/v1/user endpoint; it does not trust decoded JWT claims alone.
- The returned Auth identity must contain a user ID, email and email_confirmed_at.
- It looks up iz_core_vf_one_links by the authenticated user ID. If linked, it loads that exact account and checks active status and normalized owner-email equality.
- If unlinked, it requires the existing owner credential, hashes it with SHA-256, finds one active account with that hash, checks the account owner email against the verified Auth email, generates a cryptographically random 32-byte replacement token, hashes it, and invokes the service-role recovery RPC with the expected old hash. It then verifies the recovery result and re-loads the account.
- The customer-facing owner-session route returns owner identity/account display metadata only after this resolver succeeds. It does not return the replacement credential to the browser.

The owner-session HTML flow uses an OTP sign-in request with create_user:false, verifies the six-digit email code, and sends the resulting access token to the Edge Function. When the account is not linked, the UI explicitly requires the existing owner token; email matching alone is not accepted.

This verifies the implementation described above, but does not independently establish rate limits, abuse monitoring, complete refresh-token lifecycle, or all external clients. Those remain separate security-review items. The API's verify_jwt=false is intentional for its custom route-level Auth validation; do not change it without understanding the gateway and all routes.

The previous reference to version 36 is superseded by this version-37 source verification. No deployed function or production state was changed.


## Adjacent hardening item from the version-37 ONE API review

The same deployed source review found two controls that are not visible in the Edge Function handler itself:

- The POST handler calls req.json() directly. No explicit Content-Length check, streaming body cap, or bounded JSON parser was found before parsing. A platform/gateway request-size limit may exist, but it was not verified in this inspection.
- No application-level rate limiter or 429 response path was found in the inspected function source for the owner-session/OTP-related API actions. Platform-level rate limiting, WAF controls and abuse monitoring were not inspected and must not be assumed absent.

These are **hardening gaps to verify**, not proof of a currently exploitable denial-of-service or OTP brute-force vulnerability. The OTP send/verify calls in the HTML use Supabase Auth endpoints, so their rate limits are governed separately from this function. The owner-session API should still receive a bounded request parser and explicit action-aware abuse controls at the function or trusted gateway layer, with tests for oversized JSON, repeated invalid owner sessions and safe error responses. Do not deploy a change to the live Edge Function as part of this documentation-only Provisioner PR; first add the source to its authoritative repository, test the complete route set, and use the controlled deployment path.
