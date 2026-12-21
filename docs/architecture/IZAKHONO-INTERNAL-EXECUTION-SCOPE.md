# IZAKHONO Internal Execution Scope — Design Gate

**Status:** Design proposal only — not deployed  
**Owner:** IZAKHONO AFRICA (PTY) LTD  
**Purpose:** Provide a company-owned execution lane for IZAKHONO's own portfolio without creating a fake customer, inventing a user identity, or exposing internal jobs to customer workspaces.

## Verified live findings (2026-12-20)

- `public.business_engine_workspaces` exists, but currently has zero rows.
- The table is a customer workspace model: it has `owner_user_id`, `business_id`, required business name/email, plan, lifecycle status and monthly ad budget.
- Its authenticated access policy is based on `auth.uid() = owner_user_id`. A null owner does not provide a usable authenticated owner context.
- The existing `create_business_engine_onboarding` routine creates a commercial customer onboarding record, campaign and payment-pending commercial order. It accepts a caller-supplied owner UUID and has no internal-company mode. It is service-role-only in the inspected live database.
- The existing business engine worker claims from `business_engine_jobs` and executes provider adapters. That queue is currently empty. It is not an isolated internal portfolio queue.
- `public.izakhono_businesses` already contains internal portfolio entities, including IZAKHONO AFRICA and IZAKHONO Cloud. These are the right business registry anchors; they are not proof of workspace ownership or authority to act externally.
- Existing customer onboarding code accepts an `ownerUserId` from request data. This is not an acceptable ownership source for an internal system scope.

## Decision

Do **not** create an internal workspace through the customer onboarding RPC. Do **not** insert a guessed `auth.users` ID, a placeholder email, a zero-cost customer order, or a fake payment. Do not place internal jobs in the customer queue until the separation and worker contract are implemented.

## Target architecture

Create a separate, company-owned execution scope, anchored to an existing `izakhono_businesses.id` record and explicitly marked as internal. It must not require a personal user UUID for its existence.

### 1. Internal scope registry

Proposed entity: `one.internal_execution_scopes` (or an equivalent private schema table after schema review).

Required fields:
- stable UUID primary key;
- `business_id` foreign key to `public.izakhono_businesses(id)`;
- `scope_key` unique stable slug;
- `owner_company` constrained to `IZAKHONO AFRICA (PTY) LTD`;
- lifecycle status: `draft | active | paused | retired`;
- policy version and timestamps.

Controls:
- private schema / not exposed through the public Data API;
- RLS enabled as defence in depth;
- no grants to `anon` or `authenticated`;
- service-role access only through narrowly scoped RPCs;
- every scope creation and change written to an append-only audit ledger.

### 2. Separate internal job queue

Proposed entity: `one.internal_execution_jobs`.

Required controls:
- scope FK, task key, payload, status, idempotency key, attempts, timestamps;
- unique idempotency key within scope;
- allowlisted task catalogue;
- no arbitrary SQL, shell, deployment, payment or messaging tasks;
- claim only when scope is active and task is allowlisted;
- record actor/service identity, lease and completion evidence;
- retries bounded and observable.

Initial allowlist should be read-only or preparation-only: inspect project state, validate manifests, draft content packs, produce readiness reports and generate non-public artifacts.

### 3. Approval boundary

External side effects must be represented as separate pending actions and require a recorded approval tied to:
- exact scope and target;
- exact action and payload hash;
- named authorised approver;
- expiry and one-time idempotency key.

Publishing, sending customer communications, activating paid advertising, spending money, changing DNS, provisioning paid compute, altering payment settings or deploying to production must remain blocked without the required approval. An approval record must not itself execute the action.

### 4. Worker integration

Do not reuse the customer `business_engine_worker_tick()` for internal work. Add a distinct worker path after schema and tests exist. It must:
- claim only internal jobs;
- enforce scope status and task allowlist;
- never infer authority from user metadata;
- reject external side-effect task keys;
- write immutable execution events;
- be idempotent under retries;
- fail closed if the approval or scope record is missing.

