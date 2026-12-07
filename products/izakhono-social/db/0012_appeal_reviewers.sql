-- Individual CONNECTA appeal-review grants. Access is tied to an active account session
-- and a server-side grant; the client cannot nominate or impersonate a reviewer.
create table if not exists appeal_reviewers (
  id bigserial primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  granted_by text not null,
  grant_reason text not null check (length(trim(grant_reason)) > 0),
  can_read_queue boolean not null,
  can_decide boolean not null,
  granted_at timestamptz not null default now(),
  revoked_by text,
  revocation_reason text,
  revoked_at timestamptz,
  check (can_read_queue or can_decide),
  check (
    (revoked_at is null and revoked_by is null and revocation_reason is null)
    or
    (revoked_at is not null and revoked_by is not null and length(trim(revocation_reason)) > 0)
  )
);

create unique index if not exists appeal_reviewers_one_active_grant_idx
  on appeal_reviewers(account_id)
  where revoked_at is null;

comment on table appeal_reviewers is
  'Server-managed least-privilege grants for individual CONNECTA safety appeal reviewers. Each grant is a history row; revocation preserves it and a later grant creates a new row.';
