import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EduBuildPartnerPortalError,
  getPartnerDashboard,
  listPartnerPlacements,
  listPartnerSites,
  listPartnerMembers,
  proposePartnerSite,
  invitePartnerUser,
  claimPartnerInvitation,
  activatePartnerMembership,
  listPendingPartnerMemberships,
  revokePartnerMembership,
  listInstitutionalPartners,
  registerInstitutionalPartner,
} from '../src/partner-portal.mjs';

const admin = { userId: 'partner-admin-user', tenantId: 'tenant-a', role: 'workplace_partner_admin' };
const coordinator = { userId: 'partner-coordinator-user', tenantId: 'tenant-a', role: 'workplace_partner_coordinator' };
const mentor = { userId: 'partner-mentor-user', tenantId: 'tenant-a', role: 'workplace_mentor' };
const student = { userId: 'student-user', tenantId: 'tenant-a', role: 'student' };

test('partner dashboard is tenant-scoped and derived from the authenticated identity', async () => {
  const calls = [];
  const repository = { getPartnerDashboard: async (input) => { calls.push(input); return [{ partner_id: 'p1' }]; } };
  const result = await getPartnerDashboard({ principal: admin, tenantId: 'tenant-a', repository });
  assert.equal(result[0].partner_id, 'p1');
  assert.deepEqual(calls, [{ tenantId: 'tenant-a', userId: admin.userId }]);
});

test('partner placement list is available to partner coordinators and scoped by their user identity', async () => {
  const calls = [];
  const repository = { listPartnerPlacements: async (input) => { calls.push(input); return []; } };
  await listPartnerPlacements({ principal: coordinator, tenantId: 'tenant-a', repository });
  assert.deepEqual(calls, [{ tenantId: 'tenant-a', userId: coordinator.userId }]);
});

test('partner mentors may read only their assigned partner portal view', async () => {
  const repository = { listPartnerPlacements: async () => [{ placement_code: 'P-1' }] };
  const result = await listPartnerPlacements({ principal: mentor, tenantId: 'tenant-a', repository });
  assert.equal(result.length, 1);
});

test('students cannot read the employer partner portal', async () => {
  const repository = { getPartnerDashboard: async () => [] };
  await assert.rejects(
    getPartnerDashboard({ principal: student, tenantId: 'tenant-a', repository }),
    (error) => error instanceof EduBuildPartnerPortalError || error.code === 'ROLE_PERMISSION_DENIED',
  );
});

test('cross-tenant partner portal access is rejected before repository access', async () => {
  let called = false;
  const repository = { getPartnerDashboard: async () => { called = true; return []; } };
  await assert.rejects(
    getPartnerDashboard({ principal: admin, tenantId: 'tenant-b', repository }),
    (error) => error.code === 'INSTITUTION_SCOPE_DENIED',
  );
  assert.equal(called, false);
});

test('only partner administrators can list partner users', async () => {
  const repository = { listPartnerMembers: async () => [] };
  await assert.rejects(
    listPartnerMembers({ principal: coordinator, tenantId: 'tenant-a', repository }),
    (error) => error.code === 'ROLE_PERMISSION_DENIED',
  );
});

