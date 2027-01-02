-- EDU-BUILD public admissions intake and decision-ledger contracts.
\set ON_ERROR_STOP on

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'application_number_sequences',
    'application_intake_requests',
    'application_decision_requests'
  ]
  loop
    if not exists (
      select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='edu_build' and c.relname=table_name
        and c.relrowsecurity and c.relforcerowsecurity
    ) then
      raise exception 'Admissions idempotency table % must enforce tenant RLS', table_name;
    end if;
  end loop;
  -- The migration deliberately assigns stable, explicit constraint names.
  -- Assert those names rather than PostgreSQL's generated table/column names.
  if not exists (
    select 1 from pg_constraint
    where conname='application_intake_idempotency_uq'
      and conrelid='edu_build.application_intake_requests'::regclass
      and contype='u'
  ) then raise exception 'Public application idempotency key must be unique per tenant'; end if;
  if not exists (
    select 1 from pg_constraint
    where conname='application_decision_idempotency_uq'
      and conrelid='edu_build.application_decision_requests'::regclass
      and contype='u'
  ) then raise exception 'Admissions decision idempotency key must be unique per tenant'; end if;
  if not exists (
    select 1 from pg_constraint
    where conname='application_intake_requests_request_sha256_check'
      and conrelid='edu_build.application_intake_requests'::regclass
      and contype='c'
  ) then raise exception 'Public application request checksum constraint is required'; end if;
end;
$$;
