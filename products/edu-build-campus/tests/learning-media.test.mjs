import test from 'node:test';
import assert from 'node:assert/strict';
import {
  uploadAssessmentSubmissionAttachment,
  uploadLessonMediaAsset,
  createLessonMediaRead,
  createAssessmentSubmissionAttachmentRead,
  createLessonContentRead,
} from '../src/learning-media.mjs';

const student = { userId: 'student-1', tenantId: 'tenant-a', role: 'student' };
const lecturer = { userId: 'lecturer-1', tenantId: 'tenant-a', role: 'lecturer' };
const programmeManager = { userId: 'pm-1', tenantId: 'tenant-a', role: 'programme_manager' };
const pdf = new Uint8Array([0x25,0x50,0x44,0x46,0x2d,0x31,0x2e,0x37]);

function stores() {
  const calls = { put: [], deleted: [], scans: [], signed: [] };
  return {
    calls,
    objectStore: {
      async putPrivate(input) { calls.put.push(input); },
      async deletePrivate(input) { calls.deleted.push(input); },
      async createPrivateReadUrl(input) { calls.signed.push(input); return { url: 'https://private.invalid/signed', expiresAt: '2027-01-01T00:01:00.000Z' }; },
    },
    scanner: { async scan(input) { calls.scans.push(input); return { status: 'clean' }; } },
  };
}

