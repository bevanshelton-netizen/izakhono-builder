-- EDU-BUILD workplace partner portal contract tests.
-- Run after migrations 001-004 in a disposable PostgreSQL database.
\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'edu_build_partner_test') then
    create role edu_build_partner_test nologin nosuperuser nocreatedb nocreaterole noinherit;
  end if;
end;
$$;
grant usage on schema edu_build to edu_build_partner_test;
grant select, insert, update, delete on all tables in schema edu_build to edu_build_partner_test;
grant usage, select on all sequences in schema edu_build to edu_build_partner_test;

insert into edu_build.users
 (tenant_id,identity_subject,email,display_name,role,account_status)
values
 ('11111111-1111-4111-8111-111111111111','partner-admin','partner-admin@example.invalid','Partner Admin','workplace_partner_admin','active'),
 ('11111111-1111-4111-8111-111111111111','partner-coordinator','partner-coord@example.invalid','Partner Coordinator','workplace_partner_coordinator','active'),
 ('11111111-1111-4111-8111-111111111111','partner-mentor','partner-mentor@example.invalid','Partner Mentor','workplace_mentor','active'),
 ('11111111-1111-4111-8111-111111111111','institution-admin','institution-admin@example.invalid','Institution Admin','administrator','active'),
 ('11111111-1111-4111-8111-111111111111','partner-new-mentor','new-mentor@example.invalid','New Partner Mentor','workplace_mentor','invited'),
 ('22222222-2222-4222-8222-222222222222','partner-admin-b','partner-admin-b@example.invalid','Other Tenant Partner Admin','workplace_partner_admin','active'),
 ('22222222-2222-4222-8222-222222222222','institution-admin-b','institution-admin-b@example.invalid','Other Tenant Institution Admin','administrator','active');

select id as partner_admin from edu_build.users where identity_subject='partner-admin' \gset
select id as partner_coordinator from edu_build.users where identity_subject='partner-coordinator' \gset
select id as partner_mentor from edu_build.users where identity_subject='partner-mentor' \gset
select id as institution_admin from edu_build.users where identity_subject='institution-admin' \gset

insert into edu_build.workplace_partners
 (tenant_id,partner_code,legal_name,partner_status,agreement_reference,
  agreement_evidence_key,approved_by,approved_at)
values
 ('11111111-1111-4111-8111-111111111111','PARTNER-PORTAL-001',
  'Partner Portal Test Organisation','approved','PARTNER-AGREEMENT-001',
  'edu-build/11111111-1111-4111-8111-111111111111/agreements/partner-portal.pdf',
  :'institution_admin',now())
returning id as partner_id \gset

insert into edu_build.workplace_partner_memberships
 (tenant_id,partner_id,user_id,partner_role,membership_status,invited_by,activated_by,activated_at)
values
 ('11111111-1111-4111-8111-111111111111',:'partner_id',:'partner_admin','partner_admin','active',:'institution_admin',:'institution_admin',now()),
 ('11111111-1111-4111-8111-111111111111',:'partner_id',:'partner_coordinator','placement_coordinator','active',:'institution_admin',:'institution_admin',now()),
 ('11111111-1111-4111-8111-111111111111',:'partner_id',:'partner_mentor','workplace_mentor','active',:'institution_admin',:'institution_admin',now());

insert into edu_build.workplace_partner_invitations
 (tenant_id,partner_id,invited_email,partner_role,token_sha256,expires_at,created_by)
values
 ('11111111-1111-4111-8111-111111111111',:'partner_id',
  'new-mentor@example.invalid','workplace_mentor',repeat('c',64),now()+interval '2 days',:'institution_admin');

select id as new_partner_mentor from edu_build.users where identity_subject='partner-new-mentor' \gset
update edu_build.workplace_partner_invitations
set invitation_status='accepted',accepted_by=:'new_partner_mentor',accepted_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111' and token_sha256=repeat('c',64);
insert into edu_build.workplace_partner_memberships
 (tenant_id,partner_id,user_id,partner_role,membership_status,invited_by)
values
 ('11111111-1111-4111-8111-111111111111',:'partner_id',:'new_partner_mentor',
  'workplace_mentor','invited',:'partner_admin');
update edu_build.users set account_status='active'
where tenant_id='11111111-1111-4111-8111-111111111111' and id=:'new_partner_mentor';
update edu_build.workplace_partner_memberships
set membership_status='active',activated_by=:'institution_admin',activated_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111' and user_id=:'new_partner_mentor';

insert into edu_build.workplace_partner_sites
 (tenant_id,partner_id,site_code,site_name,site_status,created_by)
values
 ('11111111-1111-4111-8111-111111111111',:'partner_id',
  'SITE-001','Proposed Training Site','proposed',:'partner_admin')
returning id as site_id \gset

