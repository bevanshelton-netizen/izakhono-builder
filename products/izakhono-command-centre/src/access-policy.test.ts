import assert from 'node:assert/strict';
import {
  createCommandCentreAccessPolicy,
  createStoreAuthorizationResolver,
  isVerifiedPrincipal,
  listAccessibleProjectIds,
  type VerifiedCommandCentrePrincipal,
} from './access-policy.js';

const supervisor: VerifiedCommandCentrePrincipal = {
  subject: 'supervisor-1',
  roles: [],
  projectGrants: {
    'PRJ-A': ['project-supervisor'],
    'PRJ-B': ['project-member'],
  },
};
assert.equal(isVerifiedPrincipal(supervisor), true);
const policy = createCommandCentreAccessPolicy(supervisor);
assert.equal(policy.authorize('project:read','PRJ-A'), true);
assert.equal(policy.authorize('incident:transition','PRJ-A'), true);
assert.equal(policy.authorize('incident:write','PRJ-A'), true);
assert.equal(policy.authorize('project:write','PRJ-A'), false);
assert.equal(policy.authorize('asset:create','PRJ-B'), false);
assert.equal(policy.authorize('project:read','PRJ-C'), false);
assert.equal(policy.authorize('project:delete','PRJ-A'), false);
assert.deepEqual(policy.accessibleProjectIds().sort(), ['PRJ-A','PRJ-B']);

const auditor: VerifiedCommandCentrePrincipal = {
  subject: 'auditor-1', roles: ['auditor'], projectGrants: { 'PRJ-A': ['auditor'] },
};
const auditPolicy = createCommandCentreAccessPolicy(auditor);
assert.equal(auditPolicy.authorize('incident:read','PRJ-A'), true);
assert.equal(auditPolicy.authorize('incident:transition','PRJ-A'), false);

const chief: VerifiedCommandCentrePrincipal = {
  subject: 'chief-1', roles: ['chief-supervisor'], projectGrants: {},
};
assert.equal(createCommandCentreAccessPolicy(chief).authorize('project:create'), true);
assert.deepEqual(await listAccessibleProjectIds(chief), []);
assert.deepEqual(await listAccessibleProjectIds(chief, async () => ['PRJ-X','PRJ-X','']), ['PRJ-X']);

const storeAuthorize = createStoreAuthorizationResolver(async actorId => actorId === 'supervisor-1' ? supervisor : null);
assert.equal(await storeAuthorize('supervisor-1', 'asset:write', 'asset', 'PRJ-A'), true);
assert.equal(await storeAuthorize('supervisor-1', 'asset:write', 'asset', 'PRJ-B'), false);
assert.equal(await storeAuthorize('forged-id', 'project:write', 'project'), false);

assert.equal(isVerifiedPrincipal({
  subject: 'spoofed', roles: ['platform-admin'], projectGrants: {},
}), true, 'shape validation does not prove identity; trust must come from the verifier');
assert.throws(() => createCommandCentreAccessPolicy({
  subject: '', roles: ['platform-admin'], projectGrants: {},
} as unknown as VerifiedCommandCentrePrincipal), /Invalid verified/);
console.log('IZAKHONO Command Centre access policy tests: PASS');
