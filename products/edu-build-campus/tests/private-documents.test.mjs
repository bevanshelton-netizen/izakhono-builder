import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PrivateDocumentError,
  createApplicationDocumentRead,
  uploadApplicationDocument,
} from '../src/private-documents.mjs';

const TENANT = 'edu-build-institution';
const applicant = { userId: 'applicant-1', tenantId: TENANT, role: 'applicant' };
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);

function fixture(overrides = {}) {
  const calls = [];
  const repository = {
    async getApplicationForApplicant(input) {
      calls.push(['application', input]);
      return overrides.application === undefined
        ? { id: 'app-1', applicantUserId: 'applicant-1', applicationStatus: 'documents_required', privacyNoticeVersion: 'approved-v1', consentAt: '2026-12-30T00:00:00.000Z' }
        : overrides.application;
    },
    async withTenantTransaction(scope, callback) {
      calls.push(['transaction', scope]);
      return callback({ transaction: true });
    },
    async createApplicationDocument(_tx, input) {
      calls.push(['create', input]);
      if (overrides.createError) throw overrides.createError;
      return { id: 'doc-1' };
    },
    async appendAuditEvent(_tx, input) { calls.push(['audit', input]); },
    async getDocumentAccessContext(input) {
      calls.push(['access-context', input]);
      return overrides.context === undefined
        ? { document: { id: 'doc-1', objectKey: 'private/key', verificationStatus: 'pending' }, application: { applicantUserId: 'applicant-1' }, assignedStaffUserIds: ['admissions-1'] }
        : overrides.context;
    },
  };
  const objectStore = {
    async putPrivate(input) { calls.push(['put-private', input]); if (overrides.putError) throw overrides.putError; },
    async deletePrivate(input) { calls.push(['delete-private', input]); },
    async createPrivateReadUrl(input) {
      calls.push(['read-url', input]);
      return { url: 'https://private.invalid/short-lived-token', expiresAt: '2026-12-30T00:01:00.000Z' };
    },
  };
  const scanner = { async scan(input) { calls.push(['scan', input]); return overrides.scan ?? { status: 'clean' }; } };
  return { calls, repository, objectStore, scanner };
}

