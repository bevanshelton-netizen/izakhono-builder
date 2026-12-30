-- CI validation branch: check latest pre-authorized staff/mentor routes and student-services contracts.
-- CI validation branch: final consolidated API, finance, support and workplace contract pass.
-- CI validation branch: exercise the complete EDU-BUILD PostgreSQL, Node, support and workplace contract suites.
-- CI validation branch: exercise the complete EDU-BUILD PostgreSQL contract suite, including the latest student-service migration.
-- EDU-BUILD online classroom, cohort and assessment contract tests.
-- Runs after 001_core.sql, 002_learning_classroom.sql and tenant-isolation.sql.

\set ON_ERROR_STOP on

insert into edu_build.users (tenant_id, identity_subject, email, display_name, role, account_status)
values
 ('11111111-1111-4111-8111-111111111111','learning-student','learning-student@example.invalid','Learning Student','student','active'),
 ('11111111-1111-4111-8111-111111111111','learning-lecturer','learning-lecturer@example.invalid','Learning Lecturer','lecturer','active'),
 ('11111111-1111-4111-8111-111111111111','learning-assessor','learning-assessor@example.invalid','Learning Assessor','assessor','active'),
 ('11111111-1111-4111-8111-111111111111','learning-qa','learning-qa@example.invalid','Learning QA','quality_assurance','active'),
 ('11111111-1111-4111-8111-111111111111','learning-registrar','learning-registrar@example.invalid','Learning Registrar','registrar','active');

-- Academic audit triggers require an authenticated institutional actor context.
select set_config('app.user_id', (
  select id::text from edu_build.users
  where tenant_id='11111111-1111-4111-8111-111111111111'
    and identity_subject='learning-registrar'
), false);

insert into edu_build.applications
 (tenant_id, application_number, applicant_user_id, applicant_email, applicant_name,
  programme_id, intake_code, application_status)
values
 ('11111111-1111-4111-8111-111111111111','A-LEARN-APP',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-student'),
  'learning-student@example.invalid','Learning Student',
  (select id from edu_build.programmes where tenant_id='11111111-1111-4111-8111-111111111111' and programme_code='A-002'),
  '2027-01','accepted');

insert into edu_build.students
 (tenant_id, user_id, application_id, student_number, student_status)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-student'),
  (select id from edu_build.applications where tenant_id='11111111-1111-4111-8111-111111111111' and application_number='A-LEARN-APP'),
  'EB-2027-0001','active');

insert into edu_build.enrolments
 (tenant_id, student_id, programme_id, intake_code, enrolment_status, start_date)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.students where tenant_id='11111111-1111-4111-8111-111111111111' and student_number='EB-2027-0001'),
  (select id from edu_build.programmes where tenant_id='11111111-1111-4111-8111-111111111111' and programme_code='A-002'),
  '2027-01','active','2027-01-15');

-- A course cannot be published while its parent programme is still a draft.
do $$
begin
  begin
    insert into edu_build.courses
      (tenant_id, programme_id, course_code, title, course_status,
       quality_approved_by, quality_approved_at, published_at, created_by)
    values
      ('22222222-2222-4222-8222-222222222222',
       (select id from edu_build.programmes where tenant_id='22222222-2222-4222-8222-222222222222' and programme_code='B-001'),
       'B-FAIL','Unpublishable course','published',
       (select id from edu_build.users where tenant_id='22222222-2222-4222-8222-222222222222' and identity_subject='test-b'),
       now(),now(),
       (select id from edu_build.users where tenant_id='22222222-2222-4222-8222-222222222222' and identity_subject='test-b'));
    raise exception 'course publication unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Course cannot be published until its programme is published.' then raise; end if;
  end;
end;
$$;

insert into edu_build.courses
 (tenant_id, programme_id, course_code, title, course_status, created_by)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.programmes where tenant_id='11111111-1111-4111-8111-111111111111' and programme_code='A-002'),
  'A-CORE','Online Learning Foundations','draft',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer')),
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.programmes where tenant_id='11111111-1111-4111-8111-111111111111' and programme_code='A-002'),
  'A-DRAFT','Course awaiting quality review','draft',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer'));