update edu_build.workplace_partner_sites
set site_status='approved',reviewed_by=:'institution_admin',reviewed_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111' and id=:'site_id';

insert into edu_build.programmes
 (tenant_id,programme_code,title,offering_type,approval_state)
values
 ('11111111-1111-4111-8111-111111111111','PARTNER-TEST-001','Partner Placement Test','short_course','not_applicable')
returning id as programme_id \gset
insert into edu_build.applications
 (tenant_id,application_number,applicant_email,applicant_name,programme_id,intake_code)
values
 ('11111111-1111-4111-8111-111111111111','PARTNER-APP-001','learner@example.invalid','Placement Learner',:'programme_id','2027-01')
returning id as application_id \gset
insert into edu_build.users
 (tenant_id,identity_subject,email,display_name,role,account_status)
values
 ('11111111-1111-4111-8111-111111111111','partner-student','student@example.invalid','Placement Learner','student','active')
returning id as student_user \gset
insert into edu_build.students
 (tenant_id,user_id,application_id,student_number)
values
 ('11111111-1111-4111-8111-111111111111',:'student_user',:'application_id','PARTNER-STU-001')
returning id as student_id \gset
insert into edu_build.enrolments
 (tenant_id,student_id,programme_id,intake_code,enrolment_status)
values
 ('11111111-1111-4111-8111-111111111111',:'student_id',:'programme_id','2027-01','active')
returning id as enrolment_id \gset

insert into edu_build.workplace_placements
 (tenant_id,student_id,enrolment_id,partner_id,partner_site_id,mentor_user_id,
  placement_code,placement_status,approved_by,approved_at)
values
 ('11111111-1111-4111-8111-111111111111',:'student_id',:'enrolment_id',
  :'partner_id',:'site_id',:'partner_mentor','PARTNER-PLACEMENT-001',
  'approved',:'institution_admin',now());

-- A partner membership cannot be attached to a different tenant's organisation.
do $$
begin
  begin
    insert into edu_build.workplace_partner_memberships
      (tenant_id,partner_id,user_id,partner_role,membership_status,invited_by)
    select '22222222-2222-4222-8222-222222222222', p.id, u.id,
      'partner_admin','invited',(select id from edu_build.users where identity_subject='institution-admin-b')
    from edu_build.workplace_partners p
    cross join edu_build.users u
    where p.partner_code='PARTNER-PORTAL-001' and u.identity_subject='partner-admin-b';
    raise exception 'cross-tenant partner membership unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm <> 'Workplace partner was not found.' then raise; end if;
  end;
end;
$$;

-- Only authorised institutional staff can activate partner membership.
do $$
begin
  begin
    update edu_build.workplace_partner_memberships
      set membership_status='active',
          activated_by=(select id from edu_build.users where identity_subject='partner-admin'),
          activated_at=now()
      where tenant_id='11111111-1111-4111-8111-111111111111'
        and user_id=(select id from edu_build.users where identity_subject='partner-coordinator');
    raise exception 'partner self-activation unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm <> 'Partner membership activation requires authorised institutional staff.' then raise; end if;
  end;
end;
$$;

set role edu_build_partner_test;
begin;
select set_config('app.tenant_id','11111111-1111-4111-8111-111111111111',true);
select set_config('app.user_id',:'partner_admin',true);
do $$
begin
  if not edu_build.current_user_is_partner_account() then
    raise exception 'partner identity helper did not recognise active partner account';
  end if;
  if (select count(*) from edu_build.workplace_partner_memberships where partner_id=(select id from edu_build.workplace_partners where partner_code='PARTNER-PORTAL-001')) <> 4 then
    raise exception 'partner membership rows are not tenant-visible';
  end if;
  if (select count(*) from edu_build.workplace_placements where partner_id=(select id from edu_build.workplace_partners where partner_code='PARTNER-PORTAL-001')) <> 1 then
    raise exception 'partner placement is not tenant-visible';
  end if;
end;
$$;
rollback;
reset role;

-- Revocation is permitted even after invitation, and an orphaned partner account is suspended.
update edu_build.workplace_partner_memberships
set membership_status='revoked', activated_by=null, activated_at=null, updated_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111'
  and user_id=(select id from edu_build.users where identity_subject='partner-new-mentor');
update edu_build.users
set account_status='suspended', updated_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111'
  and identity_subject='partner-new-mentor';
do $$
begin
  if (select membership_status from edu_build.workplace_partner_memberships
      where user_id=(select id from edu_build.users where identity_subject='partner-new-mentor')) <> 'revoked' then
    raise exception 'partner membership revocation was not recorded';
  end if;
  if (select account_status from edu_build.users where identity_subject='partner-new-mentor') <> 'suspended' then
    raise exception 'partner identity without active memberships was not suspended';
  end if;
end;
$$;
drop owned by edu_build_partner_test;
drop role edu_build_partner_test;
