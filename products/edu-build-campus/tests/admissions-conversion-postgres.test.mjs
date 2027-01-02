import test from 'node:test';
import assert from 'node:assert/strict';
import { EduBuildAdmissionsConversionPostgres } from '../src/admissions-conversion-postgres.mjs';

test('concurrent retry returns the committed student conversion after locking the application', async () => {
  const calls = [];
  const committed = {
    conversion_id: 'conversion-1',
    application_id: 'application-1',
    student_id: 'student-1',
    enrolment_id: 'enrolment-1',
    converted_at: '2027-01-02T03:04:05.000Z',
    student_number: 'EBI-2027-000001',
    enrolment_status: 'pending',
  };
  const client = {
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (calls.length === 1) return { rows: [] };
      if (calls.length === 2) return { rows: [{
        id: 'application-1', application_status: 'converted',
      }] };
      if (calls.length === 3) return { rows: [committed] };
      throw new Error('Unexpected query after idempotent conversion lookup.');
    },
  };
  let context;
  const database = {
    withTenantContext: async (input, operation) => {
      context = input;
      return operation(client);
    },
  };
  const repository = new EduBuildAdmissionsConversionPostgres(database);
  const result = await repository.convertAcceptedApplication({
    tenantId: 'tenant-a', actorUserId: 'registrar-1',
    applicationId: 'application-1', idempotencyKey: 'convert-retry-0001',
    convertedAt: '2027-01-02T03:04:05.000Z',
  });
  assert.deepEqual(context, { tenantId: 'tenant-a', userId: 'registrar-1' });
  assert.equal(result.student_number, 'EBI-2027-000001');
  assert.equal(result.alreadyConverted, true);
  assert.equal(calls.length, 3);
});
