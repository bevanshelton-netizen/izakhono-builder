import test from 'node:test';
import assert from 'node:assert/strict';
import { EduBuildPostgres } from '../src/postgres.mjs';

const TENANT = 'institution-tenant';

function makeClient(handler) {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql.includes('set_config')) return { rows: [] };
      return handler(sql, values, calls) ?? { rows: [] };
    },
    release() {},
  };
  return { client, calls };
}

test('course module authoring is tenant-scoped and requires assigned lecturer or programme manager', async () => {
  const { client, calls } = makeClient((sql) => sql.includes('INSERT INTO edu_build.course_modules')
    ? { rows: [{ id: 'module-1', module_code: 'M-01', title: 'Introduction' }] }
    : { rows: [] });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const module = await db.createCourseModule({
    tenantId: TENANT, actorUserId: 'lecturer-1', courseId: 'course-1',
    moduleCode: 'M-01', title: 'Introduction', sortOrder: 1,
  });
  assert.equal(module.id, 'module-1');
  const query = calls.find((call) => call.sql.includes('INSERT INTO edu_build.course_modules'));
  assert.deepEqual(query.values, [TENANT, 'lecturer-1', 'course-1', 'M-01', 'Introduction', null, 1]);
  assert.match(query.sql, /course_staff_assignments/);
  assert.match(query.sql, /assignment_role = 'lecturer'/);
});

test('lesson authoring serializes structured lesson content and does not accept a client-supplied identity', async () => {
  const { client, calls } = makeClient((sql) => sql.includes('INSERT INTO edu_build.lessons')
    ? { rows: [{ id: 'lesson-1', lesson_code: 'L-01', lesson_status: 'draft' }] }
    : { rows: [] });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const lesson = await db.createLesson({
    tenantId: TENANT, actorUserId: 'lecturer-1', moduleId: 'module-1',
    lessonCode: 'L-01', title: 'Welcome', lessonType: 'article',
    contentJson: { body: 'Welcome to the course' }, durationSeconds: 90,
  });
  assert.equal(lesson.id, 'lesson-1');
  const query = calls.find((call) => call.sql.includes('INSERT INTO edu_build.lessons'));
  assert.equal(query.values[1], 'lecturer-1');
  assert.equal(query.values[6], '{"body":"Welcome to the course"}');
  assert.match(query.sql, /course_staff_assignments/);
});

test('assessment marking is assignment-scoped and writes an audit event in the same transaction', async () => {
  const { client, calls } = makeClient((sql) => {
    if (sql.includes('SELECT s.id, s.assignment_id, a.max_score')) {
      return { rows: [{ id: 'submission-1', assignment_id: 'assignment-1', max_score: 100 }] };
    }
    if (sql.includes('SELECT id, max_points FROM edu_build.assessment_rubric_criteria')) return { rows: [] };
    if (sql.includes('UPDATE edu_build.assessment_submissions')) {
      return { rows: [{ id: 'submission-1', submission_status: 'marked', score: 85 }] };
    }
    return { rows: [] };
  });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const marked = await db.markAssessmentSubmission({
    tenantId: TENANT, actorUserId: 'assessor-1',
    submissionId: 'submission-1', score: 85, feedback: 'Good work.',
  });
  assert.equal(marked.score, 85);
  const update = calls.find((call) => call.sql.includes('UPDATE edu_build.assessment_submissions'));
  assert.deepEqual(update.values, [TENANT, 'assessor-1', 'submission-1', 85, 'Good work.']);
  const target = calls.find((call) => call.sql.includes('SELECT s.id, s.assignment_id, a.max_score'));
  assert.match(target.sql, /course_staff_assignments/);
  assert.equal(calls.some((call) => call.sql.includes('assessment.marked')), true);
});