### 5. Ownership and identity

Use the existing IZAKHONO business registry as the portfolio anchor. Do not bind internal company ownership to a personal auth user merely to satisfy the customer workspace schema. Human operator authorisation is a separate concern and must use verified server-side roles/claims, not user-editable metadata.

## Implementation gates

1. Reconcile live schema with repository migrations and identify the authoritative migration path.
2. Add migration and database tests for private scope registry, internal queue, audit and approval ledger.
3. Prove that anon/authenticated cannot read, insert, claim or execute internal work.
4. Prove that customer worker cannot claim internal jobs and internal worker cannot claim customer jobs.
5. Prove that unapproved external actions are rejected.
6. Run CI and Supabase security/performance advisors.
7. Submit for review; do not merge or apply to production without explicit approval.
8. Only after approval, apply migration and verify read-only counts and policy tests.

## Additional repository reconciliation findings (2026-12-20)

The repository contains a second, application-local Business Engine implementation under `izakhono-business-engine/`. It must be reconciled before selecting the canonical worker path.

Observed source files on `main`:

- `database/001_business_engine_execution.sql` defines a legacy `public.execution_jobs` and `public.execution_job_steps` queue. It has no scope foreign key, no idempotency key, no lease/claim owner, and its comments defer customer-facing policies. Do not use this queue for the internal portfolio lane.
- `lib/orchestrator.ts` uses the live `business_engine_jobs` queue and defines steps including `prepare_business_presence`, `prepare_paid_campaign`, social campaign preparation and CRM activation.
- `lib/provider-adapters.ts` routes `prepare_business_presence` to `rpc/bridge_business_engine_to_provisioner`. That adapter is expressly not suitable for the internal-only first release.
- `app/api/worker/route.ts` and `app/api/worker/status/route.ts` expose POST handlers that call privileged database operations. The handlers themselves contain no request-authentication check. Before any deployment or schedule can invoke them, verify whether an upstream platform gate exists; otherwise add a signed worker credential / constant-time verification and replay protection. Do not assume network obscurity is authentication.
- `lib/server-db.ts` uses the Supabase service-role key for REST operations. It must remain server-only and must never be imported into browser bundles.
- `supabase/migrations/20261220090000_venture_approval_ledger.sql` defines customer venture decisions with a mandatory personal `owner_user_id`. It is not the company-level internal approval ledger and must not be repurposed as one.
- `package.json` currently defines build/dev/start scripts but no test script. Add isolated database tests and worker route tests before the implementation can be considered release-ready.

The repository's top-level migration directory and the application-local migration directory are distinct. The live project migration history is much larger than the top-level migration folder. A migration must be placed in the authoritative project path only after confirming which deployment pipeline consumes it; duplicating it into both directories risks divergent schema histories.

## Implementation decision after reconciliation

1. Keep the internal queue in the private `one` schema (or a confirmed non-exposed schema), separate from both `public.business_engine_jobs` and legacy `public.execution_jobs`.
2. Implement only inspection, validation, planning, draft generation and non-public artifact persistence in the first release.
3. Do not invoke any provider adapter that bridges to Provisioner, CRM activation, paid campaigns, publishing or communications.
4. Add explicit authentication to privileged worker endpoints and verify any existing upstream protection before release.
5. Add a test script and isolated database fixtures; test role grants, queue isolation, replay/lease handling, task allowlist, payload hashes and denied side effects.
6. Generate the migration using the Supabase CLI in the repository's actual build environment, then validate it against a clean local database and the current remote migration history. Do not hand-create a timestamped migration file or apply DDL directly to production.

These findings are source-code inspection, not proof that this application worker is currently deployed or scheduled. No runtime behaviour is changed by this document.

## Current status

No production records, customer campaigns, queues, DNS, payments, worker schedules or deployments were changed while preparing this design. This document does not claim that an internal execution scope or worker is live.
