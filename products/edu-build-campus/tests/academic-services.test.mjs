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
  const { client, calls } = makeClient((sql) => sql.includes('UPDATE edu_build.assessment_submissions')
    ? { rows: [{ id: 'submission-1', submission_status: 'marked', score: 85 }] }
    : { rows: [] });
  const db = new EduBuildPostgres({ async connect() { return client; } });
  const marked = await db.markAssessmentSubmission({
    tenantId: TENANT, actorUserId: 'assessor-1',
    submissionId: 'submission-1', score: 85, feedback: 'Good work.',
  });
  assert.equal(marked.score, 85);
  const update = calls.find((call) => call.sql.includes('UPDATE edu_build.assessment_submissions'));
  assert.deepEqual(update.values, [TENANT, 'assessor-1', 'submission-1', 85, 'Good work.']);
  assert.match(update.sql, /course_staff_assignments/);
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