test('assessment moderation appends immutable evidence and updates the marked submission', async () => {
  const { client, calls } = makeClient((sql) => {
    if (sql.includes('SELECT s.id FROM edu_build.assessment_submissions')) return { rows: [{ id: 'submission-1' }] };
    if (sql.includes('UPDATE edu_build.assessment_submissions')) return { rows: [{ id: 'submission-1', submission_status: 'moderated' }] };
    return { rows: [] };
  });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const moderated = await db.moderateAssessmentSubmission({
    tenantId: TENANT, actorUserId: 'qa-1', submissionId: 'submission-1',
    decision: 'approved', comments: 'Moderation passed.',
  });
  assert.equal(moderated.submission_status, 'moderated');
  assert.equal(calls.some((call) => call.sql.includes('assessment_moderation_events')), true);
  const event = calls.find((call) => call.sql.includes('INSERT INTO edu_build.assessment_moderation_events'));
  assert.deepEqual(event.values, [TENANT, 'submission-1', 'qa-1', 'approved', 'Moderation passed.']);
  assert.equal(calls.some((call) => call.sql.includes('assessment.moderated')), true);
});

test('result release is restricted to registrar, quality assurance or administrator in the database query', async () => {
  const { client, calls } = makeClient((sql) => sql.includes('UPDATE edu_build.assessment_submissions')
    ? { rows: [{ id: 'submission-1', submission_status: 'released' }] }
    : { rows: [] });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const result = await db.releaseAssessmentResult({
    tenantId: TENANT, actorUserId: 'registrar-1', submissionId: 'submission-1',
  });
  assert.equal(result.submission_status, 'released');
  const update = calls.find((call) => call.sql.includes('UPDATE edu_build.assessment_submissions'));
  assert.match(update.sql, /actor\.role IN \('quality_assurance','registrar','administrator'\)/);
  assert.match(update.sql, /moderation_required = false OR s\.submission_status = 'moderated'/);
});


test('programme manager course creation binds the course to a tenant programme and trusted actor', async () => {
  const { client, calls } = makeClient((sql) => sql.includes('INSERT INTO edu_build.courses')
    ? { rows: [{ id: 'course-1', course_code: 'SC-001-A', course_status: 'draft' }] }
    : { rows: [] });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const course = await db.createCourse({
    tenantId: TENANT, actorUserId: 'manager-1', programmeCode: 'SC-001',
    courseCode: 'SC-001-A', title: 'Foundations', deliveryMode: 'online',
  });
  assert.equal(course.id, 'course-1');
  const query = calls.find((call) => call.sql.includes('INSERT INTO edu_build.courses'));
  assert.deepEqual(query.values, [TENANT, 'manager-1', 'SC-001-A', 'Foundations', null, 'online', 'SC-001']);
  assert.match(query.sql, /actor\.role IN \('programme_manager','administrator'\)/);
});

test('course staff assignment is created only by an authorised programme manager', async () => {
  const { client, calls } = makeClient((sql) => sql.includes('INSERT INTO edu_build.course_staff_assignments')
    ? { rows: [{ id: 'staff-assignment-1', assignment_role: 'assessor' }] }
    : { rows: [] });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const assignment = await db.assignCourseStaff({
    tenantId: TENANT, actorUserId: 'manager-1', courseId: 'course-1',
    staffUserId: 'assessor-1', assignmentRole: 'assessor',
  });
  assert.equal(assignment.assignment_role, 'assessor');
  const query = calls.find((call) => call.sql.includes('INSERT INTO edu_build.course_staff_assignments'));
  assert.deepEqual(query.values, [TENANT, 'manager-1', 'assessor-1', 'assessor', 'course-1']);
});

test('assignment authoring carries maximum attempts and moderation policy to the database', async () => {
  const { client, calls } = makeClient((sql) => sql.includes('INSERT INTO edu_build.assignments')
    ? { rows: [{ id: 'assignment-1', assignment_status: 'draft', max_attempts: 2 }] }
    : { rows: [] });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const assignment = await db.createAssignment({
    tenantId: TENANT, actorUserId: 'lecturer-1', courseId: 'course-1',
    assignmentCode: 'AS-01', title: 'Reflection', maxScore: 100,
    maxAttempts: 2, allowLateSubmissions: true,
    dueAt: '2027-02-01T12:00:00.000Z', lateDeadline: '2027-02-03T12:00:00.000Z',
    moderationRequired: true,
  });
  assert.equal(assignment.id, 'assignment-1');
  const query = calls.find((call) => call.sql.includes('INSERT INTO edu_build.assignments'));
  assert.deepEqual(query.values, [
    TENANT, 'lecturer-1', 'course-1', 'AS-01', 'Reflection', null, null,
    '2027-02-01T12:00:00.000Z', 100, 2, true,
    '2027-02-03T12:00:00.000Z', true,
  ]);
});

