import test from 'node:test';
import assert from 'node:assert/strict';
import { EduBuildWorkplacePostgres } from '../src/workplace-postgres.mjs';

const TENANT = 'edu-build-tenant';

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

test('student logbook reads verify placement ownership and do not return private object keys', async () => {
  const f = fakeDatabase([
    { rows: [{ id: 'placement-1' }] },
    { rows: [{ id: 'entry-1', has_evidence: true }] },
  ]);
  const repository = new EduBuildWorkplacePostgres(f.database);
  const entries = await repository.listStudentWorkplaceLogbook({
    tenantId: TENANT, userId: 'student-1', placementId: 'placement-1',
  });
  assert.equal(entries[0].has_evidence, true);
  assert.ok(f.calls[0].sql.includes('s.user_id = $3'));
  assert.ok(f.calls[1].sql.includes('evidence_object_key IS NOT NULL'));
  assert.equal(f.calls[1].sql.includes('SELECT id, entry_date, activity_summary, hours_claimed, evidence_object_key'), false);
});

test('student logbook submission requires an active placement and appends audit evidence', async () => {
  const f = fakeDatabase([
    { rows: [{ id: 'placement-1', student_id: 'student-record-1', placement_status: 'active', enrolment_status: 'active' }] },
    { rows: [{ id: 'entry-1', entry_status: 'submitted' }] },
    { rows: [] },
  ]);
  const repository = new EduBuildWorkplacePostgres(f.database);
  const result = await repository.submitWorkplaceLogbookEntry({
    tenantId: TENANT, userId: 'student-1', placementId: 'placement-1',
    entryDate: '2026-12-30', activitySummary: 'Supervised practice.',
    hoursClaimed: 3, evidenceObjectKey: null, submittedAt: '2026-12-30T00:00:00.000Z',
  });
  assert.equal(result.entry_status, 'submitted');
  assert.ok(f.calls[0].sql.includes("p.placement_status IN ('approved','active')"));
  assert.ok(f.calls[2].sql.includes('audit_events'));
});

test('mentor verification requires placement assignment and writes a verified-by audit record', async () => {
  const f = fakeDatabase([
    { rows: [{ id: 'entry-1', placement_id: 'placement-1', entry_status: 'verified' }] },
    { rows: [] },
  ]);
  const repository = new EduBuildWorkplacePostgres(f.database);
  const result = await repository.verifyWorkplaceLogbookEntry({
    tenantId: TENANT, mentorUserId: 'mentor-1', entryId: 'entry-1',
    mentorComment: 'Verified.', verifiedAt: '2026-12-30T12:00:00.000Z',
  });
  assert.equal(result.entry_status, 'verified');
  assert.ok(f.calls[0].sql.includes('p.mentor_user_id = $3'));
  assert.ok(f.calls[1].sql.includes('audit_events'));
});
