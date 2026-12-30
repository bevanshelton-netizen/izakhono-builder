-- EDU-BUILD online classroom, course delivery and assessment foundation.
-- Apply only after 001_core.sql through the controlled migration runner.

begin;

create table if not exists edu_build.courses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  programme_id uuid not null,
  course_code text not null,
  title text not null,
  description text,
  delivery_mode text not null default 'online'
    check (delivery_mode in ('online','blended','workplace','in_person')),
  course_status text not null default 'draft'
    check (course_status in ('draft','review','published','archived')),
  version integer not null default 1 check (version > 0),
  quality_approved_by uuid,
  quality_approved_at timestamptz,
  published_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, course_code),
  unique (tenant_id, id),
  foreign key (tenant_id, programme_id)
    references edu_build.programmes (tenant_id, id),
  foreign key (tenant_id, quality_approved_by)
    references edu_build.users (tenant_id, id),
  foreign key (tenant_id, created_by)
    references edu_build.users (tenant_id, id),
  check (
    course_status <> 'published'
    or (quality_approved_by is not null and quality_approved_at is not null and published_at is not null)
  )
);

create index if not exists edu_build_courses_programme_idx
  on edu_build.courses (tenant_id, programme_id, course_status);

create table if not exists edu_build.course_modules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  course_id uuid not null,
  module_code text not null,
  title text not null,
  summary text,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, course_id, module_code),
  unique (tenant_id, id),
  foreign key (tenant_id, course_id)
    references edu_build.courses (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by)
    references edu_build.users (tenant_id, id)
);

create table if not exists edu_build.lessons (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  module_id uuid not null,
  lesson_code text not null,
  title text not null,
  lesson_type text not null
    check (lesson_type in ('article','video','audio','file','interactive','scorm','live_session')),
  content_json jsonb,
  content_object_key text,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  sort_order integer not null default 0 check (sort_order >= 0),
  is_required boolean not null default true,
  lesson_status text not null default 'draft'
    check (lesson_status in ('draft','review','published','archived')),
  created_by uuid not null,
  published_by uuid,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, module_id, lesson_code),
  unique (tenant_id, id),
  foreign key (tenant_id, module_id)
    references edu_build.course_modules (tenant_id, id) on delete cascade,
  foreign key (tenant_id, created_by)
    references edu_build.users (tenant_id, id),
  foreign key (tenant_id, published_by)
    references edu_build.users (tenant_id, id),
  check (
    (lesson_type in ('article','interactive','live_session') and content_json is not null)
    or
    (lesson_type in ('video','audio','file','scorm') and content_object_key is not null)
  ),
  check (
    lesson_status <> 'published'
    or (published_by is not null and published_at is not null)
  ),
  check (
    content_object_key is null
    or content_object_key like ('edu-build/' || tenant_id::text || '/%')
  )
);

create index if not exists edu_build_lessons_module_idx
  on edu_build.lessons (tenant_id, module_id, lesson_status, sort_order);