test('cohort membership writes use the verified registrar and tenant context', async () => {
  const { client, calls } = makeClient((sql) => sql.includes('INSERT INTO edu_build.class_memberships')
    ? { rows: [{ id: 'membership-1', membership_status: 'invited' }] }
    : { rows: [] });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const membership = await db.addStudentToClassGroup({
    tenantId: TENANT, actorUserId: 'registrar-1', classGroupId: 'group-1',
    studentId: 'student-1', enrolmentId: 'enrolment-1',
  });
  assert.equal(membership.id, 'membership-1');
  const query = calls.find((call) => call.sql.includes('INSERT INTO edu_build.class_memberships'));
  assert.deepEqual(query.values, [TENANT, 'registrar-1', 'group-1', 'student-1', 'enrolment-1']);
  assert.match(query.sql, /e\.student_id = s\.id/);
});


test('staff course structure includes cohort membership without exposing private learning object keys', async () => {
  const { client } = makeClient((sql) => {
    if (sql.includes('SELECT c.id, c.course_code')) return { rows: [{ id: 'course-1', course_code: 'SC-001-A', title: 'Foundations' }] };
    if (sql.includes('FROM edu_build.course_modules')) return { rows: [{ id: 'module-1', module_code: 'M-01', title: 'Welcome' }] };
    if (sql.includes('FROM edu_build.lessons l')) return { rows: [{ id: 'lesson-1', module_id: 'module-1', title: 'Lesson', lesson_status: 'draft' }] };
    if (sql.includes('FROM edu_build.assignments')) return { rows: [{ id: 'assignment-1', title: 'Reflection' }] };
    if (sql.includes('FROM edu_build.class_groups')) return { rows: [{ id: 'group-1', group_code: 'COHORT-A', group_status: 'open' }] };
    if (sql.includes('FROM edu_build.class_memberships cm')) return { rows: [{ id: 'membership-1', class_group_id: 'group-1', student_name: 'Student One', student_number: 'EB001', membership_status: 'active' }] };
    return { rows: [] };
  });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const structure = await db.getStaffCourseStructure({
    tenantId: TENANT, userId: 'lecturer-1', courseId: 'course-1',
  });
  assert.equal(structure.modules[0].lessons[0].id, 'lesson-1');
  assert.equal(structure.cohorts[0].memberships[0].student_number, 'EB001');
});

test('cohort opening requires a published course and authorised lead or manager', async () => {
  const { client, calls } = makeClient((sql) => sql.includes('UPDATE edu_build.class_groups')
    ? { rows: [{ id: 'group-1', group_status: 'open' }] }
    : { rows: [] });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const group = await db.activateClassGroup({
    tenantId: TENANT, actorUserId: 'lecturer-1', classGroupId: 'group-1',
  });
  assert.equal(group.group_status, 'open');
  const query = calls.find((call) => call.sql.includes('UPDATE edu_build.class_groups'));
  assert.match(query.sql, /c\.course_status = 'published'/);
  assert.match(query.sql, /course_staff_assignments/);
});

test('cohort membership activation binds the enrolment and programme to the student', async () => {
  const { client, calls } = makeClient((sql) => sql.includes('UPDATE edu_build.class_memberships')
    ? { rows: [{ id: 'membership-1', membership_status: 'active' }] }
    : { rows: [] });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const membership = await db.activateClassMembership({
    tenantId: TENANT, actorUserId: 'registrar-1',
    classGroupId: 'group-1', membershipId: 'membership-1',
  });
  assert.equal(membership.membership_status, 'active');
  const query = calls.find((call) => call.sql.includes('UPDATE edu_build.class_memberships'));
  assert.deepEqual(query.values, [TENANT, 'registrar-1', 'group-1', 'membership-1']);
  assert.match(query.sql, /e\.student_id = cm\.student_id/);
  assert.match(query.sql, /e\.programme_id = c\.programme_id/);
});


