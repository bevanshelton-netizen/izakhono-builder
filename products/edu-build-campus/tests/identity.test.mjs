import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IdentityError,
  assertAssignedToPrincipal,
  assertPermission,
  assertAnyPermission,
  assertSelfOrPermission,
  assertTenantScope,
  hasPermission,
  resolveInstitutionPrincipal,
  rolePermissions,
} from '../src/identity.mjs';

const TENANT = 'edu-build-institution';
const session = {
  active: true,
  subjectId: 'registry-subject-001',
  tenantId: TENANT,
  sessionId: 'session-001',
  expiresAt: '2027-01-01T00:00:00.000Z',
};
const user = {
  id: 'user-001',
  tenantId: TENANT,
  identitySubject: session.subjectId,
  role: 'student',
  accountStatus: 'active',
};

function fixture(overrides = {}) {
  const calls = [];
  return {
    calls,
    verifier: { async verifySession() { return overrides.session === undefined ? session : overrides.session; } },
    directory: {
      async findByIdentity(input) {
        calls.push(input);
        return overrides.user === undefined ? user : overrides.user;
      },
    },
  };
}

test('principal resolution uses the institutional directory role, not client-supplied role', async () => {
  const f = fixture();
  const request = new Request('https://campus.invalid/api/me', { headers: { 'x-edu-build-role': 'administrator' } });
  const principal = await resolveInstitutionPrincipal({
    request, expectedTenantId: TENANT, verifier: f.verifier, directory: f.directory,
    now: new Date('2026-12-30T00:00:00.000Z'),
  });
  assert.equal(principal.role, 'student');
  assert.equal(principal.userId, user.id);
  assert.equal(Object.isFrozen(principal), true);
  assert.deepEqual(f.calls, [{ tenantId: TENANT, identitySubject: session.subjectId }]);
  assert.equal(hasPermission(principal, 'users:manage'), false);
});

test('missing, inactive and expired sessions fail closed', async () => {
  for (const invalid of [null, { ...session, active: false }, { ...session, expiresAt: '2026-12-29T00:00:00.000Z' }]) {
    const f = fixture({ session: invalid });
    await assert.rejects(
      resolveInstitutionPrincipal({
        request: new Request('https://campus.invalid'),
        expectedTenantId: TENANT,
        verifier: f.verifier,
        directory: f.directory,
        now: new Date('2026-12-30T00:00:00.000Z'),
      }),
      IdentityError,
    );
  }
});

test('cross-institution session cannot resolve an EDU-BUILD principal', async () => {
  const f = fixture({ session: { ...session, tenantId: 'another-tenant' } });
  await assert.rejects(
    resolveInstitutionPrincipal({
      request: new Request('https://campus.invalid'),
      expectedTenantId: TENANT,
      verifier: f.verifier,
      directory: f.directory,
      now: new Date('2026-12-30T00:00:00.000Z'),
    }),
    (error) => error instanceof IdentityError && error.code === 'INSTITUTION_SCOPE_DENIED',
  );
  assert.equal(f.calls.length, 0);
});

test('inactive or mismatched institutional user is denied even with a valid identity session', async () => {
  for (const invalidUser of [
    { ...user, accountStatus: 'suspended' },
    { ...user, tenantId: 'another-tenant' },
    { ...user, identitySubject: 'different-subject' },
    { ...user, role: 'superuser' },
  ]) {
    const f = fixture({ user: invalidUser });
    await assert.rejects(
      resolveInstitutionPrincipal({
        request: new Request('https://campus.invalid'),
        expectedTenantId: TENANT,
        verifier: f.verifier,
        directory: f.directory,
      }),
      IdentityError,
    );
  }
});

test('role permissions are least-privilege and unknown roles have none', () => {
  assert.deepEqual(rolePermissions('student'), [
    'profile:read:self', 'enrolment:read:self', 'learning:access', 'assessment:submit', 'assessment:read:self',
    'document:read:self', 'document:upload:self', 'support:create:self', 'finance:read:self', 'finance:pay:self', 'workplace:read:self', 'logbook:submit:self',
  ]);
  assert.equal(rolePermissions('unknown').length, 0);
  const principal = { userId: 'student-1', tenantId: TENANT, role: 'student' };
  assert.equal(hasPermission(principal, 'finance:read:self'), true);
  assert.equal(hasPermission(principal, 'finance:manage'), false);
  assert.throws(() => assertPermission(principal, 'student:manage'), IdentityError);
});

test('students and applicants can access only their own records', () => {
  const principal = { userId: 'student-1', tenantId: TENANT, role: 'student' };
  assert.doesNotThrow(() => assertSelfOrPermission(principal, 'student-1', 'student:read'));
  assert.throws(() => assertSelfOrPermission(principal, 'student-2', 'student:read'), IdentityError);
});

test('staff access requires the correct role permission and explicit assignment', () => {
  const lecturer = { userId: 'lecturer-1', tenantId: TENANT, role: 'lecturer' };
  assert.doesNotThrow(() => assertAssignedToPrincipal(lecturer, ['lecturer-1'], 'class:read:assigned'));
  assert.throws(() => assertAssignedToPrincipal(lecturer, ['lecturer-2'], 'class:read:assigned'), IdentityError);
  assert.throws(() => assertAssignedToPrincipal(lecturer, ['lecturer-1'], 'finance:manage'), IdentityError);
});

test('tenant scope is checked independently of role permission', () => {
  const principal = { userId: 'user-1', tenantId: TENANT, role: 'registrar' };
  assert.doesNotThrow(() => assertTenantScope(principal, TENANT));
  assert.throws(() => assertTenantScope(principal, 'another-tenant'), IdentityError);
});


test('academic staff permissions separate authoring, grading, moderation and release', () => {
  assert.equal(rolePermissions('lecturer').includes('lesson:manage:assigned'), true);
  assert.equal(rolePermissions('lecturer').includes('assessment:grade:assigned'), true);
  assert.equal(rolePermissions('lecturer').includes('assessment:release'), false);
  assert.equal(rolePermissions('assessor').includes('assessment:moderate:assigned'), true);
  assert.equal(rolePermissions('quality_assurance').includes('course:publish'), true);
  assert.equal(rolePermissions('quality_assurance').includes('assessment:release'), true);
  assert.equal(rolePermissions('registrar').includes('assessment:release'), true);
});


test('registrar and administrator have explicit result-release and course-governance permissions', () => {
  assert.equal(rolePermissions('registrar').includes('assessment:release'), true);
  assert.equal(rolePermissions('administrator').includes('course:manage'), true);
  assert.equal(rolePermissions('administrator').includes('course:publish'), true);
  assert.equal(rolePermissions('administrator').includes('assessment:release'), true);
});


test('staff workspace can require one of several explicit permissions', () => {
  const lecturer = { userId: 'lecturer-1', tenantId: TENANT, role: 'lecturer' };
  assert.doesNotThrow(() => assertAnyPermission(lecturer, ['course:manage', 'course:manage:assigned']));
  assert.throws(() => assertAnyPermission(lecturer, ['finance:manage', 'assessment:release']), IdentityError);
});
