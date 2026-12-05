import assert from 'node:assert/strict';
import { executeAndPersistProductionMaster } from './cinematic-master-persistence-adapter';

async function main() {
  let runtimeCalled = false;
  await assert.rejects(() => executeAndPersistProductionMaster(
    {},
    'project-1',
    '2026-12-01T00:00:00.000Z',
    { renderTaskId: 'render-1', masterAssetId: 'master-1', recordedBy: 'worker' },
    { fps: 30, width: 1080, height: 1920, audioTracks: [] },
    {
      async prepareWorkspace() { runtimeCalled = true; },
      async run() { runtimeCalled = true; return { stdout: '', stderr: '' }; },
      async writeFile() { runtimeCalled = true; },
      async readFile() { runtimeCalled = true; return new Uint8Array(); },
      async sha256() { runtimeCalled = true; return '0'.repeat(64); },
    },
    {
      async get() { runtimeCalled = true; return null; },
      async put() { runtimeCalled = true; },
      async delete() { runtimeCalled = true; },
    },
  ), /D1 storage is required/);
  assert.equal(runtimeCalled, false, 'missing persistence configuration must fail before rendering');
  console.log('IZAKHONO master persistence fail-closed test: PASS');
}
void main();
