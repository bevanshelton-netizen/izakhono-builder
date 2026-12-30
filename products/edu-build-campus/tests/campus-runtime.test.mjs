import test from 'node:test';
import assert from 'node:assert/strict';
import { createEduBuildCampusRuntime } from '../src/campus-runtime.mjs';

const tenantId = '11111111-1111-4111-8111-111111111111';
const systemActorUserId = '22222222-2222-4222-8222-222222222222';

function adapters(overrides = {}) {
  return {
    pool: { connect() { throw new Error('Runtime composition test must not open a database connection.'); } },
    tenantId,
    verifier: { async verifySession() { return { active: false }; } },
    objectStore: {
      async putPrivate() {},
      async deletePrivate() {},
      async createPrivateReadUrl() { return { url: 'https://private.invalid/signed', expiresAt: '2026-12-30T12:01:00.000Z' }; },
    },
    scanner: { async scan() { return { status: 'clean' }; } },
    ikhokhaGateway: { async createPaymentLink() {}, async verifyWebhookSignature() {}, async verifySuccessfulPayment() {}, async fetchPaymentStatus() {} },
    notificationService: { async sendPartnerInvitation() {} },
    registryDirectory: { async findVerifiedProfile() { return null; } },
    edgeRateLimiter: { async consume() { return { allowed: true, remaining: 10 }; } },
    systemActorUserId,
    privacyNoticeVersion: '2026-12-01',
    publicOrigin: 'https://campus.edubuild.example',
    ...overrides,
  };
}

test('campus runtime composes all required service domains without opening a database connection', () => {
  const runtime = createEduBuildCampusRuntime(adapters());
  assert.equal(typeof runtime.api.handle, 'function');
  for (const name of [
    'uploadApplicationDocument','createApplicationDocumentRead',
    'createStudentPaymentIntent','processIkhokhaPaymentWebhook','getStudentFinanceSummary',
    'listStudentSupportCases','createStudentSupportCase','listStudentWorkplacePlacements',
    'uploadWorkplaceEvidence','createWorkplaceEvidenceRead',
    'invitePartnerUser','claimPartnerInvitation','activatePartnerMembership','revokePartnerMembership',
    'listAdmissions','convertAcceptedApplication','createApplication','decideApplication','rateLimit',
    'uploadLessonMediaAsset','createLessonMediaRead','createLessonContentRead',
  ]) {
    assert.equal(typeof runtime.services[name], 'function', name + ' must be composed');
  }
});

test('campus runtime fails closed when private storage, scanner or EDGE rate limiter is missing', () => {
  assert.throws(() => createEduBuildCampusRuntime(adapters({ objectStore: null })), /private object storage adapter is required/);
  assert.throws(() => createEduBuildCampusRuntime(adapters({ scanner: null })), /malware scanning adapter is required/);
  assert.throws(() => createEduBuildCampusRuntime(adapters({ edgeRateLimiter: null })), /EDGE rate-limiter adapter is required/);
});

test('campus runtime rejects non-HTTPS institutional origin and missing system actor', () => {
  assert.throws(() => createEduBuildCampusRuntime(adapters({ publicOrigin: 'http://campus.invalid' })), /verified HTTPS/);
  assert.throws(() => createEduBuildCampusRuntime(adapters({ systemActorUserId: '' })), /system actor UUID is required/);
});
