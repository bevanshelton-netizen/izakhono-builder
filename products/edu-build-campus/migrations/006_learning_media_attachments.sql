-- EDU-BUILD private learning media and assessment attachment metadata.
-- Files are stored only in IZAKHONO private object storage; the database stores
-- opaque object keys, checksums and scan metadata. Apply after migrations 001-005.

begin;

create table if not exists edu_build.assessment_submission_attachments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  submission_id uuid not null,
  object_key text not null,
  sha256 char(64) not null check (sha256 ~ '^[a-f0-9]{64}$'),
  media_type text not null check (media_type in ('application/pdf','image/jpeg','image/png')),
  file_size_bytes integer not null check (file_size_bytes between 1 and 10485760),
  uploaded_by uuid not null,
  uploaded_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, submission_id, sha256),
  foreign key (tenant_id, submission_id)
    references edu_build.assessment_submissions (tenant_id, id) on delete restrict,
  foreign key (tenant_id, uploaded_by)
    references edu_build.users (tenant_id, id),
  check (object_key like ('edu-build/' || tenant_id::text || '/assessment/%'))
);

create index if not exists edu_build_assessment_attachments_submission_idx
  on edu_build.assessment_submission_attachments (tenant_id, submission_id, uploaded_at);

create table if not exists edu_build.lesson_media_assets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  lesson_id uuid not null,
  object_key text not null,
  sha256 char(64) not null check (sha256 ~ '^[a-f0-9]{64}$'),
  media_type text not null check (media_type in (
    'application/pdf','image/jpeg','image/png','video/mp4','audio/mpeg','audio/wav'
  )),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 104857600),
  uploaded_by uuid not null,
  uploaded_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, lesson_id, sha256),
  foreign key (tenant_id, lesson_id)
    references edu_build.lessons (tenant_id, id) on delete restrict,
  foreign key (tenant_id, uploaded_by)
    references edu_build.users (tenant_id, id),
  check (object_key like ('edu-build/' || tenant_id::text || '/learning/%'))
);

create index if not exists edu_build_lesson_media_lesson_idx
  on edu_build.lesson_media_assets (tenant_id, lesson_id, uploaded_at);

create or replace function edu_build.validate_assessment_submission_attachment()
returns trigger language plpgsql as $edu$
declare actor_id uuid; actor_role text; owner_user_id uuid;
        submission_state text; due_value timestamptz;
        allow_late boolean; late_deadline_value timestamptz;
begin
  actor_id := edu_build.current_user_id();
  select u.role into actor_role
  from edu_build.users u
  where u.tenant_id = new.tenant_id and u.id = actor_id and u.account_status = 'active';
  select st.user_id, sub.submission_status, a.due_at, a.allow_late_submissions, a.late_deadline
    into owner_user_id, submission_state, due_value, allow_late, late_deadline_value
  from edu_build.assessment_submissions sub
  join edu_build.students st on st.tenant_id = sub.tenant_id and st.id = sub.student_id
  join edu_build.assignments a on a.tenant_id = sub.tenant_id and a.id = sub.assignment_id
  where sub.tenant_id = new.tenant_id and sub.id = new.submission_id;
  if not found or actor_id is null or actor_role is distinct from 'student' or actor_id is distinct from owner_user_id then
    raise exception 'Only the student who owns an assessment submission may attach evidence.';
  end if;
  if submission_state <> 'submitted' then
    raise exception 'Assessment attachments may only be added to a submitted, unmarked response.';
  end if;
  if (select count(*) from edu_build.assessment_submission_attachments a
      where a.tenant_id = new.tenant_id and a.submission_id = new.submission_id) >= 10 then
    raise exception 'An assessment submission may contain no more than ten file attachments.';
  end if;
  if due_value is not null and now() > due_value
     and (allow_late is distinct from true or late_deadline_value is null or now() > late_deadline_value) then
    raise exception 'The assessment attachment window has closed.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_assessment_attachment_guard on edu_build.assessment_submission_attachments;
create trigger edu_build_assessment_attachment_guard
before insert or update on edu_build.assessment_submission_attachments
for each row execute function edu_build.validate_assessment_submission_attachment();

create or replace function edu_build.validate_lesson_media_asset()
returns trigger language plpgsql as $edu$
declare actor_id uuid; actor_role text; lesson_state text; target_course uuid;
begin
  actor_id := edu_build.current_user_id();
  select u.role into actor_role
  from edu_build.users u
  where u.tenant_id = new.tenant_id and u.id = actor_id and u.account_status = 'active';
  select l.lesson_status, m.course_id into lesson_state, target_course
  from edu_build.lessons l
  join edu_build.course_modules m on m.tenant_id = l.tenant_id and m.id = l.module_id
  where l.tenant_id = new.tenant_id and l.id = new.lesson_id;
  if not found then raise exception 'Lesson media target was not found.'; end if;
  if lesson_state not in ('draft','review') then
    raise exception 'Published lesson media is immutable; create a reviewed lesson revision.';
  end if;
  if actor_role is null or actor_role not in ('lecturer','programme_manager','administrator')
     or (actor_role = 'lecturer' and not exists (
       select 1 from edu_build.course_staff_assignments csa
       where csa.tenant_id = new.tenant_id and csa.course_id = target_course
         and csa.staff_user_id = actor_id and csa.assignment_role = 'lecturer'
     )) then
    raise exception 'Lesson media upload requires an assigned lecturer or authorised programme manager.';
  end if;
  return new;
end;
$edu$;
drop trigger if exists edu_build_lesson_media_guard on edu_build.lesson_media_assets;
create trigger edu_build_lesson_media_guard
before insert or update on edu_build.lesson_media_assets
for each row execute function edu_build.validate_lesson_media_asset();

create or replace function edu_build.reject_learning_media_mutation()
returns trigger language plpgsql as $edu$
begin
  raise exception 'Learning media metadata is immutable; upload a new version instead.';
end;
$edu$;
drop trigger if exists edu_build_assessment_attachment_immutable on edu_build.assessment_submission_attachments;
create trigger edu_build_assessment_attachment_immutable
before update or delete on edu_build.assessment_submission_attachments
for each row execute function edu_build.reject_learning_media_mutation();
drop trigger if exists edu_build_lesson_media_immutable on edu_build.lesson_media_assets;
create trigger edu_build_lesson_media_immutable
before update or delete on edu_build.lesson_media_assets
for each row execute function edu_build.reject_learning_media_mutation();

do $edu$
declare table_name text;
begin
  foreach table_name in array array['assessment_submission_attachments','lesson_media_assets']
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
