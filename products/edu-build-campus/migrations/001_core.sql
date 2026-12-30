-- EDU-BUILD Digital Campus — PostgreSQL core foundation
-- Draft migration. Review and apply only through IZAKHONO's controlled migration runner.
-- Authentication MUST set app.tenant_id and app.user_id from a verified
-- Registry/FORTRESS session inside each transaction. Never trust client values.

begin;

create schema if not exists edu_build;

create or replace function edu_build.current_tenant_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.tenant_id', true), '')::uuid
$$;

create or replace function edu_build.current_user_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create table if not exists edu_build.users (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  identity_subject text not null,
  email text not null,
  display_name text not null,
  role text not null check (role in (
    'student','applicant','lecturer','assessor','academic_advisor',
    'admissions_officer','finance_officer','programme_manager',
    'registrar','quality_assurance','workplace_mentor','administrator'
  )),
  account_status text not null default 'invited'
    check (account_status in ('invited','active','suspended','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, identity_subject),
  unique (tenant_id, id)
);

create unique index if not exists edu_build_users_email_uq
  on edu_build.users (tenant_id, lower(email));

create table if not exists edu_build.programmes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  programme_code text not null,
  title text not null,
  description text,
  offering_type text not null check (offering_type in (
    'formal_qualification','occupational_qualification','skills_programme',
    'short_course','exam_preparation'
  )),
  nqf_level smallint check (nqf_level between 1 and 10),
  credits numeric(8,2) check (credits is null or credits >= 0),
  duration_months integer check (duration_months is null or duration_months > 0),
  delivery_mode text not null default 'online'
    check (delivery_mode in ('online','blended','workplace','in_person')),
  approval_state text not null default 'not_assessed'
    check (approval_state in (
      'not_assessed','researching','application_in_progress','pending',
      'verified_approved','expired','suspended','withdrawn','not_applicable'
    )),
  approval_authority text,
  approval_reference text,
  approval_evidence_key text,
  approval_valid_from date,
  approval_valid_until date,
  public_status text not null default 'draft'
    check (public_status in ('draft','review','published','archived')),
  publication_evidence_key text,
  publication_verified_by uuid,
  publication_verified_at timestamptz,
  accreditation_disclosure text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, programme_code),
  unique (tenant_id, id),
  foreign key (tenant_id, publication_verified_by)
    references edu_build.users (tenant_id, id),
  check (
    (publication_evidence_key is null and publication_verified_by is null and publication_verified_at is null)
    or
    (publication_evidence_key is not null and publication_verified_by is not null and publication_verified_at is not null)
  ),
  check (
    public_status <> 'published'
    or (
      publication_evidence_key is not null
      and publication_verified_by is not null
      and publication_verified_at is not null
    )
  ),
  check (
    public_status <> 'published'
    or offering_type not in ('formal_qualification','occupational_qualification','skills_programme')
    or (
      approval_state = 'verified_approved'
      and approval_authority is not null
      and approval_reference is not null
      and approval_evidence_key is not null
      and (approval_valid_until is null or approval_valid_until >= current_date)
    )
  )
);

create index if not exists edu_build_programmes_public_idx
  on edu_build.programmes (tenant_id, public_status, offering_type);

create table if not exists edu_build.applications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  application_number text not null,
  applicant_user_id uuid,
  assigned_admissions_user_id uuid,
  applicant_email text not null,
  applicant_name text not null,
  programme_id uuid not null,
  intake_code text not null,
  application_status text not null default 'draft'
    check (application_status in (
      'draft','submitted','documents_required','under_review',
      'accepted','conditionally_accepted','declined','withdrawn','converted'
    )),
  submitted_at timestamptz,
  decision_at timestamptz,
  decision_by uuid,
  decision_reason text,
  privacy_notice_version text,
  privacy_acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, application_number),
  unique (tenant_id, id),
  foreign key (tenant_id, programme_id)
    references edu_build.programmes (tenant_id, id),
  foreign key (tenant_id, applicant_user_id)
    references edu_build.users (tenant_id, id),
  foreign key (tenant_id, assigned_admissions_user_id)
    references edu_build.users (tenant_id, id),
  check (
    (privacy_notice_version is null and privacy_acknowledged_at is null)
    or
    (privacy_notice_version is not null and privacy_acknowledged_at is not null)
  ),
  foreign key (tenant_id, decision_by)
    references edu_build.users (tenant_id, id)
);

create index if not exists edu_build_applications_queue_idx
  on edu_build.applications (tenant_id, application_status, created_at desc);

create table if not exists edu_build.application_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  application_id uuid not null,
  document_type text not null,
  object_key text not null,
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  media_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  verification_status text not null default 'pending'
    check (verification_status in ('pending','verified','rejected','expired')),
  verified_by uuid,
  verified_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, application_id)
    references edu_build.applications (tenant_id, id) on delete cascade,
  foreign key (tenant_id, verified_by)
    references edu_build.users (tenant_id, id)
);

create table if not exists edu_build.students (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  application_id uuid not null,
  student_number text not null,
  student_status text not null default 'active'
    check (student_status in ('active','deferred','suspended','completed','withdrawn')),
  admission_date date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, student_number),
  unique (tenant_id, user_id),
  unique (tenant_id, id),
  foreign key (tenant_id, user_id)
    references edu_build.users (tenant_id, id),
  foreign key (tenant_id, application_id)
    references edu_build.applications (tenant_id, id)
);

create table if not exists edu_build.enrolments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  student_id uuid not null,
  programme_id uuid not null,
  intake_code text not null,
  enrolment_status text not null default 'pending'
    check (enrolment_status in ('pending','active','paused','completed','cancelled')),
  start_date date,
  expected_end_date date,
  actual_end_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, student_id)
    references edu_build.students (tenant_id, id),
  foreign key (tenant_id, programme_id)
    references edu_build.programmes (tenant_id, id)
);

create index if not exists edu_build_enrolments_student_idx
  on edu_build.enrolments (tenant_id, student_id, enrolment_status);

create table if not exists edu_build.audit_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  actor_user_id uuid,
  event_type text not null,
  entity_type text not null,
  entity_id text not null,
  request_id text,
  occurred_at timestamptz not null default now(),
  event_data jsonb not null default '{}'::jsonb,
  foreign key (tenant_id, actor_user_id)
    references edu_build.users (tenant_id, id)
);

create index if not exists edu_build_audit_timeline_idx
  on edu_build.audit_events (tenant_id, occurred_at desc);

create or replace function edu_build.reject_audit_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'EDU-BUILD audit events are append-only';
end;
$$;

drop trigger if exists edu_build_audit_immutable on edu_build.audit_events;
create trigger edu_build_audit_immutable
before update or delete on edu_build.audit_events
for each row execute function edu_build.reject_audit_mutation();

-- Fail closed: no tenant context means no tenant rows are visible or mutable.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'users','programmes','applications','application_documents',
    'students','enrolments','audit_events'
  ]
  loop
    execute format('alter table edu_build.%I enable row level security', table_name);
    execute format('alter table edu_build.%I force row level security', table_name);
    execute format(
      'drop policy if exists tenant_isolation on edu_build.%I', table_name
    );
    execute format(
      'create policy tenant_isolation on edu_build.%I
       using (tenant_id = edu_build.current_tenant_id())
       with check (tenant_id = edu_build.current_tenant_id())',
      table_name
    );
  end loop;
end;
$$;

commit;