create table if not exists edu_build.class_groups (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  course_id uuid not null,
  group_code text not null,
  lead_lecturer_user_id uuid not null,
  start_date date,
  end_date date,
  group_status text not null default 'planned'
    check (group_status in ('planned','open','active','completed','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, course_id, group_code),
  unique (tenant_id, id),
  foreign key (tenant_id, course_id)
    references edu_build.courses (tenant_id, id),
  foreign key (tenant_id, lead_lecturer_user_id)
    references edu_build.users (tenant_id, id),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table if not exists edu_build.class_memberships (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  class_group_id uuid not null,
  student_id uuid not null,
  enrolment_id uuid not null,
  membership_status text not null default 'invited'
    check (membership_status in ('invited','active','paused','completed','withdrawn')),
  added_by uuid not null,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, class_group_id, student_id),
  unique (tenant_id, id),
  foreign key (tenant_id, class_group_id)
    references edu_build.class_groups (tenant_id, id) on delete cascade,
  foreign key (tenant_id, student_id)
    references edu_build.students (tenant_id, id),
  foreign key (tenant_id, enrolment_id)
    references edu_build.enrolments (tenant_id, id),
  foreign key (tenant_id, added_by)
    references edu_build.users (tenant_id, id)
);

create index if not exists edu_build_class_memberships_student_idx
  on edu_build.class_memberships (tenant_id, student_id, membership_status);

create table if not exists edu_build.lesson_progress (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  student_id uuid not null,
  lesson_id uuid not null,
  progress_state text not null default 'not_started'
    check (progress_state in ('not_started','in_progress','completed')),
  progress_percent numeric(5,2) not null default 0
    check (progress_percent >= 0 and progress_percent <= 100),
  last_position_seconds integer not null default 0 check (last_position_seconds >= 0),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (tenant_id, student_id, lesson_id),
  unique (tenant_id, id),
  foreign key (tenant_id, student_id)
    references edu_build.students (tenant_id, id) on delete cascade,
  foreign key (tenant_id, lesson_id)
    references edu_build.lessons (tenant_id, id) on delete cascade,
  check (
    (progress_state <> 'completed' or (progress_percent = 100 and completed_at is not null))
  )
);

create table if not exists edu_build.assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  course_id uuid not null,
  assignment_code text not null,
  title text not null,
  instructions text,
  instructions_object_key text,
  due_at timestamptz,
  max_score numeric(8,2) not null check (max_score > 0),
  max_attempts smallint not null default 1 check (max_attempts between 1 and 10),
  allow_late_submissions boolean not null default false,
  late_deadline timestamptz,
  moderation_required boolean not null default true,
  assignment_status text not null default 'draft'
    check (assignment_status in ('draft','review','published','closed')),
  created_by uuid not null,
  approved_by uuid,
  approved_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, course_id, assignment_code),
  unique (tenant_id, id),
  foreign key (tenant_id, course_id)
    references edu_build.courses (tenant_id, id),
  foreign key (tenant_id, created_by)
    references edu_build.users (tenant_id, id),
  foreign key (tenant_id, approved_by)
    references edu_build.users (tenant_id, id),
  check (
    assignment_status <> 'published'
    or (approved_by is not null and approved_at is not null and published_at is not null)
  ),
  check (
    instructions_object_key is null
    or instructions_object_key like ('edu-build/' || tenant_id::text || '/%')
  ),
  check (
    (allow_late_submissions = false and late_deadline is null)
    or (allow_late_submissions = true and due_at is not null and late_deadline is not null and late_deadline >= due_at)
  )
);

create table if not exists edu_build.assessment_rubric_criteria (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  assignment_id uuid not null,
  criterion_code text not null,
  title text not null,
  description text,
  max_points numeric(8,2) not null check (max_points > 0),
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  unique (tenant_id, assignment_id, criterion_code),
  unique (tenant_id, id),
  foreign key (tenant_id, assignment_id)
    references edu_build.assignments (tenant_id, id) on delete cascade
);

