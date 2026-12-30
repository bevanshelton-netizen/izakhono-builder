import test from 'node:test';
import assert from 'node:assert/strict';
import { EduBuildSupportPostgres } from '../src/support-postgres.mjs';

const TENANT = 'edu-build-tenant';
const USER = 'advisor-1';

function fakeDatabase(responses) {
  const calls = [];
  const scopes = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql: String(sql), values });
      const result = responses.shift();
      if (!result) throw new Error('Unexpected SQL query: ' + sql);
      if (result.error) throw result.error;
      return result;
    },
  };
  return {
    calls, scopes,
    database: {
      async withTenantContext(scope, fn) {
        scopes.push(scope);
        return fn(client);
      },
    },
  };
}

test('student message reads verify case ownership and exclude staff-only notes', async () => {
  const f = fakeDatabase([
    { rows: [{ id: 'case-1' }] },
    { rows: [{ id: 'msg-1', visibility: 'student_and_staff' }] },
  ]);
  const repository = new EduBuildSupportPostgres(f.database);
  const messages = await repository.listStudentSupportMessages({
    tenantId: TENANT, userId: 'student-1', caseId: 'case-1',
  });
  assert.equal(messages.length, 1);
  assert.ok(f.calls[0].sql.includes('s.user_id = $3'));
  assert.ok(f.calls[1].sql.includes("m.visibility = 'student_and_staff'"));
  assert.equal(f.scopes[0].userId, 'student-1');
});

test('student message write locks owned open case and appends an audit event', async () => {
  const f = fakeDatabase([
    { rows: [{ id: 'case-1' }] },
    { rows: [{ id: 'msg-1', visibility: 'student_and_staff' }] },
    { rows: [] },
    { rows: [] },
  ]);
  const repository = new EduBuildSupportPostgres(f.database);
  const message = await repository.postStudentSupportMessage({
    tenantId: TENANT, userId: 'student-1', caseId: 'case-1',
    messageBody: 'Please assist with my lesson.', visibility: 'student_and_staff',
  });
  assert.equal(message.id, 'msg-1');
  assert.ok(f.calls[0].sql.includes('FOR UPDATE OF c'));
  assert.ok(f.calls[1].sql.includes('student_support_messages'));
  assert.ok(f.calls[3].sql.includes('audit_events'));
});

test('support assignment validates active advisor role and writes audit record', async () => {
  const f = fakeDatabase([
    { rows: [{ id: 'advisor-2' }] },
    { rows: [{ id: 'case-1', assigned_to: 'advisor-2', case_status: 'assigned' }] },
    { rows: [] },
  ]);
  const repository = new EduBuildSupportPostgres(f.database);
  const result = await repository.assignSupportCase({
    tenantId: TENANT, actorUserId: USER, caseId: 'case-1', assigneeUserId: 'advisor-2',
  });
  assert.equal(result.assigned_to, 'advisor-2');
  assert.ok(f.calls[0].sql.includes("role IN ('academic_advisor','administrator')"));
  assert.ok(f.calls[2].sql.includes('audit_events'));
});

test('staff message read requires explicit case assignment before reading all visibility levels', async () => {
  const f = fakeDatabase([
    { rows: [{ id: 'case-1' }] },
    { rows: [{ id: 'private-note', visibility: 'staff_only' }] },
  ]);
  const repository = new EduBuildSupportPostgres(f.database);
  const messages = await repository.listStaffSupportMessages({
    tenantId: TENANT, userId: USER, caseId: 'case-1',
  });
  assert.equal(messages[0].visibility, 'staff_only');
  assert.ok(f.calls[0].sql.includes('assigned_to = $3'));
  assert.ok(!f.calls[1].sql.includes("visibility = 'student_and_staff'"));
});
