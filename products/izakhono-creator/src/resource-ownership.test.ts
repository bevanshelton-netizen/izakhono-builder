import assert from 'node:assert/strict';
import { resolveAssetOwnership, resolveJobOwnership, resolveProjectOwnership, resolveRenderOwnership, storedProjectTenant } from './resource-ownership';
import type { CreatorAsset, CreatorProject, CreatorRender } from './project-store';

const project = (id: string, packageData: unknown): CreatorProject => ({ id, brief: 'test', packageData, createdAt: '', updatedAt: '' });
const asset = (id: string, projectId: string): CreatorAsset => ({ id, projectId, kind: 'video', status: 'completed', createdAt: '', updatedAt: '' });
const render = (id: string, projectId: string): CreatorRender => ({ id, projectId, derivativeId: 'master', status: 'completed', createdAt: '', updatedAt: '' });

async function run() {
  const projects = new Map([['p1', project('p1', { tenantId: 'tenant-a' })], ['legacy', project('legacy', {})]]);
  const assets = new Map([['a1', asset('a1', 'p1')], ['a-legacy', asset('a-legacy', 'legacy')]]);
  const renders = new Map([['r1', render('r1', 'p1')]]);
  let jobs = [asset('job-asset', 'p1')];
  const store = {
    getProject: async (id: string) => projects.get(id) || null,
    getAsset: async (id: string) => assets.get(id) || null,
    getRender: async (id: string) => renders.get(id) || null,
    listAssetsByExternalId: async () => jobs,
  };
  assert.equal(storedProjectTenant(project('c1', { cinematicProduction: { metadata: { tenantId: 'tenant-c' } } })), 'tenant-c');
  assert.equal((await resolveProjectOwnership(store, 'p1')).ok, true);
  assert.deepEqual(await resolveAssetOwnership(store, 'a1'), { ok: true, tenantId: 'tenant-a', projectId: 'p1', resourceId: 'a1' });
  assert.deepEqual(await resolveRenderOwnership(store, 'r1'), { ok: true, tenantId: 'tenant-a', projectId: 'p1', resourceId: 'r1' });
  assert.deepEqual(await resolveAssetOwnership(store, 'a-legacy'), { ok: false, reason: 'missing-tenant' });
  assert.deepEqual(await resolveAssetOwnership(store, 'missing'), { ok: false, reason: 'not-found' });
  assert.deepEqual(await resolveRenderOwnership(store, 'missing'), { ok: false, reason: 'not-found' });
  assert.deepEqual(await resolveJobOwnership(store, 'runway', 'ext-1'), { ok: true, tenantId: 'tenant-a', projectId: 'p1', resourceId: 'job-asset' });
  jobs = [asset('job-a', 'p1'), asset('job-b', 'p1')];
  assert.deepEqual(await resolveJobOwnership(store, 'runway', 'ext-1'), { ok: false, reason: 'ambiguous-job' });
  jobs = [];
  assert.deepEqual(await resolveJobOwnership(store, 'runway', 'ext-1'), { ok: false, reason: 'not-found' });
  console.log('Creator resource ownership resolver tests: PASS');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