create table if not exists edu_build.assessment_submissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  assignment_id uuid not null,
  student_id uuid not null,
  attempt_number smallint not null default 1 check (attempt_number > 0),
  idempotency_key text,
  request_hash text,
  submission_object_key text,
  submission_text text,
  submitted_at timestamptz,
  submission_status text not null default 'draft'
    check (submission_status in ('draft','submitted','under_review','marked','moderated','released','returned')),
  score numeric(8,2) check (score is null or score >= 0),
  feedback text,
  marked_by uuid,
  marked_at timestamptz,
  moderated_by uuid,
  moderated_at timestamptz,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, assignment_id, student_id, attempt_number),
  unique (tenant_id, idempotency_key),
  unique (tenant_id, id),
  foreign key (tenant_id, assignment_id)
    references edu_build.assignments (tenant_id, id),
  foreign key (tenant_id, student_id)
    references edu_build.students (tenant_id, id),
  foreign key (tenant_id, marked_by)
    references edu_build.users (tenant_id, id),
  foreign key (tenant_id, moderated_by)
    references edu_build.users (tenant_id, id),
  check (
    submission_status not in ('marked','moderated','released')
    or (score is not null and marked_by is not null and marked_at is not null)
  ),
  check (
    submission_status not in ('moderated')
    or (moderated_by is not null and moderated_at is not null)
  ),
  check (
    submission_status <> 'released'
    or (released_at is not null)
  ),
  check (
    submission_object_key is null
    or submission_object_key like ('edu-build/' || tenant_id::text || '/%')
  ),
  check (
    submission_status not in ('submitted','under_review','marked','moderated','released')
    or (submitted_at is not null and (submission_text is not null or submission_object_key is not null))
  ),
  check (submission_text is null or length(submission_text) <= 50000),
  check (
    (idempotency_key is null and request_hash is null)
    or
    (idempotency_key is not null and request_hash ~ '^[a-f0-9]{64}

create table if not exists edu_build.assessment_rubric_marks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  submission_id uuid not null,
  criterion_id uuid not null,
  points_awarded numeric(8,2) not null check (points_awarded >= 0),
  feedback text,
  marked_by uuid not null,
  marked_at timestamptz not null default now(),
  unique (tenant_id, submission_id, criterion_id),
  unique (tenant_id, id),
  foreign key (tenant_id, submission_id)
    references edu_build.assessment_submissions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, criterion_id)
    references edu_build.assessment_rubric_criteria (tenant_id, id),
  foreign key (tenant_id, marked_by)
    references edu_build.users (tenant_id, id)
);

create index if not exists edu_build_assessment_student_idx
  on edu_build.assessment_submissions (tenant_id, student_id, submission_status);

create table if not exists edu_build.assessment_moderation_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  submission_id uuid not null,
  moderator_user_id uuid not null,
  moderation_decision text not null check (moderation_decision in ('approved','returned')),
  comments text,
  occurred_at timestamptz not null default now(),
  foreign key (tenant_id, submission_id)
    references edu_build.assessment_submissions (tenant_id, id),
  foreign key (tenant_id, moderator_user_id)
    references edu_build.users (tenant_id, id)
);

create table if not exists edu_build.course_announcements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  course_id uuid,
  class_group_id uuid,
  title text not null,
  body text not null,
  announcement_status text not null default 'draft'
    check (announcement_status in ('draft','published','archived')),
  created_by uuid not null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, course_id)
    references edu_build.courses (tenant_id, id),
  foreign key (tenant_id, class_group_id)
    references edu_build.class_groups (tenant_id, id),
  foreign key (tenant_id, created_by)
    references edu_build.users (tenant_id, id),
  check (course_id is not null or class_group_id is not null),
  check (announcement_status <> 'published' or published_at is not null)
);

create or replace function edu_build.enforce_course_publication()
returns trigger
language plpgsql
as $$
declare programme_status text;
begin
  if new.course_status = 'published' then
    select public_status into programme_status
      from edu_build.programmes
      where tenant_id = new.tenant_id and id = new.programme_id;
    if programme_status is distinct from 'published' then
      raise exception 'Course cannot be published until its programme is published.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_course_publication_gate on edu_build.courses;
create trigger edu_build_course_publication_gate
before insert or update of course_status, programme_id on edu_build.courses
for each row execute function edu_build.enforce_course_publication();

create or replace function edu_build.enforce_lesson_publication()
returns trigger
language plpgsql
as $$
declare course_status_value text;
begin
  if new.lesson_status = 'published' then
    select c.course_status into course_status_value
      from edu_build.course_modules m
      join edu_build.courses c on c.tenant_id = m.tenant_id and c.id = m.course_id
      where m.tenant_id = new.tenant_id and m.id = new.module_id;
    if course_status_value is distinct from 'published' then
      raise exception 'Lesson cannot be published until its course is published.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_lesson_publication_gate on edu_build.lessons;
create trigger edu_build_lesson_publication_gate
before insert or update of lesson_status, module_id on edu_build.lessons
for each row execute function edu_build.enforce_lesson_publication();

create or replace function edu_build.enforce_assignment_publication()
returns trigger
language plpgsql
as $$
declare course_status_value text;
begin
  if new.assignment_status = 'published' then
    select course_status into course_status_value
      from edu_build.courses
      where tenant_id = new.tenant_id and id = new.course_id;
    if course_status_value is distinct from 'published' then
      raise exception 'Assignment cannot be published until its course is published.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_assignment_publication_gate on edu_build.assignments;