test('partner administrators and coordinators can propose a site, but cannot self-approve it', async () => {
  const calls = [];
  const repository = { proposePartnerSite: async (input) => { calls.push(input); return { site_status: 'proposed' }; } };
  const result = await proposePartnerSite({
    principal: coordinator, tenantId: 'tenant-a', siteCode: 'SITE-001',
    siteName: 'North Campus', locality: 'Rustenburg', province: 'North West',
    repository, clock: () => new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(result.site_status, 'proposed');
  assert.equal(calls[0].userId, coordinator.userId);
  assert.equal(calls[0].siteStatus, undefined);
  assert.equal(calls[0].createdAt, '2026-12-30T12:00:00.000Z');
});

test('partner site validation rejects malformed site codes and blank names', async () => {
  const repository = { proposePartnerSite: async () => { throw new Error('must not be called'); } };
  await assert.rejects(
    proposePartnerSite({ principal: admin, tenantId: 'tenant-a', siteCode: 'x', siteName: 'Site', repository }),
    (error) => error.code === 'SITE_CODE_INVALID',
  );
  await assert.rejects(
    proposePartnerSite({ principal: admin, tenantId: 'tenant-a', siteCode: 'SITE-002', siteName: '   ', repository }),
    (error) => error.code === 'SITE_NAME_INVALID',
  );
});

test('partner site list is limited to site-management roles', async () => {
  const repository = { listPartnerSites: async () => [] };
  await assert.rejects(
    listPartnerSites({ principal: mentor, tenantId: 'tenant-a', repository }),
    (error) => error.code === 'ROLE_PERMISSION_DENIED',
  );
});

test('partner administrator sends a one-time invitation without receiving the raw token', async () => {
  let stored;
  let delivered;
  const repository = {
    async createPartnerInvitation(input) {
      stored = input;
      return { id: 'invite-1', partnerName: 'Approved Employer', expiresAt: input.expiresAt };
    },
  };
  const result = await invitePartnerUser({
    principal: admin, tenantId: 'tenant-a', email: ' Mentor@Example.com ',
    partnerRole: 'workplace_mentor', repository, publicOrigin: 'https://campus.edubuild.invalid',
    deliverInvitation: async (input) => { delivered = input; },
    clock: () => new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(result.invitedEmail, 'mentor@example.com');
  assert.equal(result.deliveryStatus, 'sent');
  assert.equal('token' in result, false);
  assert.equal(stored.email, 'mentor@example.com');
  assert.equal(stored.partnerRole, 'workplace_mentor');
  assert.equal(stored.tokenHash.length, 64);
  assert.match(delivered.invitationUrl, /^https:\/\/campus\.edubuild\.invalid\/partner-invite\.html#tenant=tenant-a&token=/);
});

test('partner invitation delivery failure revokes the pending invitation', async () => {
  let revoked = null;
  const repository = {
    async createPartnerInvitation(input) { return { id: 'invite-2', partnerName: 'Approved Employer', expiresAt: input.expiresAt }; },
    async revokePartnerInvitation(input) { revoked = input; },
  };
  await assert.rejects(
    invitePartnerUser({
      principal: admin, tenantId: 'tenant-a', email: 'mentor@example.com',
      partnerRole: 'workplace_mentor', repository, publicOrigin: 'https://campus.edubuild.invalid',
      deliverInvitation: async () => { throw new Error('mail unavailable'); },
    }),
    (error) => error.code === 'PARTNER_INVITATION_DELIVERY_FAILED',
  );
  assert.equal(revoked.invitationId, 'invite-2');
});

test('partner coordinators cannot invite organisation users', async () => {
  const repository = { async createPartnerInvitation() { throw new Error('must not run'); } };
  await assert.rejects(
    invitePartnerUser({
      principal: coordinator, tenantId: 'tenant-a', email: 'mentor@example.com',
      partnerRole: 'workplace_mentor', repository, publicOrigin: 'https://campus.edubuild.invalid',
      deliverInvitation: async () => {},
    }),
    (error) => error.code === 'PARTNER_ADMIN_REQUIRED',
  );
});

test('partner invitation claim requires a matching verified Registry identity', async () => {
  let claim;
  const repository = { async claimPartnerInvitation(input) { claim = input; return { membershipStatus: 'invited' }; } };
  const result = await claimPartnerInvitation({
    request: new Request('https://campus.edubuild.invalid/api/claim'),
    tenantId: 'tenant-a', token: 'a'.repeat(43), systemActorUserId: '11111111-1111-4111-8111-111111111111',
    sessionVerifier: { async verifySession() { return { active: true, tenantId: 'tenant-a', subjectId: 'registry-subject-1' }; } },
    registryDirectory: { async findVerifiedProfile() { return { email: 'mentor@example.com', emailVerified: true, displayName: 'Mentor Person' }; } },
    repository,
    clock: () => new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(result.membershipStatus, 'invited');
  assert.equal(claim.identitySubject, 'registry-subject-1');
  assert.equal(claim.email, 'mentor@example.com');
  assert.equal(claim.tokenHash.length, 64);
  assert.equal(claim.systemActorUserId, '11111111-1111-4111-8111-111111111111');
});

test('partner invitation claim rejects tenant mismatch and unverified email', async () => {
  const repository = { async claimPartnerInvitation() { throw new Error('must not run'); } };
  await assert.rejects(
    claimPartnerInvitation({
      request: new Request('https://campus.edubuild.invalid/api/claim'),
      tenantId: 'tenant-b', token: 'a'.repeat(43), systemActorUserId: '11111111-1111-4111-8111-111111111111',
      sessionVerifier: { async verifySession() { return { active: true, tenantId: 'tenant-a', subjectId: 'registry-subject-1' }; } },
      registryDirectory: { async findVerifiedProfile() { return { email: 'mentor@example.com', emailVerified: true, displayName: 'Mentor' }; } },
      repository,
    }),
    (error) => error.code === 'PARTNER_INVITATION_TENANT_MISMATCH',
  );
});

test('institutional partner membership queue and activation require delegated permissions', async () => {
  const calls = [];
  const repository = {
    async listPendingPartnerMemberships(input) { calls.push(input); return [{ membership_id: 'm-1' }]; },
    async activatePartnerMembership(input) { calls.push(input); return { membershipStatus: 'active' }; },
  };
  const institutionAdmin = { userId: 'institution-admin', tenantId: 'tenant-a', role: 'administrator' };
  const pending = await listPendingPartnerMemberships({ principal: institutionAdmin, tenantId: 'tenant-a', repository });
  const activated = await activatePartnerMembership({
    principal: institutionAdmin, tenantId: 'tenant-a', membershipId: 'm-1', repository,
    clock: () => new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(pending.length, 1);
  assert.equal(activated.membershipStatus, 'active');
  assert.equal(calls[0].actorUserId, institutionAdmin.userId);
  assert.equal(calls[1].actorUserId, institutionAdmin.userId);
});

test('partner invitation claim rejects an unverified Registry email', async () => {
  const repository = { async claimPartnerInvitation() { throw new Error('must not run'); } };
  await assert.rejects(
    claimPartnerInvitation({
      request: new Request('https://campus.edubuild.invalid/api/claim'),
      tenantId: 'tenant-a', token: 'a'.repeat(43), systemActorUserId: '11111111-1111-4111-8111-111111111111',
      sessionVerifier: { async verifySession() { return { active: true, tenantId: 'tenant-a', subjectId: 'registry-subject-1' }; } },
      registryDirectory: { async findVerifiedProfile() { return { email: 'mentor@example.com', emailVerified: false, displayName: 'Mentor' }; } },
      repository,
    }),
    (error) => error.code === 'REGISTRY_PROFILE_NOT_VERIFIED',
  );
});

test('partner administrators can revoke only within their partner scope', async () => {
  let input;
  const repository = { async revokePartnerMembership(value) { input = value; return { membershipStatus: 'revoked' }; } };
  const result = await revokePartnerMembership({
    principal: admin, tenantId: 'tenant-a', membershipId: 'member-1', repository,
    clock: () => new Date('2026-12-30T12:00:00.000Z'),
  });
  assert.equal(result.membershipStatus, 'revoked');
  assert.equal(input.partnerScoped, true);
  assert.equal(input.actorUserId, admin.userId);
});

test('institutional staff can revoke partner membership across the tenant', async () => {
  let input;
  const institutionAdmin = { userId: 'institution-admin', tenantId: 'tenant-a', role: 'administrator' };
  const repository = { async revokePartnerMembership(value) { input = value; return { membershipStatus: 'revoked', accountSuspended: true }; } };
  const result = await revokePartnerMembership({
    principal: institutionAdmin, tenantId: 'tenant-a', membershipId: 'member-1', repository,
  });
  assert.equal(result.accountSuspended, true);
  assert.equal(input.partnerScoped, false);
});

test('student cannot revoke partner membership', async () => {
  const repository = { async revokePartnerMembership() { throw new Error('must not run'); } };
  await assert.rejects(
    revokePartnerMembership({ principal: student, tenantId: 'tenant-a', membershipId: 'member-1', repository }),
    (error) => error.code === 'ROLE_PERMISSION_DENIED',
  );
});

test('institutional partner register is restricted to authorised institutional roles and tenant scope', async () => {
  const institutionAdmin = { userId: 'institution-admin', tenantId: 'tenant-a', role: 'administrator' };
  let input;
  const repository = { async listInstitutionalPartners(value) { input = value; return [{ partner_code: 'EMPLOYER-1' }]; } };
  const partners = await listInstitutionalPartners({ principal: institutionAdmin, tenantId: 'tenant-a', repository });
  assert.equal(partners[0].partner_code, 'EMPLOYER-1');
  assert.equal(input.tenantId, 'tenant-a');
  assert.equal(input.actorUserId, institutionAdmin.userId);
  await assert.rejects(listInstitutionalPartners({ principal: institutionAdmin, tenantId: 'tenant-b', repository }));
  await assert.rejects(listInstitutionalPartners({ principal: admin, tenantId: 'tenant-a', repository }), (error) => error.code === 'ROLE_PERMISSION_DENIED');
});

test('institutional partner registration creates only a prospective organisation', async () => {
  const institutionAdmin = { userId: 'institution-admin', tenantId: 'tenant-a', role: 'administrator' };
  let input;
  const repository = { async registerInstitutionalPartner(value) { input = value; return { id: 'partner-1', partner_status: 'prospective' }; } };
  const partner = await registerInstitutionalPartner({
    principal: institutionAdmin, tenantId: 'tenant-a', partnerCode: 'EMPLOYER-001',
    legalName: 'Example Employer (Pty) Ltd', industry: 'Manufacturing', repository,
    clock: () => new Date('2027-01-01T08:00:00.000Z'),
  });
  assert.equal(partner.partner_status, 'prospective');
  assert.equal(input.partnerCode, 'EMPLOYER-001');
  assert.equal(input.legalName, 'Example Employer (Pty) Ltd');
  assert.equal(input.createdAt, '2027-01-01T08:00:00.000Z');
  await assert.rejects(registerInstitutionalPartner({ principal: admin, tenantId: 'tenant-a', partnerCode: 'EMPLOYER-002', legalName: 'Example', repository }), (error) => error.code === 'ROLE_PERMISSION_DENIED');
  await assert.rejects(registerInstitutionalPartner({ principal: institutionAdmin, tenantId: 'tenant-a', partnerCode: 'x', legalName: 'Example', repository }), (error) => error.code === 'PARTNER_CODE_INVALID');
});

test('partner approval requires verified private clean agreement evidence and an allowed transition', async () => {
  const { transitionInstitutionalPartner } = await import('../src/partner-portal.mjs');
  const institutionAdmin = { userId: 'institution-admin', tenantId: 'tenant-a', role: 'administrator' };
  let input;
  const repository = { async transitionInstitutionalPartner(value) { input = value; return { id: value.partnerId, partner_status: value.nextStatus }; } };
  const base = {
    principal: institutionAdmin, tenantId: 'tenant-a', partnerId: '11111111-1111-4111-8111-111111111111',
    nextStatus: 'approved', reason: 'Agreement reviewed and verified.',
    agreementReference: 'EDU-AGREEMENT-2027-01',
    agreementEvidenceKey: 'edu-build/tenant-a/private/partner-agreement.pdf',
    repository, clock: () => new Date('2027-01-01T08:00:00.000Z'),
  };
  await assert.rejects(transitionInstitutionalPartner(base), (error) => error.code === 'PARTNER_EVIDENCE_VERIFIER_UNAVAILABLE');
  await assert.rejects(transitionInstitutionalPartner({ ...base, verifyAgreementEvidence: async () => ({ verified: true, private: true, malwareScanStatus: 'pending' }) }), (error) => error.code === 'PARTNER_AGREEMENT_EVIDENCE_UNVERIFIED');
  const result = await transitionInstitutionalPartner({
    ...base,
    verifyAgreementEvidence: async () => ({ verified: true, private: true, malwareScanStatus: 'clean' }),
  });
  assert.equal(result.partner_status, 'approved');
  assert.equal(input.nextStatus, 'approved');
  assert.equal(input.agreementReference, 'EDU-AGREEMENT-2027-01');
  assert.deepEqual(input.allowedPreviousStatuses, ['due_diligence']);
  assert.equal(input.transitionedAt, '2027-01-01T08:00:00.000Z');
  await assert.rejects(transitionInstitutionalPartner({
    ...base, agreementEvidenceKey: 'edu-build/tenant-b/private/other.pdf',
    verifyAgreementEvidence: async () => ({ verified: true, private: true, malwareScanStatus: 'clean' }),
  }), (error) => error.code === 'PARTNER_AGREEMENT_EVIDENCE_INVALID');
});

test('partner lifecycle requires an institutional review reason and valid transition', async () => {
  const { transitionInstitutionalPartner } = await import('../src/partner-portal.mjs');
  const institutionAdmin = { userId: 'institution-admin', tenantId: 'tenant-a', role: 'administrator' };
  const repository = { async transitionInstitutionalPartner(value) { return value; } };
  const base = { principal: institutionAdmin, tenantId: 'tenant-a', partnerId: '11111111-1111-4111-8111-111111111111', repository };
  await assert.rejects(transitionInstitutionalPartner({ ...base, nextStatus: 'approved', reason: '' }), (error) => error.code === 'PARTNER_REVIEW_REASON_REQUIRED');
  await assert.rejects(transitionInstitutionalPartner({ ...base, nextStatus: 'unknown', reason: 'Review' }), (error) => error.code === 'PARTNER_STATUS_INVALID');
});

test('institutional workplace site review enforces role, reason and valid transitions', async () => {
  const { transitionInstitutionalPartnerSite } = await import('../src/partner-portal.mjs');
  const qa = { userId: 'qa-user', tenantId: 'tenant-a', role: 'quality_assurance' };
  let input;
  const repository = { async transitionInstitutionalPartnerSite(value) { input = value; return { id: value.siteId, site_status: value.nextStatus }; } };
  const result = await transitionInstitutionalPartnerSite({
    principal: qa, tenantId: 'tenant-a', siteId: '11111111-1111-4111-8111-111111111111',
    nextStatus: 'approved', reason: 'Site evidence and supervision arrangements reviewed.',
    repository, clock: () => new Date('2027-01-01T08:00:00.000Z'),
  });
  assert.equal(result.site_status, 'approved');
  assert.deepEqual(input.allowedPreviousStatuses, ['under_review']);
  assert.equal(input.actorUserId, qa.userId);
  await assert.rejects(transitionInstitutionalPartnerSite({
    principal: admin, tenantId: 'tenant-a', siteId: '11111111-1111-4111-8111-111111111111',
    nextStatus: 'approved', reason: '', repository,
  }), (error) => error.code === 'PARTNER_SITE_REVIEW_REASON_REQUIRED');
});
