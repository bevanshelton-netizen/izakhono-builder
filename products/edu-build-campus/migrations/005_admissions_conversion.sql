-- EDU-BUILD admissions-to-student conversion and institution-issued student numbers.
-- Atomic, idempotent conversion; apply only after migrations 001-004.

begin;

create table if not exists edu_build.student_number_sequences (
  tenant_id uuid not null,
  admission_year integer not null check (admission_year between 2000 and 2200),
  last_issued bigint not null default 0 check (last_issued >= 0),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, admission_year)
);

create unique index if not exists edu_build_students_application_uq
  on edu_build.students (tenant_id, application_id);

create table if not exists edu_build.admission_conversions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  application_id uuid not null,
  student_id uuid not null,
  enrolment_id uuid not null,
  idempotency_key text not null,
  created_by uuid not null,
  converted_at timestamptz not null default now(),
  unique (tenant_id, application_id),
  unique (tenant_id, idempotency_key),
  unique (tenant_id, id),
  foreign key (tenant_id, application_id)
    references edu_build.applications (tenant_id, id) on delete restrict,
  foreign key (tenant_id, student_id)
    references edu_build.students (tenant_id, id) on delete restrict,
  foreign key (tenant_id, enrolment_id)
    references edu_build.enrolments (tenant_id, id) on delete restrict,
  foreign key (tenant_id, created_by)
    references edu_build.users (tenant_id, id) on delete restrict,
  check (length(idempotency_key) between 8 and 128)
);

create or replace function edu_build.validate_admission_conversion()
returns trigger language plpgsql as $edu$
declare app_state text; app_user uuid; student_user uuid; student_app uuid;
        enrolment_student uuid; actor_role text;
begin
  select application_status, applicant_user_id into app_state, app_user
  from edu_build.applications
  where tenant_id = new.tenant_id and id = new.application_id;
  if not found or app_state <> 'converted' then
    raise exception 'Admission conversion requires an accepted application converted in the same transaction.';
  end if;
  select user_id, application_id into student_user, student_app
  from edu_build.students
  where tenant_id = new.tenant_id and id = new.student_id;
  if not found or student_app <> new.application_id or student_user <> app_user then
    raise exception 'Admission conversion student must belong to the accepted applicant.';
  end if;
  select student_id into enrolment_student
  from edu_build.enrolments
  where tenant_id = new.tenant_id and id = new.enrolment_id;
  if not found or enrolment_student <> new.student_id then
    raise exception 'Admission conversion enrolment must belong to the converted student.';
  end if;
  select role into actor_role from edu_build.users
  where tenant_id = new.tenant_id and id = new.created_by and account_status = 'active';
  if not found or actor_role not in ('admissions_officer','registrar','administrator') then
    raise exception 'Student conversion must be performed by authorised admissions or registry staff.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_admission_conversion_guard on edu_build.admission_conversions;
create trigger edu_build_admission_conversion_guard
before insert or update on edu_build.admission_conversions
for each row execute function edu_build.validate_admission_conversion();

create or replace function edu_build.reject_admission_conversion_mutation()
returns trigger language plpgsql as $edu$
begin
  raise exception 'Admission conversion records are immutable.';
end;
$edu$;
drop trigger if exists edu_build_admission_conversions_immutable on edu_build.admission_conversions;
create trigger edu_build_admission_conversions_immutable
before update or delete on edu_build.admission_conversions
for each row execute function edu_build.reject_admission_conversion_mutation();

do $edu$
declare table_name text;
begin
  foreach table_name in array array['student_number_sequences','admission_conversions']
  loop
    execute format('alter table edu_build.%I enable row level security', table_name);
    execute format('alter table edu_build.%I force row level security', table_name);
    execute format('drop policy if exists tenant_isolation on edu_build.%I', table_name);
    execute format(
      'create policy tenant_isolation on edu_build.%I using (tenant_id = edu_build.current_tenant_id()) with check (tenant_id = edu_build.current_tenant_id())',
      table_name
    );
  end loop;
end;
$edu$;

commit;