create trigger edu_build_assignment_publication_gate
before insert or update of assignment_status, course_id on edu_build.assignments
for each row execute function edu_build.enforce_assignment_publication();

create or replace function edu_build.enforce_class_group_activation()
returns trigger
language plpgsql
as $$
declare course_status_value text;
begin
  if new.group_status in ('open','active') then
    select course_status into course_status_value
      from edu_build.courses
      where tenant_id = new.tenant_id and id = new.course_id;
    if course_status_value is distinct from 'published' then
      raise exception 'A class group cannot open until its course is published.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_class_group_activation_gate on edu_build.class_groups;
create trigger edu_build_class_group_activation_gate
before insert or update of course_id, group_status on edu_build.class_groups
for each row execute function edu_build.enforce_class_group_activation();

create or replace function edu_build.validate_class_membership()
returns trigger
language plpgsql
as $$
declare
  enrolment_student uuid;
  enrolment_programme uuid;
  group_programme uuid;
  group_status_value text;
begin
  select e.student_id, e.programme_id
    into enrolment_student, enrolment_programme
    from edu_build.enrolments e
    where e.tenant_id = new.tenant_id and e.id = new.enrolment_id
      and e.enrolment_status in ('active','completed');
  if not found then
    raise exception 'Class membership requires an active or completed enrolment.';
  end if;
  select c.programme_id, g.group_status into group_programme, group_status_value
    from edu_build.class_groups g
    join edu_build.courses c on c.tenant_id = g.tenant_id and c.id = g.course_id
    where g.tenant_id = new.tenant_id and g.id = new.class_group_id;
  if not found or enrolment_student <> new.student_id or enrolment_programme <> group_programme
     or (new.membership_status = 'active' and group_status_value not in ('open','active')) then
    raise exception 'Class membership student and programme must match the enrolment and course.';
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_class_membership_guard on edu_build.class_memberships;
create trigger edu_build_class_membership_guard
before insert or update of class_group_id, student_id, enrolment_id, membership_status on edu_build.class_memberships
for each row execute function edu_build.validate_class_membership();

create or replace function edu_build.validate_lesson_progress_membership()
returns trigger
language plpgsql
as $$
declare lesson_course uuid;
begin
  select c.id into lesson_course
    from edu_build.lessons l
    join edu_build.course_modules m on m.tenant_id = l.tenant_id and m.id = l.module_id
    join edu_build.courses c on c.tenant_id = m.tenant_id and c.id = m.course_id
    where l.tenant_id = new.tenant_id and l.id = new.lesson_id
      and l.lesson_status = 'published' and c.course_status = 'published';
  if not found or not exists (
    select 1
      from edu_build.class_memberships cm
      join edu_build.class_groups g on g.tenant_id = cm.tenant_id and g.id = cm.class_group_id
      where cm.tenant_id = new.tenant_id and cm.student_id = new.student_id
        and cm.membership_status in ('active','completed') and g.group_status in ('open','active','completed') and g.course_id = lesson_course
  ) then
    raise exception 'Lesson progress requires published content and an active course membership.';
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_lesson_progress_guard on edu_build.lesson_progress;
create trigger edu_build_lesson_progress_guard
before insert or update of student_id, lesson_id on edu_build.lesson_progress
for each row execute function edu_build.validate_lesson_progress_membership();

create or replace function edu_build.validate_assessment_membership()
returns trigger
language plpgsql
as $$
declare assignment_course uuid;
begin
  select course_id into assignment_course
    from edu_build.assignments
    where tenant_id = new.tenant_id and id = new.assignment_id
      and assignment_status in ('published','closed');
  if not found or not exists (
    select 1
      from edu_build.class_memberships cm
      join edu_build.class_groups g on g.tenant_id = cm.tenant_id and g.id = cm.class_group_id
      where cm.tenant_id = new.tenant_id and cm.student_id = new.student_id
        and cm.membership_status in ('active','completed') and g.group_status in ('open','active','completed') and g.course_id = assignment_course
  ) then
    raise exception 'Assessment submission requires an active course membership.';
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_assessment_membership_guard on edu_build.assessment_submissions;
create trigger edu_build_assessment_membership_guard
before insert or update of assignment_id, student_id on edu_build.assessment_submissions
for each row execute function edu_build.validate_assessment_membership();

