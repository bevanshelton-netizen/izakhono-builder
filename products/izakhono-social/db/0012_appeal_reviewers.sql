-- Individual CONNECTA appeal-review grants. Access is tied to an active account session
-- and a server-side grant; the client cannot nominate or impersonate a reviewer.
create table if not exists appeal_reviewers (
  account_id uuid primary key references accounts(id) on delete cascade,
  granted_by text not null,
  grant_reason text not null check (length(trim(grant_reason)) > 0),
  can_read_queue boolean not null default true,
  can_decide boolean not null default true,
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

create index if not exists appeal_reviewers_active_idx
  on appeal_reviewers(account_id)
  where revoked_at is null;

comment on table appeal_reviewers is
  'Server-managed least-privilege grants for individual CONNECTA safety appeal reviewers. Revocation preserves the grant history.';
