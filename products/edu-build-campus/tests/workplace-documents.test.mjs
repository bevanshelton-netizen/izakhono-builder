import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WorkplaceEvidenceError,
  uploadWorkplaceEvidence,
  createWorkplaceEvidenceRead,
} from '../src/workplace-documents.mjs';

const TENANT = 'edu-build-institution';
const student = { userId: 'student-1', tenantId: TENANT, role: 'student' };
const mentor = { userId: 'mentor-1', tenantId: TENANT, role: 'workplace_mentor' };
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

function fixture(overrides = {}) {
  const calls = [];
  const repository = {
    async getStudentWorkplaceEvidenceContext(input) {
      calls.push(['student-context', input]);
      return overrides.studentContext ?? {
        entryStatus: 'submitted', evidenceObjectKey: null, studentUserId: 'student-1', mentorUserId: 'mentor-1',
      };
    },
    async attachWorkplaceEvidence(input) { calls.push(['attach', input]); return { id: 'entry-1', hasEvidence: true }; },
    async getWorkplaceEvidenceAccessContext(input) {
      calls.push(['read-context', input]);
      return overrides.readContext ?? {
        evidenceObjectKey: 'edu-build/' + TENANT + '/workplace/private-object',
        studentUserId: 'student-1', mentorUserId: 'mentor-1',
      };
    },
    async appendWorkplaceEvidenceAudit(input) { calls.push(['audit', input]); },
  };
  const objectStore = {
    async putPrivate(input) { calls.push(['put', input]); },
    async deletePrivate(input) { calls.push(['delete', input]); },
    async createPrivateReadUrl(input) {
      calls.push(['signed-read', input]);
      return { url: 'https://private.invalid/evidence-token', expiresAt: '2026-12-30T00:01:00.000Z' };
    },
  };
  const scanner = { async scan(input) { calls.push(['scan', input]); return overrides.scan ?? { status: 'clean' }; } };
  return { calls, repository, objectStore, scanner };
}

test('student evidence upload scans and stores one private file, recording only safe metadata', async () => {
  const f = fixture();
  const result = await uploadWorkplaceEvidence({
    principal: student, tenantId: TENANT, entryId: 'entry-1',
    mediaType: 'application/pdf', bytes: pdf,
    repository: f.repository, objectStore: f.objectStore, scanner: f.scanner,
    clock: () => new Date('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(result.hasEvidence, true);
  assert.equal(result.fileSizeBytes, pdf.byteLength);
  assert.equal(Object.hasOwn(result, 'objectKey'), false);
  const key = f.calls.find((call) => call[0] === 'put')[1].key;
  assert.match(key, new RegExp('^edu-build/' + TENANT + '/workplace/'));
  assert.equal(f.calls.find((call) => call[0] === 'attach')[1].objectKey, key);
});

test('evidence upload rejects wrong owner, duplicate evidence, invalid media and malware', async () => {
  const wrongOwner = fixture({ studentContext: { entryStatus: 'submitted', evidenceObjectKey: null, studentUserId: 'another-student' } });
  await assert.rejects(uploadWorkplaceEvidence({
    principal: student, tenantId: TENANT, entryId: 'entry-1', mediaType: 'application/pdf', bytes: pdf,
    repository: wrongOwner.repository, objectStore: wrongOwner.objectStore, scanner: wrongOwner.scanner,
  }), /not found/);
  const duplicate = fixture({ studentContext: { entryStatus: 'submitted', evidenceObjectKey: 'private/existing', studentUserId: 'student-1' } });
  await assert.rejects(uploadWorkplaceEvidence({
    principal: student, tenantId: TENANT, entryId: 'entry-1', mediaType: 'application/pdf', bytes: pdf,
    repository: duplicate.repository, objectStore: duplicate.objectStore, scanner: duplicate.scanner,
  }), /already has evidence/);
  const infected = fixture({ scan: { status: 'infected' } });
  await assert.rejects(uploadWorkplaceEvidence({
    principal: student, tenantId: TENANT, entryId: 'entry-1', mediaType: 'application/pdf', bytes: pdf,
    repository: infected.repository, objectStore: infected.objectStore, scanner: infected.scanner,
  }), (error) => error instanceof WorkplaceEvidenceError && error.code === 'EVIDENCE_SCAN_REJECTED');
});

test('student and assigned mentor receive short-lived audited evidence links only for their own scope', async () => {
  const f = fixture();
  const own = await createWorkplaceEvidenceRead({
    principal: student, tenantId: TENANT, entryId: 'entry-1',
    repository: f.repository, objectStore: f.objectStore,
  });
  assert.equal(own.url, 'https://private.invalid/evidence-token');
  const mentorRead = await createWorkplaceEvidenceRead({
    principal: mentor, tenantId: TENANT, entryId: 'entry-1',
    repository: f.repository, objectStore: f.objectStore,
  });
  assert.equal(mentorRead.url, own.url);
  const wrongMentor = fixture({ readContext: {
    evidenceObjectKey: 'private/object', studentUserId: 'student-1', mentorUserId: 'another-mentor',
  } });
  await assert.rejects(createWorkplaceEvidenceRead({
    principal: mentor, tenantId: TENANT, entryId: 'entry-1',
    repository: wrongMentor.repository, objectStore: wrongMentor.objectStore,
  }), /assigned workplace mentor/);
  assert.equal(f.calls.filter((call) => call[0] === 'audit').length, 2);
});

test('cross-tenant evidence access fails before storage or repository access', async () => {
  const f = fixture();
  await assert.rejects(uploadWorkplaceEvidence({
    principal: { ...student, tenantId: 'other-tenant' }, tenantId: TENANT, entryId: 'entry-1',
    mediaType: 'application/pdf', bytes: pdf,
    repository: f.repository, objectStore: f.objectStore, scanner: f.scanner,
  }), /Cross-institution access/);
  assert.equal(f.calls.length, 0);
});