create or replace function edu_build.validate_assessment_score()
returns trigger
language plpgsql
as $$
declare
  assignment_max numeric(8,2);
  moderation_required_value boolean;
begin
  select max_score, moderation_required
    into assignment_max, moderation_required_value
    from edu_build.assignments
    where tenant_id = new.tenant_id and id = new.assignment_id;
  if not found then
    raise exception 'Assessment assignment does not exist in this institution.';
  end if;
  if new.score is not null and new.score > assignment_max then
    raise exception 'Assessment score cannot exceed the assignment maximum.';
  end if;
  if new.submission_status = 'released' and moderation_required_value and new.moderated_at is null then
    raise exception 'This assessment requires moderation before result release.';
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_assessment_score_guard on edu_build.assessment_submissions;
create trigger edu_build_assessment_score_guard
before insert or update of assignment_id, score, submission_status, moderated_at on edu_build.assessment_submissions
for each row execute function edu_build.validate_assessment_score();

create or replace function edu_build.validate_rubric_mark()
returns trigger
language plpgsql
as $$
declare
  criterion_max numeric(8,2);
  criterion_assignment uuid;
  submission_assignment uuid;
begin
  select max_points, assignment_id
    into criterion_max, criterion_assignment
    from edu_build.assessment_rubric_criteria
    where tenant_id = new.tenant_id and id = new.criterion_id;
  select assignment_id into submission_assignment
    from edu_build.assessment_submissions
    where tenant_id = new.tenant_id and id = new.submission_id;
  if not found or criterion_assignment is distinct from submission_assignment then
    raise exception 'Rubric criterion must belong to the submitted assignment.';
  end if;
  if new.points_awarded > criterion_max then
    raise exception 'Rubric points cannot exceed the criterion maximum.';
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_rubric_mark_guard on edu_build.assessment_rubric_marks;
create trigger edu_build_rubric_mark_guard
before insert or update of submission_id, criterion_id, points_awarded on edu_build.assessment_rubric_marks
for each row execute function edu_build.validate_rubric_mark();

create or replace function edu_build.enforce_announcement_publication()
returns trigger
language plpgsql
as $$
declare
  course_status_value text;
  group_status_value text;
  group_course_id uuid;
begin
  if new.announcement_status = 'published' then
    if new.course_id is not null then
      select course_status into course_status_value
        from edu_build.courses
        where tenant_id = new.tenant_id and id = new.course_id;
      if course_status_value is distinct from 'published' then
        raise exception 'Course announcement requires a published course.';
      end if;
    end if;
    if new.class_group_id is not null then
      select group_status, course_id into group_status_value, group_course_id
        from edu_build.class_groups
        where tenant_id = new.tenant_id and id = new.class_group_id;
      if group_status_value not in ('open','active') then
        raise exception 'Class announcement requires an open or active class group.';
      end if;
      if new.course_id is not null and new.course_id <> group_course_id then
        raise exception 'Announcement course and class group must match.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_announcement_publication_gate on edu_build.course_announcements;
create trigger edu_build_announcement_publication_gate
before insert or update of course_id, class_group_id, announcement_status on edu_build.course_announcements
for each row execute function edu_build.enforce_announcement_publication();

create or replace function edu_build.reject_moderation_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'EDU-BUILD assessment moderation events are append-only';
end;
$$;

drop trigger if exists edu_build_moderation_immutable on edu_build.assessment_moderation_events;
create trigger edu_build_moderation_immutable
before update or delete on edu_build.assessment_moderation_events
for each row execute function edu_build.reject_moderation_mutation();

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'courses','course_modules','lessons','class_groups','class_memberships',
    'lesson_progress','assignments','assessment_rubric_criteria',
    'assessment_submissions','assessment_rubric_marks','assessment_moderation_events','course_announcements'
  ]
  loop
    execute format('alter table edu_build.%I enable row level security', table_name);
    execute format('alter table edu_build.%I force row level security', table_name);
    execute format('drop policy if exists tenant_isolation on edu_build.%I', table_name);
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
)
  )
);