test('applicant upload scans file, stores it privately and records metadata plus audit', async () => {
  const f = fixture();
  const result = await uploadApplicationDocument({
    principal: applicant, tenantId: TENANT, applicationId: 'app-1',
    documentType: 'identity_document', mediaType: 'application/pdf', bytes: pdf,
    repository: f.repository, objectStore: f.objectStore, scanner: f.scanner,
    clock: () => new Date('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(result.id, 'doc-1');
  assert.equal(result.verificationStatus, 'pending');
  assert.equal(Object.hasOwn(result, 'objectKey'), false);
  assert.equal(f.calls.find((call) => call[0] === 'put-private')[1].metadata.tenantId, TENANT);
  assert.equal(f.calls.filter((call) => call[0] === 'audit').length, 1);
});

test('upload rejects another applicant application and missing privacy acknowledgement', async () => {
  const wrongOwner = fixture({ application: { applicantUserId: 'another-user', applicationStatus: 'draft', privacyNoticeVersion: 'approved-v1', consentAt: '2026-12-30' } });
  await assert.rejects(uploadApplicationDocument({
    principal: applicant, tenantId: TENANT, applicationId: 'app-1',
    documentType: 'identity_document', mediaType: 'application/pdf', bytes: pdf,
    repository: wrongOwner.repository, objectStore: wrongOwner.objectStore, scanner: wrongOwner.scanner,
  }), /own application/);

  const noConsent = fixture({ application: { applicantUserId: 'applicant-1', applicationStatus: 'draft', privacyNoticeVersion: null, consentAt: null } });
  await assert.rejects(uploadApplicationDocument({
    principal: applicant, tenantId: TENANT, applicationId: 'app-1',
    documentType: 'identity_document', mediaType: 'application/pdf', bytes: pdf,
    repository: noConsent.repository, objectStore: noConsent.objectStore, scanner: noConsent.scanner,
  }), (error) => error instanceof PrivateDocumentError && error.code === 'PRIVACY_ACKNOWLEDGEMENT_REQUIRED');
});

test('upload rejects mismatched file signatures and malware scan failures', async () => {
  const f = fixture();
  await assert.rejects(uploadApplicationDocument({
    principal: applicant, tenantId: TENANT, applicationId: 'app-1',
    documentType: 'identity_document', mediaType: 'image/png', bytes: pdf,
    repository: f.repository, objectStore: f.objectStore, scanner: f.scanner,
  }), /does not match/);

  const infected = fixture({ scan: { status: 'infected' } });
  await assert.rejects(uploadApplicationDocument({
    principal: applicant, tenantId: TENANT, applicationId: 'app-1',
    documentType: 'identity_document', mediaType: 'application/pdf', bytes: pdf,
    repository: infected.repository, objectStore: infected.objectStore, scanner: infected.scanner,
  }), (error) => error instanceof PrivateDocumentError && error.code === 'DOCUMENT_SCAN_REJECTED');
});

test('database failure after private upload triggers private-object cleanup', async () => {
  const f = fixture({ createError: new Error('database write failed') });
  await assert.rejects(uploadApplicationDocument({
    principal: applicant, tenantId: TENANT, applicationId: 'app-1',
    documentType: 'identity_document', mediaType: 'application/pdf', bytes: pdf,
    repository: f.repository, objectStore: f.objectStore, scanner: f.scanner,
  }), /database write failed/);
  assert.equal(f.calls.filter((call) => call[0] === 'delete-private').length, 1);
});

test('student can obtain only their own short-lived private read link', async () => {
  const f = fixture();
  const result = await createApplicationDocumentRead({
    principal: { userId: 'applicant-1', tenantId: TENANT, role: 'student' },
    tenantId: TENANT, documentId: 'doc-1',
    repository: f.repository, objectStore: f.objectStore,
    clock: () => new Date('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(result.url, 'https://private.invalid/short-lived-token');
  assert.equal(f.calls.find((call) => call[0] === 'read-url')[1].expiresInSeconds, 60);
  assert.equal(f.calls.find((call) => call[0] === 'audit')[1].eventType, 'application.document.accessed');
});

test('staff private read requires assignment and document verification permission', async () => {
  const f = fixture();
  const staff = { userId: 'admissions-1', tenantId: TENANT, role: 'admissions_officer' };
  await assert.doesNotReject(createApplicationDocumentRead({
    principal: staff, tenantId: TENANT, documentId: 'doc-1',
    repository: f.repository, objectStore: f.objectStore,
  }));
  await assert.rejects(createApplicationDocumentRead({
    principal: { ...staff, userId: 'unassigned-1' }, tenantId: TENANT, documentId: 'doc-1',
    repository: f.repository, objectStore: f.objectStore,
  }), /not assigned/);
});

test('private document links are short-lived and never expose storage keys', async () => {
  const f = fixture();
  await assert.rejects(createApplicationDocumentRead({
    principal: applicant, tenantId: TENANT, documentId: 'doc-1',
    repository: f.repository, objectStore: f.objectStore, expiresInSeconds: 3600,
  }), /expire within five minutes/);
});

test('cross-tenant document operations fail before storage access', async () => {
  const f = fixture();
  await assert.rejects(uploadApplicationDocument({
    principal: { ...applicant, tenantId: 'other-tenant' }, tenantId: TENANT,
    applicationId: 'app-1', documentType: 'identity_document',
    mediaType: 'application/pdf', bytes: pdf,
    repository: f.repository, objectStore: f.objectStore, scanner: f.scanner,
  }), /Cross-institution access/);
  assert.equal(f.calls.length, 0);
});