-- A class group cannot open while its course is still a draft.
do $$
begin
  begin
    insert into edu_build.class_groups
      (tenant_id, course_id, group_code, lead_lecturer_user_id, group_status)
    values
      ('11111111-1111-4111-8111-111111111111',
       (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-DRAFT'),
       'DRAFT-OPEN',
       (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer'),
       'active');
    raise exception 'draft course cohort activation unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'A class group cannot open until its course is published.' then raise; end if;
  end;
end;
$$;

update edu_build.courses
set course_status='published',
    quality_approved_by=(select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-qa'),
    quality_approved_at=now(),
    published_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE';

insert into edu_build.course_staff_assignments
 (tenant_id, course_id, staff_user_id, assignment_role, assigned_by)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE'),
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer'),
  'lecturer',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-registrar')),
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE'),
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-assessor'),
  'assessor',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-registrar')),
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE'),
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-qa'),
  'moderator',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-registrar'));

-- A student cannot be assigned as a lecturer.
do $$
begin
  begin
    insert into edu_build.course_staff_assignments
      (tenant_id, course_id, staff_user_id, assignment_role, assigned_by)
    values
      ('11111111-1111-4111-8111-111111111111',
       (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE'),
       (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-student'),
       'lecturer',
       (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-registrar'));
    raise exception 'student lecturer assignment unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Only an authorised lecturer or programme manager can be assigned as course lecturer.' then raise; end if;
  end;
end;
$$;

do $$
declare n integer;
begin
  select count(*) into n
  from edu_build.audit_events
  where tenant_id = '11111111-1111-4111-8111-111111111111'
    and entity_type = 'course_staff_assignments'
    and event_type = 'academic.course_staff_assignments.insert';
  if n <> 3 then raise exception 'course staff changes were not fully audited'; end if;
end;
$$;

insert into edu_build.course_modules
 (tenant_id, course_id, module_code, title, sort_order, created_by)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE'),
  'M-01','Getting Started',1,
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer')),
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-DRAFT'),
  'M-01','Unpublished Module',1,
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer'));

-- Lessons cannot be published before the parent course is published.
do $$
begin
  begin
    insert into edu_build.lessons
      (tenant_id, module_id, lesson_code, title, lesson_type, content_json,
       lesson_status, created_by, published_by, published_at)
    values
      ('11111111-1111-4111-8111-111111111111',
       (select id from edu_build.course_modules where tenant_id='11111111-1111-4111-8111-111111111111' and module_code='M-01' and title='Unpublished Module'),
       'L-FAIL','Unpublished Parent Lesson','article','{"body":"test"}',
       'published',
       (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer'),
       (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-qa'),
       now());
    raise exception 'lesson publication unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Lesson cannot be published until its course is published.' then raise; end if;
  end;
end;
$$;

insert into edu_build.lessons
 (tenant_id, module_id, lesson_code, title, lesson_type, content_json,
  lesson_status, created_by, published_by, published_at)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.course_modules where tenant_id='11111111-1111-4111-8111-111111111111' and module_code='M-01' and title='Getting Started'),
  'L-01','Welcome to the campus','article','{"body":"Welcome lesson"}',
  'published',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer'),
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-qa'),
  now());

insert into edu_build.class_groups
 (tenant_id, course_id, group_code, lead_lecturer_user_id, group_status)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE'),
  'COHORT-2027-01',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer'),
  'active');

insert into edu_build.class_memberships
 (tenant_id, class_group_id, student_id, enrolment_id, membership_status, added_by, joined_at)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.class_groups where tenant_id='11111111-1111-4111-8111-111111111111' and group_code='COHORT-2027-01'),
  (select id from edu_build.students where tenant_id='11111111-1111-4111-8111-111111111111' and student_number='EB-2027-0001'),
  (select id from edu_build.enrolments where tenant_id='11111111-1111-4111-8111-111111111111' and intake_code='2027-01'),
  'active',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-registrar'),
  now());

-- An active student cannot be assigned to a cohort that is still planned.
insert into edu_build.class_groups
 (tenant_id, course_id, group_code, lead_lecturer_user_id, group_status)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE'),
  'COHORT-PLANNED',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer'),
  'planned');

do $$
begin
  begin
    insert into edu_build.class_memberships
      (tenant_id, class_group_id, student_id, enrolment_id, membership_status, added_by)
    values
      ('11111111-1111-4111-8111-111111111111',
       (select id from edu_build.class_groups where tenant_id='11111111-1111-4111-8111-111111111111' and group_code='COHORT-PLANNED'),
       (select id from edu_build.students where tenant_id='11111111-1111-4111-8111-111111111111' and student_number='EB-2027-0001'),
       (select id from edu_build.enrolments where tenant_id='11111111-1111-4111-8111-111111111111' and intake_code='2027-01'),
       'active',
       (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-registrar'));
    raise exception 'active membership in planned cohort unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Class membership student and programme must match the enrolment and course.' then raise; end if;
  end;
end;
$$;

insert into edu_build.lesson_progress
 (tenant_id, student_id, lesson_id, progress_state, progress_percent, started_at, completed_at)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.students where tenant_id='11111111-1111-4111-8111-111111111111' and student_number='EB-2027-0001'),
  (select id from edu_build.lessons where tenant_id='11111111-1111-4111-8111-111111111111' and lesson_code='L-01'),
  'completed',100,now(),now());

insert into edu_build.assignments
 (tenant_id, course_id, assignment_code, title, instructions, max_score,
  moderation_required, assignment_status, created_by, approved_by, approved_at, published_at)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE'),
  'AS-01','Learning reflection','Submit a short reflection.',100,false,'published',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer'),
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-qa'),
  now(),now());

insert into edu_build.assessment_rubric_criteria
 (tenant_id, assignment_id, criterion_code, title, max_points, sort_order)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.assignments where tenant_id='11111111-1111-4111-8111-111111111111' and assignment_code='AS-01'),
  'C-01','Understanding',40,1);

