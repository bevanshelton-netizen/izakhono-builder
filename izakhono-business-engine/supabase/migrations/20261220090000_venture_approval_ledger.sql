-- IZAKHONO venture approval ledger v1
-- Append-only owner decisions; this migration does not execute approved work.
create table if not exists public.business_engine_venture_decisions (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null,
  workspace_id uuid not null,
  owner_user_id uuid not null,
  stage_key text not null check (stage_key in ('identity','compliance','brand','website','commerce','communications','marketing','acceptance')),
  decision text not null check (decision in ('approved','rejected')),
  reason text not null check (char_length(reason) between 1 and 2000),
  evidence_ref text,
  created_at timestamptz not null default now(),
  unique (job_id, stage_key)
);
create index if not exists business_engine_venture_decisions_owner_idx
  on public.business_engine_venture_decisions(owner_user_id, created_at desc);
alter table public.business_engine_venture_decisions enable row level security;
comment on table public.business_engine_venture_decisions is
  'Append-only owner decisions for venture construction stages. Approval records do not themselves execute external actions.';
