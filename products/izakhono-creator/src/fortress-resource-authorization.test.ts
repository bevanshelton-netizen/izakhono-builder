import assert from 'node:assert/strict';
import { authorizeCreatorResource } from './fortress-resource-authorization';
import type { CreatorOwnershipStore } from './resource-ownership';

const project = { id: 'p-1', brief: 'test', packageData: { tenantId: 'tenant-a' }, createdAt: '', updatedAt: '' };
const asset = { id: 'a-1', projectId: 'p-1', kind: 'video' as const, status: 'completed' as const, createdAt: '', updatedAt: '' };
const render = { id: 'r-1', projectId: 'p-1', derivativeId: 'd-1', status: 'queued' as const, createdAt: '', updatedAt: '' };
const store: CreatorOwnershipStore = {
  getProject: async id => id === 'p-1' ? project : null,
  getAsset: async id => id === 'a-1' ? asset : null,
  getRender: async id => id === 'r-1' ? render : null,
  listAssetsByExternalId: async (provider, externalId) =>
    provider === 'runway' && externalId === 'job-1' ? [ { ...asset, provider, externalId } ] : [],
};
const owner = { id: 'user-a', tenantId: 'tenant-a', role: 'OWNER' as const, active: true };
const otherTenant = { ...owner, id: 'user-b', tenantId: 'tenant-b' };
const viewer = { ...owner, role: 'VIEWER' as const };

async function run() {
  assert.equal((await authorizeCreatorResource(store, owner, 'creator:read', 'project-id', 'p-1')).ok, true);
  assert.equal((await authorizeCreatorResource(store, owner, 'creator:write', 'asset-id', 'a-1')).ok, true);
  assert.equal((await authorizeCreatorResource(store, owner, 'creator:read', 'render-id', 'r-1')).ok, true);
  assert.equal((await authorizeCreatorResource(store, owner, 'creator:read', 'job-id', 'job-1', { provider: 'runway', externalId: 'job-1' })).ok, true);
  assert.deepEqual(await authorizeCreatorResource(store, otherTenant, 'creator:read', 'project-id', 'p-1'), { ok: false, reason: 'fortress-authorization-denied' });
  assert.deepEqual(await authorizeCreatorResource(store, viewer, 'creator:publish', 'project-id', 'p-1'), { ok: false, reason: 'fortress-authorization-denied' });
  assert.deepEqual(await authorizeCreatorResource(store, owner, 'creator:read', 'job-id', 'job-1'), { ok: false, reason: 'invalid-job-reference' });
  assert.deepEqual(await authorizeCreatorResource(store, owner, 'creator:read', 'project-id', 'missing'), { ok: false, reason: 'missing-project' });
  console.log('Creator FORTRESS resource authorization tests: PASS');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
