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
  if not exists (
    select 1 from pg_constraint where conname='application_intake_requests_tenant_id_idempotency_key_sha256_key'
  ) then raise exception 'Public application idempotency key must be unique per tenant'; end if;
  if not exists (
    select 1 from pg_constraint where conname='application_decision_requests_tenant_id_idempotency_key_sha256_key'
  ) then raise exception 'Admissions decision idempotency key must be unique per tenant'; end if;
  if not exists (
    select 1 from pg_constraint where conname='application_intake_requests_request_sha256_check'
  ) then raise exception 'Public application request checksum constraint is required'; end if;
end;
$$;
