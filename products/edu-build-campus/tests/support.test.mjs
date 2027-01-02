import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EduBuildSupportError,
  createStudentSupportCase,
  postStudentSupportMessage,
  listStudentSupportMessages,
  listAssignedSupportCases,
  assignSupportCase,
  postStaffSupportMessage,
  listStaffSupportMessages,
} from '../src/support.mjs';

const TENANT = 'edu-build-institution';
const student = { userId: 'student-1', tenantId: TENANT, role: 'student' };
const advisor = { userId: 'advisor-1', tenantId: TENANT, role: 'academic_advisor' };

test('student can create a valid support case but cannot choose staff-only visibility', async () => {
  const calls = [];
  const repository = {
    async createStudentSupportCase(input) { calls.push(input); return { id: 'case-1', ...input }; },
    async postStudentSupportMessage(input) { calls.push(input); return input; },
  };
  const created = await createStudentSupportCase({
    principal: student, tenantId: TENANT, category: 'academic',
    subject: 'Need help with lesson access', repository,
  });
  assert.equal(created.category, 'academic');
  assert.match(created.caseNumber, /^EB-SUP-/);
  const message = await postStudentSupportMessage({
    principal: student, tenantId: TENANT, caseId: 'case-1',
    messageBody: 'I cannot open the lesson materials.', repository,
  });
  assert.equal(message.visibility, 'student_and_staff');
  assert.equal(calls[1].visibility, 'student_and_staff');
});

test('student support validates category, subject and case references', async () => {
  const repository = { async createStudentSupportCase() { throw new Error('must not run'); } };
  await assert.rejects(createStudentSupportCase({
    principal: student, tenantId: TENANT, category: 'invalid',
    subject: 'A valid subject', repository,
  }), (error) => error instanceof EduBuildSupportError && error.code === 'CASE_CATEGORY_INVALID');
  await assert.rejects(createStudentSupportCase({
    principal: student, tenantId: TENANT, category: 'academic',
    subject: 'bad', repository,
  }), /between 4 and 160/);
  await assert.rejects(listStudentSupportMessages({
    principal: student, tenantId: TENANT, caseId: '', repository,
  }), /valid support case reference/);
});

test('staff support actions require assigned-support and assignment permissions', async () => {
  const calls = [];
  const repository = {
    async listAssignedSupportCases(input) { calls.push(['list', input]); return []; },
    async assignSupportCase(input) { calls.push(['assign', input]); return { id: input.caseId, assigned_to: input.assigneeUserId }; },
    async postStaffSupportMessage(input) { calls.push(['message', input]); return input; },
    async listStaffSupportMessages(input) { calls.push(['staff-messages', input]); return []; },
  };
  await listAssignedSupportCases({ principal: advisor, tenantId: TENANT, repository });
  const assigned = await assignSupportCase({
    principal: advisor, tenantId: TENANT, caseId: 'case-1',
    assigneeUserId: 'advisor-2', repository,
  });
  assert.equal(assigned.assigned_to, 'advisor-2');
  const note = await postStaffSupportMessage({
    principal: advisor, tenantId: TENANT, caseId: 'case-1',
    messageBody: 'Internal review note.', visibility: 'staff_only', repository,
  });
  assert.equal(note.visibility, 'staff_only');
  await listStaffSupportMessages({ principal: advisor, tenantId: TENANT, caseId: 'case-1', repository });
  assert.equal(calls[2][1].visibility, 'staff_only');
  assert.equal(calls.length, 4);
});

test('students cannot invoke staff assignment or staff-only message retrieval', async () => {
  const repository = {
    async assignSupportCase() { throw new Error('must not run'); },
    async listStaffSupportMessages() { throw new Error('must not run'); },
  };
  await assert.rejects(assignSupportCase({
    principal: student, tenantId: TENANT, caseId: 'case-1',
    assigneeUserId: 'advisor-1', repository,
  }), /not authorised/);
  await assert.rejects(listStaffSupportMessages({
    principal: student, tenantId: TENANT, caseId: 'case-1', repository,
  }), /not authorised/);
});
