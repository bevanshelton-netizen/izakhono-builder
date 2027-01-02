-- EDU-BUILD tenant isolation and programme publication contract tests.
-- Run as a database administrator against a disposable PostgreSQL database.
\set ON_ERROR_STOP on
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'edu_build_runtime_test') then
    create role edu_build_runtime_test nologin nosuperuser nocreatedb nocreaterole noinherit;
  end if;
end;
$$;
grant usage on schema edu_build to edu_build_runtime_test;
grant select, insert, update, delete on all tables in schema edu_build to edu_build_runtime_test;
grant usage, select on all sequences in schema edu_build to edu_build_runtime_test;
set role edu_build_runtime_test;
begin;
select set_config('app.tenant_id', '', true);
do $$
declare n integer;
begin
  select count(*) into n from edu_build.programmes;
  if n <> 0 then raise exception 'tenantless session unexpectedly saw % programme rows', n; end if;
end;
$$;
rollback;
reset role;

insert into edu_build.users (tenant_id, identity_subject, email, display_name, role, account_status)
values
 ('11111111-1111-4111-8111-111111111111','test-a','a@example.invalid','Tenant A','administrator','active'),
 ('22222222-2222-4222-8222-222222222222','test-b','b@example.invalid','Tenant B','administrator','active');

insert into edu_build.programmes
 (tenant_id, programme_code, title, offering_type, approval_state, public_status)
values
 ('11111111-1111-4111-8111-111111111111','A-001','Tenant A Draft Course','short_course','not_applicable','draft'),
 ('22222222-2222-4222-8222-222222222222','B-001','Tenant B Draft Course','short_course','not_applicable','draft');

-- A public listing must have a separate publication evidence record, even for
-- a short course that does not require formal qualification approval.
do $$
begin
  begin
    insert into edu_build.programmes
      (tenant_id, programme_code, title, offering_type, approval_state, public_status)
    values
      ('11111111-1111-4111-8111-111111111111','A-FAIL','Missing publication evidence','short_course','not_applicable','published');
    raise exception 'publication without evidence unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$$;

insert into edu_build.programmes
  (tenant_id, programme_code, title, offering_type, approval_state, public_status,
   publication_evidence_key, publication_verified_by, publication_verified_at)
values
  ('11111111-1111-4111-8111-111111111111','A-002','Verified short course','short_course','not_applicable','published',
   'programme-publication/tenant-a/A-002/evidence.pdf',
   (select id from edu_build.users where tenant_id = '11111111-1111-4111-8111-111111111111' and identity_subject = 'test-a'),
   now());

-- A formally regulated offering still needs its own approval evidence.
do $$
begin
  begin
    insert into edu_build.programmes
      (tenant_id, programme_code, title, offering_type, approval_state, public_status,
       publication_evidence_key, publication_verified_by, publication_verified_at)
    values
      ('11111111-1111-4111-8111-111111111111','A-FORMAL','Unapproved formal qualification',
       'formal_qualification','pending','published',
       'programme-publication/tenant-a/A-FORMAL/evidence.pdf',
       (select id from edu_build.users where tenant_id = '11111111-1111-4111-8111-111111111111' and identity_subject = 'test-a'),
       now());
    raise exception 'unapproved formal qualification unexpectedly published';
  exception when check_violation then
    null;
  end;
end;
$$;

set role edu_build_runtime_test;
begin;
select set_config('app.tenant_id', '11111111-1111-4111-8111-111111111111', true);
do $$
declare n integer;
begin
  select count(*) into n from edu_build.programmes;
  if n <> 2 then raise exception 'tenant A expected 2 programme rows, got %', n; end if;
  if exists (select 1 from edu_build.programmes where programme_code = 'B-001') then
    raise exception 'tenant A can see tenant B data';
  end if;
end;
$$;
do $$
begin
  begin
    insert into edu_build.programmes
      (tenant_id, programme_code, title, offering_type)
    values
      ('22222222-2222-4222-8222-222222222222','A-X','Cross Tenant Attempt','short_course');
    raise exception 'cross-tenant insert unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
rollback;
reset role;

insert into edu_build.audit_events (tenant_id, event_type, entity_type, entity_id)
values ('11111111-1111-4111-8111-111111111111','test.created','test','one');
set role edu_build_runtime_test;
begin;
select set_config('app.tenant_id', '11111111-1111-4111-8111-111111111111', true);
do $$
declare audit_id bigint;
begin
  select id into audit_id from edu_build.audit_events limit 1;
  begin
    update edu_build.audit_events set event_type = 'tampered' where id = audit_id;
    raise exception 'audit update unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'EDU-BUILD audit events are append-only' then raise; end if;
  end;
end;
$$;
rollback;
reset role;
drop owned by edu_build_runtime_test;
drop role edu_build_runtime_test;
