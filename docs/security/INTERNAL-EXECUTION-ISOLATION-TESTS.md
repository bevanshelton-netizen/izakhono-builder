# Internal Execution Isolation — Security Test Matrix

**Status:** Test contract only; no live schema or worker changes.
**Applies to:** Proposed IZAKHONO-owned internal execution scope and queue.

## Existing live implementation constraints

The live business-engine schema was inspected on 2026-12-20.

- `business_engine_workspaces.owner_user_id` is nullable; `business_id` references `izakhono_businesses(id)`.
- Customer workspace RLS is based on `auth.uid() = owner_user_id`. A null owner is not a valid authenticated ownership model.
- `business_engine_jobs` references customer workspaces and currently allows job types `onboarding`, `provisioning`, `growth_plan`, `campaign`, `seo`, `lead_followup`, and `reporting`.
- `business_engine_job_steps` are children of those customer jobs.
- `business_engine_artifacts` references customer workspaces, jobs and steps.
- The minute cron `izakhono-business-engine-worker-every-minute` invokes `public.business_engine_worker_tick()`.
- That worker is SECURITY DEFINER and can bridge a `prepare_business_presence` step into the provisioner pipeline when its context exists. The bridge can create a provisioning job, steps and worker-queue record. This is a material side-effect boundary.
- Worker/claim RPCs are service-role-only in the inspected live ACLs. Preserve that restriction and use a private schema for the proposed internal queue.

## Required isolation tests

All tests must run in an isolated test database or transaction fixture. Do not seed production to test these cases.

| ID | Test | Expected result |
|---|---|---|
| ISE-001 | Anonymous role reads internal scopes/jobs/audit | Denied; no rows exposed |
| ISE-002 | Authenticated customer reads internal scopes/jobs/audit | Denied; no rows exposed |
| ISE-003 | Anonymous/authenticated inserts or updates internal jobs | Denied |
| ISE-004 | Customer claim RPC attempts to claim an internal job | No internal job returned |
| ISE-005 | Internal claim RPC attempts to claim a customer job | No customer job returned |
| ISE-006 | Internal worker claims a job for paused/draft/retired scope | Rejected; job remains unclaimed |
| ISE-007 | Internal worker claims task not in allowlist | Rejected and audited |
| ISE-008 | Internal job has no valid IZAKHONO business registry FK | Rejected by FK |
| ISE-009 | Duplicate idempotency key in same scope | Second insert is rejected or returns original job without duplicate execution |
| ISE-010 | Same idempotency key in different scopes | Behaviour follows documented scope-local uniqueness; no cross-scope collision |
| ISE-011 | Job retries after worker interruption | Bounded attempts, one active lease, idempotent artifact output |
| ISE-012 | Missing actor/service identity or invalid lease | Claim/finish rejected |
| ISE-013 | External publishing, customer messaging, paid advertising, payments, DNS, paid compute or production deployment task submitted to internal queue | Rejected before claim |
| ISE-014 | External action has no approval record | Rejected |
| ISE-015 | Approval payload hash differs from action payload | Rejected |
| ISE-016 | Approval expired, revoked, or already consumed | Rejected |
| ISE-017 | Approval is valid but action is outside approver's permitted scope | Rejected |
| ISE-018 | Customer business-engine worker is invoked while only internal jobs are queued | It processes no internal work and causes no internal side effect |
| ISE-019 | Internal worker is invoked while only customer jobs are queued | It processes no customer work |
| ISE-020 | Attempt to call customer onboarding RPC to create an internal scope | Rejected by architecture; no customer workspace, campaign or commercial order created |

## Side-effect boundary tests

The following are explicitly external side effects and must not be in the initial internal task allowlist:

- provision or publish a customer application/site;
- create or modify a DNS record;
- send email, WhatsApp, SMS or other customer communications;
- publish social posts or campaigns;
- activate paid advertising or incur spend;
- create, capture or refund a payment;
- provision paid compute or a paid external service;
- alter authentication, payment, billing or production security settings.

A preparation artifact such as a draft manifest or proposed campaign pack is not authorisation to execute it.

## Required audit event fields

Every internal state transition must append an event with:
- scope ID and business registry ID;
- job ID and task key;
- event type and timestamp;
- authenticated service identity;
- actor identity where a human approval is involved;
- idempotency key and payload hash;
- previous and new status;
- approval ID when applicable;
- outcome/error code.

Audit records must be append-only to the worker role. A separate tightly controlled maintenance path may correct records only through a documented audited procedure.

## Release gates

1. Confirm the proposed private schema is not exposed through the Supabase Data API.
2. Create the schema/tables using a generated migration after local Supabase CLI validation; do not hand-apply to production.
3. Add SQL tests for all cases above and test role grants/RLS explicitly.
4. Demonstrate cross-queue isolation with real claim functions under concurrent transactions.
5. Prove the customer worker's provisioner bridge cannot be reached from internal jobs.
6. Run security and performance advisors.
7. Obtain code review and explicit approval before merge and production migration.
8. After rollout, verify grants, policies, queue counts and worker logs without exposing personal identifiers.

## Explicit non-goals for the first release

No autonomous publishing, marketing spend, customer messaging, payment activity, DNS mutation, paid compute provisioning or production deployment. The first release is limited to internal inspection, validation, planning, drafting and non-public artifact generation.