create table if not exists edu_build.assessment_rubric_marks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  submission_id uuid not null,
  criterion_id uuid not null,
  points_awarded numeric(8,2) not null check (points_awarded >= 0),
  feedback text,
  marked_by uuid not null,
  marked_at timestamptz not null default now(),
  unique (tenant_id, submission_id, criterion_id),
  unique (tenant_id, id),
  foreign key (tenant_id, submission_id)
    references edu_build.assessment_submissions (tenant_id, id) on delete cascade,
  foreign key (tenant_id, criterion_id)
    references edu_build.assessment_rubric_criteria (tenant_id, id),
  foreign key (tenant_id, marked_by)
    references edu_build.users (tenant_id, id)
);

create index if not exists edu_build_assessment_student_idx
  on edu_build.assessment_submissions (tenant_id, student_id, submission_status);

create table if not exists edu_build.assessment_moderation_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  submission_id uuid not null,
  moderator_user_id uuid not null,
  decision text not null check (decision in ('approved','returned')),
  comments text,
  occurred_at timestamptz not null default now(),
  foreign key (tenant_id, submission_id)
    references edu_build.assessment_submissions (tenant_id, id),
  foreign key (tenant_id, moderator_user_id)
    references edu_build.users (tenant_id, id)
);

create table if not exists edu_build.course_announcements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  course_id uuid,
  class_group_id uuid,
  title text not null,
  body text not null,
  announcement_status text not null default 'draft'
    check (announcement_status in ('draft','published','archived')),
  created_by uuid not null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, course_id)
    references edu_build.courses (tenant_id, id),
  foreign key (tenant_id, class_group_id)
    references edu_build.class_groups (tenant_id, id),
  foreign key (tenant_id, created_by)
    references edu_build.users (tenant_id, id),
  check (course_id is not null or class_group_id is not null),
  check (announcement_status <> 'published' or published_at is not null)
);

create or replace function edu_build.enforce_course_publication()
returns trigger
language plpgsql
as $$
declare programme_status text;
begin
  if new.course_status = 'published' then
    select public_status into programme_status
      from edu_build.programmes
      where tenant_id = new.tenant_id and id = new.programme_id;
    if programme_status is distinct from 'published' then
      raise exception 'Course cannot be published until its programme is published.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_course_publication_gate on edu_build.courses;
create trigger edu_build_course_publication_gate
before insert or update of course_status, programme_id on edu_build.courses
for each row execute function edu_build.enforce_course_publication();

create or replace function edu_build.enforce_lesson_publication()
returns trigger
language plpgsql
as $$
declare course_status_value text;
begin
  if new.lesson_status = 'published' then
    select c.course_status into course_status_value
      from edu_build.course_modules m
      join edu_build.courses c on c.tenant_id = m.tenant_id and c.id = m.course_id
      where m.tenant_id = new.tenant_id and m.id = new.module_id;
    if course_status_value is distinct from 'published' then
      raise exception 'Lesson cannot be published until its course is published.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_lesson_publication_gate on edu_build.lessons;
create trigger edu_build_lesson_publication_gate
before insert or update of lesson_status, module_id on edu_build.lessons
for each row execute function edu_build.enforce_lesson_publication();

create or replace function edu_build.enforce_assignment_publication()
returns trigger
language plpgsql
as $$
declare course_status_value text;
begin
  if new.assignment_status = 'published' then
    select course_status into course_status_value
      from edu_build.courses
      where tenant_id = new.tenant_id and id = new.course_id;
    if course_status_value is distinct from 'published' then
      raise exception 'Assignment cannot be published until its course is published.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_assignment_publication_gate on edu_build.assignments;
create trigger edu_build_assignment_publication_gate
before insert or update of assignment_status, course_id on edu_build.assignments
for each row execute function edu_build.enforce_assignment_publication();