insert into edu_build.assessment_submissions
 (tenant_id, assignment_id, student_id, attempt_number, submission_text, submitted_at, submission_status)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.assignments where tenant_id='11111111-1111-4111-8111-111111111111' and assignment_code='AS-01'),
  (select id from edu_build.students where tenant_id='11111111-1111-4111-8111-111111111111' and student_number='EB-2027-0001'),
  1,'My learning reflection',now(),'submitted');

-- Rubric marks cannot exceed the criterion's approved maximum.
do $$
begin
  begin
    insert into edu_build.assessment_rubric_marks
      (tenant_id, submission_id, criterion_id, points_awarded, marked_by)
    values
      ('11111111-1111-4111-8111-111111111111',
       (select id from edu_build.assessment_submissions where tenant_id='11111111-1111-4111-8111-111111111111' and attempt_number=1),
       (select id from edu_build.assessment_rubric_criteria where tenant_id='11111111-1111-4111-8111-111111111111' and criterion_code='C-01'),
       41,
       (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-assessor'));
    raise exception 'over-maximum rubric mark unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'Rubric points cannot exceed the criterion maximum.' then raise; end if;
  end;
end;
$$;

insert into edu_build.assessment_rubric_marks
 (tenant_id, submission_id, criterion_id, points_awarded, feedback, marked_by)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.assessment_submissions where tenant_id='11111111-1111-4111-8111-111111111111' and attempt_number=1),
  (select id from edu_build.assessment_rubric_criteria where tenant_id='11111111-1111-4111-8111-111111111111' and criterion_code='C-01'),
  40,'Clear understanding.',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-assessor'));

update edu_build.assessment_submissions
set submission_status='marked', score=90,
    marked_by=(select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-assessor'),
    marked_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111' and attempt_number=1;

update edu_build.assessment_submissions
set submission_status='released', released_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111' and attempt_number=1;

-- An assignment requiring moderation cannot release an unmoderated mark.
insert into edu_build.assignments
 (tenant_id, course_id, assignment_code, title, max_score, moderation_required,
  assignment_status, created_by, approved_by, approved_at, published_at)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.courses where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE'),
  'AS-02','Moderated assessment',100,true,'published',
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-lecturer'),
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-qa'),
  now(),now());

insert into edu_build.assessment_submissions
 (tenant_id, assignment_id, student_id, attempt_number, submission_text, submitted_at, submission_status)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.assignments where tenant_id='11111111-1111-4111-8111-111111111111' and assignment_code='AS-02'),
  (select id from edu_build.students where tenant_id='11111111-1111-4111-8111-111111111111' and student_number='EB-2027-0001'),
  1,'Second assessment submission',now(),'submitted');

