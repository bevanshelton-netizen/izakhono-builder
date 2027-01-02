-- EDU-BUILD admissions conversion contract tests.
-- Run after migrations 001-005 in a disposable PostgreSQL database.
\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'edu_build_admissions_test') then
    create role edu_build_admissions_test nologin nosuperuser nocreatedb nocreaterole noinherit;
  end if;
end;
$$;
grant usage on schema edu_build to edu_build_admissions_test;
grant select, insert, update, delete on all tables in schema edu_build to edu_build_admissions_test;
grant usage, select on all sequences in schema edu_build to edu_build_admissions_test;

insert into edu_build.users
 (tenant_id,identity_subject,email,display_name,role,account_status)
values
 ('11111111-1111-4111-8111-111111111111','conversion-admissions','admissions@example.invalid','Admissions Officer','admissions_officer','active'),
 ('11111111-1111-4111-8111-111111111111','conversion-applicant-1','applicant1@example.invalid','Applicant One','applicant','active'),
 ('11111111-1111-4111-8111-111111111111','conversion-applicant-2','applicant2@example.invalid','Applicant Two','applicant','active');

select id as admissions_user from edu_build.users where identity_subject='conversion-admissions' \gset
select id as applicant_user_1 from edu_build.users where identity_subject='conversion-applicant-1' \gset
select id as applicant_user_2 from edu_build.users where identity_subject='conversion-applicant-2' \gset

insert into edu_build.programmes
 (tenant_id,programme_code,title,offering_type,approval_state,public_status,
  publication_evidence_key,publication_verified_by,publication_verified_at)
values
 ('11111111-1111-4111-8111-111111111111','CONVERSION-001','Conversion Test Short Course',
  'short_course','not_applicable','published',
  'edu-build/11111111-1111-4111-8111-111111111111/publication/conversion-001.pdf',
  :'admissions_user',now())
returning id as programme_id \gset

insert into edu_build.applications
 (tenant_id,application_number,applicant_user_id,applicant_email,applicant_name,
  programme_id,intake_code,application_status,privacy_notice_version,privacy_acknowledged_at)
values
 ('11111111-1111-4111-8111-111111111111','CONV-APP-001',:'applicant_user_1',
  'applicant1@example.invalid','Applicant One',:'programme_id','2027-01',
  'accepted','privacy-v1',now()),
 ('11111111-1111-4111-8111-111111111111','CONV-APP-002',:'applicant_user_2',
  'applicant2@example.invalid','Applicant Two',:'programme_id','2027-01',
  'conditionally_accepted','privacy-v1',now());

select id as application_1 from edu_build.applications where application_number='CONV-APP-001' \gset
select id as application_2 from edu_build.applications where application_number='CONV-APP-002' \gset

-- Model the service's atomic sequence reservation and student conversion transaction.
insert into edu_build.student_number_sequences (tenant_id,admission_year,last_issued)
values ('11111111-1111-4111-8111-111111111111',2027,1)
on conflict (tenant_id,admission_year)
do update set last_issued=edu_build.student_number_sequences.last_issued+1
returning last_issued as sequence_1 \gset
insert into edu_build.student_number_sequences (tenant_id,admission_year,last_issued)
values ('11111111-1111-4111-8111-111111111111',2027,1)
on conflict (tenant_id,admission_year)
do update set last_issued=edu_build.student_number_sequences.last_issued+1
returning last_issued as sequence_2 \gset

update edu_build.users set role='student'
where id in (:'applicant_user_1',:'applicant_user_2')
  and tenant_id='11111111-1111-4111-8111-111111111111';

insert into edu_build.students
 (tenant_id,user_id,application_id,student_number,student_status)
values
 ('11111111-1111-4111-8111-111111111111',:'applicant_user_1',:'application_1',
  'EBI-2027-'||lpad(:'sequence_1',6,'0'),'active'),
 ('11111111-1111-4111-8111-111111111111',:'applicant_user_2',:'application_2',
  'EBI-2027-'||lpad(:'sequence_2',6,'0'),'active');

select id as student_1 from edu_build.students where application_id=:'application_1' \gset
select id as student_2 from edu_build.students where application_id=:'application_2' \gset

insert into edu_build.enrolments
 (tenant_id,student_id,programme_id,intake_code,enrolment_status)
values
 ('11111111-1111-4111-8111-111111111111',:'student_1',:'programme_id','2027-01','pending'),
 ('11111111-1111-4111-8111-111111111111',:'student_2',:'programme_id','2027-01','pending');

select id as enrolment_1 from edu_build.enrolments where student_id=:'student_1' \gset
select id as enrolment_2 from edu_build.enrolments where student_id=:'student_2' \gset

update edu_build.applications set application_status='converted'
where tenant_id='11111111-1111-4111-8111-111111111111'
  and id in (:'application_1',:'application_2');

insert into edu_build.admission_conversions
 (tenant_id,application_id,student_id,enrolment_id,idempotency_key,created_by)
values
 ('11111111-1111-4111-8111-111111111111',:'application_1',:'student_1',:'enrolment_1','convert-app-0001',:'admissions_user'),
 ('11111111-1111-4111-8111-111111111111',:'application_2',:'student_2',:'enrolment_2','convert-app-0002',:'admissions_user');

do $$
begin
  if (select count(*) from edu_build.students where tenant_id='11111111-1111-4111-8111-111111111111' and student_number like 'EBI-2027-%') <> 2 then
    raise exception 'expected two issued institutional student numbers';
  end if;
  if (select count(distinct student_number) from edu_build.students where tenant_id='11111111-1111-4111-8111-111111111111' and student_number like 'EBI-2027-%') <> 2 then
    raise exception 'student number sequence produced a duplicate';
  end if;
  if (select count(*) from edu_build.admission_conversions where tenant_id='11111111-1111-4111-8111-111111111111') <> 2 then
    raise exception 'expected two immutable conversion records';
  end if;
end;
$$;

do $$
begin
  begin
    insert into edu_build.admission_conversions
      (tenant_id,application_id,student_id,enrolment_id,idempotency_key,created_by)
    select c.tenant_id,c.application_id,c.student_id,c.enrolment_id,
      'convert-app-duplicate',c.created_by
    from edu_build.admission_conversions c
    where c.application_id=(select id from edu_build.applications where application_number='CONV-APP-001');
    raise exception 'duplicate application conversion unexpectedly accepted';
  exception when unique_violation then null;
  end;
  begin
    update edu_build.admission_conversions set idempotency_key='tampered-key'
    where tenant_id='11111111-1111-4111-8111-111111111111';
    raise exception 'conversion record mutation unexpectedly accepted';
  exception when raise_exception then
    if sqlerrm <> 'Admission conversion records are immutable.' then raise; end if;
  end;
end;
$$;

set role edu_build_admissions_test;
begin;
select set_config('app.tenant_id','11111111-1111-4111-8111-111111111111',true);
select set_config('app.user_id',:'admissions_user',true);
do $$
begin
  if (select count(*) from edu_build.admission_conversions) <> 2 then
    raise exception 'admissions role cannot read tenant-scoped conversion records';
  end if;
  if exists (select 1 from edu_build.admission_conversions where tenant_id='22222222-2222-4222-8222-222222222222') then
    raise exception 'cross-tenant admission conversion data is visible';
  end if;
end;
$$;
rollback;
reset role;
drop owned by edu_build_admissions_test;
drop role edu_build_admissions_test;