create or replace function edu_build.enforce_class_group_activation()
returns trigger
language plpgsql
as $$
declare course_status_value text;
begin
  if new.group_status in ('open','active') then
    select course_status into course_status_value
      from edu_build.courses
      where tenant_id = new.tenant_id and id = new.course_id;
    if course_status_value is distinct from 'published' then
      raise exception 'A class group cannot open until its course is published.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_class_group_activation_gate on edu_build.class_groups;
create trigger edu_build_class_group_activation_gate
before insert or update of course_id, group_status on edu_build.class_groups
for each row execute function edu_build.enforce_class_group_activation();

create or replace function edu_build.validate_class_membership()
returns trigger
language plpgsql
as $$
declare
  enrolment_student uuid;
  enrolment_programme uuid;
  group_programme uuid;
  group_status_value text;
begin
  select e.student_id, e.programme_id
    into enrolment_student, enrolment_programme
    from edu_build.enrolments e
    where e.tenant_id = new.tenant_id and e.id = new.enrolment_id
      and e.enrolment_status in ('active','completed');
  if not found then
    raise exception 'Class membership requires an active or completed enrolment.';
  end if;
  select c.programme_id, g.group_status into group_programme, group_status_value
    from edu_build.class_groups g
    join edu_build.courses c on c.tenant_id = g.tenant_id and c.id = g.course_id
    where g.tenant_id = new.tenant_id and g.id = new.class_group_id;
  if not found or enrolment_student <> new.student_id or enrolment_programme <> group_programme
     or (new.membership_status = 'active' and group_status_value not in ('open','active')) then
    raise exception 'Class membership student and programme must match the enrolment and course.';
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_class_membership_guard on edu_build.class_memberships;
create trigger edu_build_class_membership_guard
before insert or update of class_group_id, student_id, enrolment_id, membership_status on edu_build.class_memberships
for each row execute function edu_build.validate_class_membership();

create or replace function edu_build.validate_lesson_progress_membership()
returns trigger
language plpgsql
as $$
declare lesson_course uuid;
begin
  select c.id into lesson_course
    from edu_build.lessons l
    join edu_build.course_modules m on m.tenant_id = l.tenant_id and m.id = l.module_id
    join edu_build.courses c on c.tenant_id = m.tenant_id and c.id = m.course_id
    where l.tenant_id = new.tenant_id and l.id = new.lesson_id
      and l.lesson_status = 'published' and c.course_status = 'published';
  if not found or not exists (
    select 1
      from edu_build.class_memberships cm
      join edu_build.class_groups g on g.tenant_id = cm.tenant_id and g.id = cm.class_group_id
      where cm.tenant_id = new.tenant_id and cm.student_id = new.student_id
        and cm.membership_status in ('active','completed') and g.group_status in ('open','active','completed') and g.course_id = lesson_course
  ) then
    raise exception 'Lesson progress requires published content and an active course membership.';
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_lesson_progress_guard on edu_build.lesson_progress;
create trigger edu_build_lesson_progress_guard
before insert or update of student_id, lesson_id on edu_build.lesson_progress
for each row execute function edu_build.validate_lesson_progress_membership();

create or replace function edu_build.validate_assessment_membership()
returns trigger
language plpgsql
as $$
declare assignment_course uuid;
begin
  select course_id into assignment_course
    from edu_build.assignments
    where tenant_id = new.tenant_id and id = new.assignment_id
      and assignment_status in ('published','closed');
  if not found or not exists (
    select 1
      from edu_build.class_memberships cm
      join edu_build.class_groups g on g.tenant_id = cm.tenant_id and g.id = cm.class_group_id
      where cm.tenant_id = new.tenant_id and cm.student_id = new.student_id
        and cm.membership_status in ('active','completed') and g.group_status in ('open','active','completed') and g.course_id = assignment_course
  ) then
    raise exception 'Assessment submission requires an active course membership.';
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_assessment_membership_guard on edu_build.assessment_submissions;
create trigger edu_build_assessment_membership_guard
before insert or update of assignment_id, student_id on edu_build.assessment_submissions
for each row execute function edu_build.validate_assessment_membership();

