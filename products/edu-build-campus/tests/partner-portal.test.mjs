import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EduBuildPartnerPortalError,
  getPartnerDashboard,
  listPartnerPlacements,
  listPartnerSites,
  listPartnerMembers,
  proposePartnerSite,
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