test('student assessment attachment is scanned and stored under a tenant-private key', async () => {
  const f = stores();
  let input;
  const repository = { async createAssessmentAttachment(value) { input = value; return { id: 'attachment-1' }; } };
  const result = await uploadAssessmentSubmissionAttachment({
    principal: student, tenantId: 'tenant-a', submissionId: 'submission-1',
    mediaType: 'application/pdf', bytes: pdf, repository,
    objectStore: f.objectStore, scanner: f.scanner,
    clock: () => new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(result.id, 'attachment-1');
  assert.match(input.objectKey, /^edu-build\/tenant-a\/assessment\//);
  assert.equal(input.userId, student.userId);
  assert.equal(f.calls.scans.length, 1);
  assert.equal(f.calls.put.length, 1);
});

test('assessment attachment rejects a mismatched file signature before scanning or storage', async () => {
  const f = stores();
  const repository = { async createAssessmentAttachment() { throw new Error('must not run'); } };
  await assert.rejects(
    uploadAssessmentSubmissionAttachment({
      principal: student, tenantId: 'tenant-a', submissionId: 'submission-1',
      mediaType: 'application/pdf', bytes: new Uint8Array([1,2,3]),
      repository, objectStore: f.objectStore, scanner: f.scanner,
    }),
    (error) => error.code === 'LEARNING_MEDIA_SIGNATURE_INVALID',
  );
  assert.equal(f.calls.put.length, 0);
  assert.equal(f.calls.scans.length, 0);
});

test('unclean assessment attachment is rejected before private storage', async () => {
  const f = stores();
  f.scanner.scan = async () => ({ status: 'infected' });
  const repository = { async createAssessmentAttachment() { throw new Error('must not run'); } };
  await assert.rejects(
    uploadAssessmentSubmissionAttachment({
      principal: student, tenantId: 'tenant-a', submissionId: 'submission-1',
      mediaType: 'application/pdf', bytes: pdf, repository,
      objectStore: f.objectStore, scanner: f.scanner,
    }),
    (error) => error.code === 'LEARNING_MEDIA_SCAN_REJECTED',
  );
  assert.equal(f.calls.put.length, 0);
});

test('failed metadata transaction removes the private object', async () => {
  const f = stores();
  const repository = { async createAssessmentAttachment() { throw new Error('database failure'); } };
  await assert.rejects(
    uploadAssessmentSubmissionAttachment({
      principal: student, tenantId: 'tenant-a', submissionId: 'submission-1',
      mediaType: 'application/pdf', bytes: pdf, repository,
      objectStore: f.objectStore, scanner: f.scanner,
    }),
    /database failure/,
  );
  assert.equal(f.calls.put.length, 1);
  assert.equal(f.calls.deleted.length, 1);
});

test('student cannot upload lesson media', async () => {
  const f = stores();
  const repository = { async createLessonMediaAsset() { throw new Error('must not run'); } };
  await assert.rejects(
    uploadLessonMediaAsset({
      principal: student, tenantId: 'tenant-a', lessonId: 'lesson-1',
      mediaType: 'application/pdf', bytes: pdf, repository,
      objectStore: f.objectStore, scanner: f.scanner,
    }),
    (error) => error.code === 'ROLE_PERMISSION_DENIED',
  );
  assert.equal(f.calls.put.length, 0);
});

test('assigned lecturer can upload a scanned lesson PDF', async () => {
  const f = stores();
  let input;
  const repository = { async createLessonMediaAsset(value) { input = value; return { id: 'media-1' }; } };
  const result = await uploadLessonMediaAsset({
    principal: lecturer, tenantId: 'tenant-a', lessonId: 'lesson-1',
    mediaType: 'application/pdf', bytes: pdf, repository,
    objectStore: f.objectStore, scanner: f.scanner,
  });
  assert.equal(result.id, 'media-1');
  assert.equal(input.userId, lecturer.userId);
  assert.match(input.objectKey, /^edu-build\/tenant-a\/learning\//);
});

test('programme manager can access lesson media with course-management permission', async () => {
  const f = stores();
  const repository = {
    async getLessonMediaAccessContext() {
      return { objectKey: 'edu-build/tenant-a/learning/media-1', lessonStatus: 'draft', assignedStaffUserIds: [], studentHasAccess: false };
    },
    async recordPrivateMediaAccess() {},
  };
  const result = await createLessonMediaRead({
    principal: programmeManager, tenantId: 'tenant-a', assetId: 'media-1',
    repository, objectStore: f.objectStore,
  });
  assert.equal(result.url, 'https://private.invalid/signed');
  assert.equal(f.calls.signed[0].key, 'edu-build/tenant-a/learning/media-1');
});

test('student lesson media read requires a published lesson and active class membership', async () => {
  const f = stores();
  const repository = {
    async getLessonMediaAccessContext() {
      return { objectKey: 'edu-build/tenant-a/learning/media-1', lessonStatus: 'draft', assignedStaffUserIds: [], studentHasAccess: true };
    },
    async recordPrivateMediaAccess() {},
  };
  await assert.rejects(
    createLessonMediaRead({ principal: student, tenantId: 'tenant-a', assetId: 'media-1', repository, objectStore: f.objectStore }),
    (error) => error.code === 'LESSON_MEDIA_ACCESS_DENIED',
  );
  assert.equal(f.calls.signed.length, 0);
});

test('student can read own assessment attachment through a short-lived audited link', async () => {
  const f = stores();
  const audit = [];
  const repository = {
    async getAssessmentAttachmentAccessContext() {
      return { objectKey: 'edu-build/tenant-a/assessment/file-1', studentUserId: student.userId, assignedStaffUserIds: [] };
    },
    async recordPrivateMediaAccess(input) { audit.push(input); },
  };
  const result = await createAssessmentSubmissionAttachmentRead({
    principal: student, tenantId: 'tenant-a', attachmentId: 'attachment-1',
    repository, objectStore: f.objectStore,
    clock: () => new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(result.url, 'https://private.invalid/signed');
  assert.equal(audit[0].entityType, 'assessment_submission_attachment');
  assert.equal(audit[0].entityId, 'attachment-1');
});

test('legacy lesson content read uses server-side key resolution and enrolment authorization', async () => {
  const f = stores();
  const audit=[];
  const repository = {
    async getLessonContentAccessContext() {
      return { objectKey:'edu-build/tenant-a/legacy/lesson-1', lessonStatus:'published', courseStatus:'published', assignedStaffUserIds:[], studentHasAccess:true };
    },
    async recordPrivateMediaAccess(input) { audit.push(input); },
  };
  const result=await createLessonContentRead({
    principal:student,tenantId:'tenant-a',lessonId:'lesson-1',repository,objectStore:f.objectStore,
    clock:()=>new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(result.url,'https://private.invalid/signed');
  assert.equal(f.calls.signed[0].key,'edu-build/tenant-a/legacy/lesson-1');
  assert.equal(audit[0].entityType,'lesson_content');
});

test('legacy lesson content read rejects students outside an active published cohort', async () => {
  const f=stores();
  const repository={
    async getLessonContentAccessContext() {
      return { objectKey:'edu-build/tenant-a/legacy/lesson-1',lessonStatus:'published',courseStatus:'published',assignedStaffUserIds:[],studentHasAccess:false };
    },
    async recordPrivateMediaAccess() {},
  };
  await assert.rejects(
    createLessonContentRead({principal:student,tenantId:'tenant-a',lessonId:'lesson-1',repository,objectStore:f.objectStore}),
    (error)=>error.code==='LESSON_CONTENT_ACCESS_DENIED',
  );
  assert.equal(f.calls.signed.length,0);
});
