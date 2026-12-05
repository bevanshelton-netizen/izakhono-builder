import assert from 'node:assert/strict';
import { executeProductionMasterRender } from './cinematic-master-render-worker';
import type { CinematicProduction } from './cinematic-production-graph';

async function main() {
  const project: CinematicProduction = {
    schema: 'izakhono.cinematic/production-v1',
    id: 'blocked-production', title: 'Blocked production', brief: 'No approved media',
    status: 'in_progress', format: 'film', publicLive: false,
    characters: [], locations: [], props: [], scenes: [], shots: [], references: [],
    assets: [], tasks: [{
      id: 'render-task', kind: 'render', status: 'ready',
      dependsOnTaskIds: [], inputAssetIds: [], outputAssetIds: [], attempts: 0,
    }],
    approvals: [], metadata: {
      createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
      ownerId: 'owner', tags: [], version: 1,
    },
  };
  let runtimeCalled = false;
  const runtime = {
    async prepareWorkspace() { runtimeCalled = true; },
    async run() { runtimeCalled = true; return { stdout: '', stderr: '' }; },
    async writeFile() { runtimeCalled = true; },
    async readFile() { runtimeCalled = true; return new Uint8Array(); },
    async sha256() { runtimeCalled = true; return '0'.repeat(64); },
  };
  const store = {
    async get() { runtimeCalled = true; return null; },
    async put() { runtimeCalled = true; },
  };
  await assert.rejects(() => executeProductionMasterRender(
    project,
    { renderTaskId: 'render-task', masterAssetId: 'master-1', recordedBy: 'worker-test' },
    { fps: 30, width: 1080, height: 1920, audioTracks: [] },
    runtime,
    store,
  ), /blocked by production evidence/);
  assert.equal(runtimeCalled, false, 'blocked productions must not download, render or store anything');
  console.log('IZAKHONO production master renderer fail-closed test: PASS');
}
void main();
