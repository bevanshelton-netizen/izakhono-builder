# IZAKHONO durable worker queue — activation runbook

## Scope

Migration `0032_iz_worker_queue_leases.sql` adds lease-based operations to the existing `public.iz_worker_jobs`, `public.iz_worker_events`, and `public.iz_worker_registry` tables.

The current integration wraps one `command` worker tick in a durable queue job. It does **not** yet provide distributed fan-out to multiple specialist workers, nor does it move every agent plan/step checkpoint into Supabase. Do not describe it as a fully parallel workforce.

## Existing infrastructure preflight (read-only inspection completed 2026-12-01)

- Supabase project: `yfawrenhudjomhnglfhq`.
- `iz_worker_jobs.id` and `iz_worker_events.job_id` are UUID-compatible.
- The jobs table has the required fields: `job_key`, `worker_key`, `job_type`, `priority`, `status`, `payload`, `result`, `attempts`, `max_attempts`, `not_before`, `claimed_at`, `completed_at`, `error_message`, `created_at`, and `updated_at`.
- The events table has `job_id`, `worker_key`, `event_type`, and JSONB `detail`.
- `job_key` is unique; the jobs table accepts `queued`, `running`, `completed`, `blocked`, `failed`, and `cancelled`.
- Worker registry key `command` was observed as active and ready.
- The three tables have RLS enabled and no direct table policies. The proposed RPCs are granted only to `service_role`; never expose that key to browser/client code.

This inspection is a point-in-time check, not a substitute for a fresh preflight immediately before migration.

## Required GitHub Actions secrets

Configure these repository Actions secrets only after confirming the target project and environment:

- `SUPABASE_URL`: URL for the intended IZAKHONO Supabase project.
- `SUPABASE_SERVICE_ROLE_KEY`: that project's service-role key.

Do not paste either value into source files, pull-request comments, logs, issue descriptions, or chat. Do not print or echo secret values during verification. The current connector inspection did not establish whether these GitHub secrets are configured.

## Controlled activation sequence

1. Confirm the GitHub secrets exist and point to the intended **non-production** Supabase project. Verify presence without revealing values.
2. Take/verify a recoverable database backup or snapshot under the owner's existing backup policy.
3. Review the migration against the latest schema and confirm the five RPC signatures and grants.
4. Apply migration `0032` to non-production only.
5. Verify the five RPCs exist, their execute privileges are restricted to `service_role`, and RLS remains enabled.
6. Run a dedicated test job using a unique test key. Verify enqueue, claim, heartbeat, completion, and the corresponding event ledger records.
7. Test failure/retry and expired-lease reclamation with disposable test jobs. Confirm stale lease tokens cannot heartbeat, complete, or fail a reclaimed job.
8. Inspect GitHub Actions logs and database events for evidence. Do not treat a green CI run as proof that a live queue job ran.
9. Only after the non-production proof, request explicit owner approval before applying the migration or enabling the queue against production.

## Rollback and safety

- Do not drop existing queue tables, delete historical jobs/events, or truncate data.
- If activation fails, disable the workflow's durable-queue requirement and restore the prior workflow configuration; preserve the additive migration and evidence for diagnosis.
- Do not remove lease columns or functions as an automatic rollback. Any database rollback requires a separate reviewed migration and explicit approval.
- Never merge, deploy, run production migrations, or expose service credentials as part of this runbook without explicit informed approval.

## Current status

- Code and migration are in PR #878 on branch `autonomy/worker-recovery-mainline-2026-12-01`.
- CI has validated the migration contract and queue client tests on the PR commit.
- Live migration: **not applied**.
- Live queue exercise: **not performed**.
- The Continuous Execution runner now performs a fail-closed credential preflight at startup, executes the worker task once per run (rather than leaving a prior completed state to suppress future ticks), and includes safe worker/queue evidence in its JSON summary.
- The latest Continuous Execution log showed both configured `IZAKHONO_SUPABASE_URL` and `IZAKHONO_SUPABASE_SERVICE_ROLE_KEY` values empty. Treat the required Actions secrets as **not configured/available** until corrected and verified without revealing values.
- A read-only database check found **zero** `autonomy-agent-worker-tick` jobs; no durable queue tick has been submitted.
- Production activation: **not authorized**.