update edu_build.assessment_submissions
set submission_status='marked', score=80,
    marked_by=(select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-assessor'),
    marked_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111'
  and assignment_id=(select id from edu_build.assignments where tenant_id='11111111-1111-4111-8111-111111111111' and assignment_code='AS-02');

do $$
begin
  begin
    update edu_build.assessment_submissions
      set submission_status='released', released_at=now()
      where tenant_id='11111111-1111-4111-8111-111111111111'
        and assignment_id=(select id from edu_build.assignments where tenant_id='11111111-1111-4111-8111-111111111111' and assignment_code='AS-02');
    raise exception 'unmoderated result release unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'This assessment requires moderation before result release.' then raise; end if;
  end;
end;
$$;

insert into edu_build.assessment_moderation_events
 (tenant_id, submission_id, moderator_user_id, moderation_decision, comments)
values
 ('11111111-1111-4111-8111-111111111111',
  (select id from edu_build.assessment_submissions where tenant_id='11111111-1111-4111-8111-111111111111'
   and assignment_id=(select id from edu_build.assignments where tenant_id='11111111-1111-4111-8111-111111111111' and assignment_code='AS-02')),
  (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-qa'),
  'approved','Moderation completed.');

update edu_build.assessment_submissions
set submission_status='moderated',
    moderated_by=(select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-qa'),
    moderated_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111'
  and assignment_id=(select id from edu_build.assignments where tenant_id='11111111-1111-4111-8111-111111111111' and assignment_code='AS-02');

update edu_build.assessment_submissions
set submission_status='released', released_at=now()
where tenant_id='11111111-1111-4111-8111-111111111111'
  and assignment_id=(select id from edu_build.assignments where tenant_id='11111111-1111-4111-8111-111111111111' and assignment_code='AS-02');

-- Moderation evidence is append-only.
do $$
begin
  begin
    update edu_build.assessment_moderation_events set comments='tampered';
    raise exception 'moderation event update unexpectedly succeeded';
  exception when raise_exception then
    if sqlerrm <> 'EDU-BUILD assessment moderation events are append-only' then raise; end if;
  end;
end;
$$;

-- Course and classroom tables remain tenant-isolated.
do $$
begin
  if not exists (
    select 1 from edu_build.courses
    where tenant_id='11111111-1111-4111-8111-111111111111' and course_code='A-CORE'
  ) then raise exception 'tenant A course was not created'; end if;
  if not exists (
    select 1 from edu_build.lesson_progress
    where tenant_id='11111111-1111-4111-8111-111111111111'
  ) then raise exception 'student lesson progress was not recorded'; end if;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname='edu_build_learning_test') then
    create role edu_build_learning_test nologin nosuperuser nocreatedb nocreaterole noinherit;
  end if;
end;
$$;
grant usage on schema edu_build to edu_build_learning_test;
grant select, insert on edu_build.courses to edu_build_learning_test;
grant select on edu_build.programmes, edu_build.users to edu_build_learning_test;
set role edu_build_learning_test;
begin;
select set_config('app.tenant_id','11111111-1111-4111-8111-111111111111',true);
do $$
declare n integer;
begin
  select count(*) into n from edu_build.courses;
  if n <> 2 then raise exception 'tenant A expected 2 courses, got %', n; end if;
  if exists (select 1 from edu_build.courses where course_code like 'B-%') then
    raise exception 'tenant A can see tenant B courses';
  end if;
end;
$$;
do $$
begin
  begin
    insert into edu_build.courses
      (tenant_id, programme_id, course_code, title, created_by)
    values
      ('22222222-2222-4222-8222-222222222222',
       (select id from edu_build.programmes where tenant_id='11111111-1111-4111-8111-111111111111' and programme_code='A-002'),
       'B-CROSS','Cross-tenant course',
       (select id from edu_build.users where tenant_id='11111111-1111-4111-8111-111111111111' and identity_subject='learning-student'));
    raise exception 'cross-tenant course insert unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
rollback;
reset role;
drop owned by edu_build_learning_test;
drop role edu_build_learning_test;