test('rubric criteria are limited to the assignment maximum and require assigned academic authority', async () => {
  const { client, calls } = makeClient((sql) => {
    if (sql.includes('SELECT a.id, a.max_score')) return { rows: [{ id: 'assignment-1', max_score: 100, assignment_status: 'draft' }] };
    if (sql.includes('SELECT COALESCE(SUM(max_points)')) return { rows: [{ total: 60 }] };
    if (sql.includes('INSERT INTO edu_build.assessment_rubric_criteria')) {
      return { rows: [{ id: 'criterion-2', criterion_code: 'C2', title: 'Analysis', max_points: 40 }] };
    }
    return { rows: [] };
  });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const criterion = await db.createAssessmentRubricCriterion({
    tenantId: TENANT, actorUserId: 'lecturer-1', assignmentId: 'assignment-1',
    criterionCode: 'C2', title: 'Analysis', maxPoints: 40, sortOrder: 2,
  });
  assert.equal(criterion.id, 'criterion-2');
  const insert = calls.find((call) => call.sql.includes('INSERT INTO edu_build.assessment_rubric_criteria'));
  assert.deepEqual(insert.values, [TENANT, 'assignment-1', 'C2', 'Analysis', null, 40, 2]);
  assert.match(calls.find((call) => call.sql.includes('SELECT a.id, a.max_score')).sql, /assignment_role = 'lecturer'/);
});

test('rubric marking stores each criterion mark and derives the audited total in one transaction', async () => {
  const { client, calls } = makeClient((sql) => {
    if (sql.includes('SELECT s.id, s.assignment_id, a.max_score')) {
      return { rows: [{ id: 'submission-1', assignment_id: 'assignment-1', max_score: 100 }] };
    }
    if (sql.includes('SELECT id, max_points FROM edu_build.assessment_rubric_criteria')) {
      return { rows: [{ id: 'criterion-1', max_points: 40 }, { id: 'criterion-2', max_points: 60 }] };
    }
    if (sql.includes('UPDATE edu_build.assessment_submissions')) {
      return { rows: [{ id: 'submission-1', submission_status: 'marked', score: 75 }] };
    }
    return { rows: [] };
  });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const result = await db.markAssessmentSubmission({
    tenantId: TENANT, actorUserId: 'assessor-1', submissionId: 'submission-1',
    score: 75, feedback: 'Good work.',
    rubricMarks: [
      { criterionId: 'criterion-1', pointsAwarded: 30, feedback: 'Sound approach.' },
      { criterionId: 'criterion-2', pointsAwarded: 45, feedback: 'Good evidence.' },
    ],
  });
  assert.equal(result.score, 75);
  const inserts = calls.filter((call) => call.sql.includes('INSERT INTO edu_build.assessment_rubric_marks'));
  assert.equal(inserts.length, 2);
  assert.deepEqual(inserts[0].values, [TENANT, 'submission-1', 'criterion-1', 30, 'Sound approach.', 'assessor-1']);
  assert.deepEqual(inserts[1].values, [TENANT, 'submission-1', 'criterion-2', 45, 'Good evidence.', 'assessor-1']);
  assert.equal(calls.some((call) => call.sql.includes('assessment.marked')), true);
});

test('rubric marking rejects a total that differs from the criterion marks before writing results', async () => {
  const { client, calls } = makeClient((sql) => {
    if (sql.includes('SELECT s.id, s.assignment_id, a.max_score')) {
      return { rows: [{ id: 'submission-1', assignment_id: 'assignment-1', max_score: 100 }] };
    }
    if (sql.includes('SELECT id, max_points FROM edu_build.assessment_rubric_criteria')) {
      return { rows: [{ id: 'criterion-1', max_points: 100 }] };
    }
    return { rows: [] };
  });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  await assert.rejects(db.markAssessmentSubmission({
    tenantId: TENANT, actorUserId: 'assessor-1', submissionId: 'submission-1',
    score: 80, rubricMarks: [{ criterionId: 'criterion-1', pointsAwarded: 70 }],
  }), /Overall score must equal the sum of rubric marks/);
  assert.equal(calls.some((call) => call.sql.includes('INSERT INTO edu_build.assessment_rubric_marks')), false);
});