create or replace function edu_build.validate_assessment_score()
returns trigger
language plpgsql
as $$
declare
  assignment_max numeric(8,2);
  moderation_required_value boolean;
begin
  select max_score, moderation_required
    into assignment_max, moderation_required_value
    from edu_build.assignments
    where tenant_id = new.tenant_id and id = new.assignment_id;
  if not found then
    raise exception 'Assessment assignment does not exist in this institution.';
  end if;
  if new.score is not null and new.score > assignment_max then
    raise exception 'Assessment score cannot exceed the assignment maximum.';
  end if;
  if new.submission_status = 'released' and moderation_required_value and new.moderated_at is null then
    raise exception 'This assessment requires moderation before result release.';
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_assessment_score_guard on edu_build.assessment_submissions;
create trigger edu_build_assessment_score_guard
before insert or update of assignment_id, score, submission_status, moderated_at on edu_build.assessment_submissions
for each row execute function edu_build.validate_assessment_score();

create or replace function edu_build.validate_rubric_mark()
returns trigger
language plpgsql
as $$
declare
  criterion_max numeric(8,2);
  criterion_assignment uuid;
  submission_assignment uuid;
begin
  select max_points, assignment_id
    into criterion_max, criterion_assignment
    from edu_build.assessment_rubric_criteria
    where tenant_id = new.tenant_id and id = new.criterion_id;
  select assignment_id into submission_assignment
    from edu_build.assessment_submissions
    where tenant_id = new.tenant_id and id = new.submission_id;
  if not found or criterion_assignment is distinct from submission_assignment then
    raise exception 'Rubric criterion must belong to the submitted assignment.';
  end if;
  if new.points_awarded > criterion_max then
    raise exception 'Rubric points cannot exceed the criterion maximum.';
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_rubric_mark_guard on edu_build.assessment_rubric_marks;
create trigger edu_build_rubric_mark_guard
before insert or update of submission_id, criterion_id, points_awarded on edu_build.assessment_rubric_marks
for each row execute function edu_build.validate_rubric_mark();

create or replace function edu_build.enforce_announcement_publication()
returns trigger
language plpgsql
as $$
declare
  course_status_value text;
  group_status_value text;
  group_course_id uuid;
begin
  if new.announcement_status = 'published' then
    if new.course_id is not null then
      select course_status into course_status_value
        from edu_build.courses
        where tenant_id = new.tenant_id and id = new.course_id;
      if course_status_value is distinct from 'published' then
        raise exception 'Course announcement requires a published course.';
      end if;
    end if;
    if new.class_group_id is not null then
      select group_status, course_id into group_status_value, group_course_id
        from edu_build.class_groups
        where tenant_id = new.tenant_id and id = new.class_group_id;
      if group_status_value not in ('open','active') then
        raise exception 'Class announcement requires an open or active class group.';
      end if;
      if new.course_id is not null and new.course_id <> group_course_id then
        raise exception 'Announcement course and class group must match.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists edu_build_announcement_publication_gate on edu_build.course_announcements;
create trigger edu_build_announcement_publication_gate
before insert or update of course_id, class_group_id, announcement_status on edu_build.course_announcements
for each row execute function edu_build.enforce_announcement_publication();

create or replace function edu_build.reject_moderation_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'EDU-BUILD assessment moderation events are append-only';
end;
$$;

drop trigger if exists edu_build_moderation_immutable on edu_build.assessment_moderation_events;
create trigger edu_build_moderation_immutable
before update or delete on edu_build.assessment_moderation_events
for each row execute function edu_build.reject_moderation_mutation();

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'courses','course_modules','lessons','class_groups','class_memberships',
    'lesson_progress','assignments','assessment_rubric_criteria',
    'assessment_submissions','assessment_rubric_marks','assessment_moderation_events','course_announcements'
  ]
  loop
    execute format('alter table edu_build.%I enable row level security', table_name);
    execute format('alter table edu_build.%I force row level security', table_name);
    execute format('drop policy if exists tenant_isolation on edu_build.%I', table_name);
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
