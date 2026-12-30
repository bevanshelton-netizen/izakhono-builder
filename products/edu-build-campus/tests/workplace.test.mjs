import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EduBuildWorkplaceError,
  submitWorkplaceLogbookEntry,
  listStudentWorkplacePlacements,
  verifyWorkplaceLogbookEntry,
} from '../src/workplace.mjs';

const TENANT = 'edu-build-institution';
const student = { userId: 'student-1', tenantId: TENANT, role: 'student' };
const mentor = { userId: 'mentor-1', tenantId: TENANT, role: 'workplace_mentor' };

test('student can submit a bounded workplace logbook entry to own placement', async () => {
  let submitted;
  const repository = {
    async submitWorkplaceLogbookEntry(input) {
      submitted = input;
      return { id: 'entry-1', entry_status: 'submitted' };
    },
  };
  const result = await submitWorkplaceLogbookEntry({
    principal: student, tenantId: TENANT, placementId: 'placement-1',
    entryDate: '2026-12-30', activitySummary: 'Observed a supervised practical session.',
    hoursClaimed: 4, repository,
    clock: () => new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(result.entry_status, 'submitted');
  assert.equal(submitted.userId, 'student-1');
  assert.equal(submitted.hoursClaimed, 4);
  assert.equal(submitted.submittedAt, '2026-12-30T12:00:00.000Z');
});

test('workplace logbook rejects invalid dates, hours and evidence namespaces', async () => {
  const repository = { async submitWorkplaceLogbookEntry() { throw new Error('must not run'); } };
  const base = {
    principal: student, tenantId: TENANT, placementId: 'placement-1',
    entryDate: '2026-12-30', activitySummary: 'Supervised practical activity',
    hoursClaimed: 4, repository,
  };
  await assert.rejects(submitWorkplaceLogbookEntry({ ...base, entryDate: '30/12/2026' }), EduBuildWorkplaceError);
  await assert.rejects(submitWorkplaceLogbookEntry({ ...base, entryDate: '2026-02-30' }), EduBuildWorkplaceError);
  await assert.rejects(submitWorkplaceLogbookEntry({ ...base, hoursClaimed: 25 }), /no more than 24/);
  await assert.rejects(submitWorkplaceLogbookEntry({
    ...base, evidenceObjectKey: 'public/student-file.pdf',
  }), /private object namespace/);
});

test('student workplace read is permission and tenant scoped', async () => {
  const repository = { async listStudentWorkplacePlacements(input) { return [{ student: input.userId }]; } };
  const result = await listStudentWorkplacePlacements({ principal: student, tenantId: TENANT, repository });
  assert.equal(result[0].student, 'student-1');
  await assert.rejects(listStudentWorkplacePlacements({
    principal: mentor, tenantId: TENANT, repository,
  }), /not authorised/);
});

test('only an assigned workplace mentor can verify submitted evidence', async () => {
  let verified;
  const repository = {
    async verifyWorkplaceLogbookEntry(input) {
      verified = input;
      return { id: input.entryId, entry_status: 'verified' };
    },
  };
  const result = await verifyWorkplaceLogbookEntry({
    principal: mentor, tenantId: TENANT, entryId: 'entry-1',
    mentorComment: 'Evidence reviewed and accepted.', repository,
    clock: () => new Date('2026-12-30T13:00:00.000Z'),
  });
  assert.equal(result.entry_status, 'verified');
  assert.equal(verified.mentorUserId, 'mentor-1');
  assert.equal(verified.verifiedAt, '2026-12-30T13:00:00.000Z');
  await assert.rejects(verifyWorkplaceLogbookEntry({
    principal: student, tenantId: TENANT, entryId: 'entry-1', repository,
  }), /not authorised/);
});
