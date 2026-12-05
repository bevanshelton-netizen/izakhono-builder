import assert from 'node:assert/strict';
import { handleProductionMasterRenderRequest } from './cinematic-master-persistence-adapter';

async function main() {
  let runtimeCalled = false;
  const payload = {
    expectedUpdatedAt: '2026-12-01T00:00:00.000Z',
    renderTaskId: 'render-1', masterAssetId: 'master-1',
    profile: { fps: 30, width: 1080, height: 1920, audioTracks: [] },
  };
  const body = JSON.stringify(payload);
  const response = await handleProductionMasterRenderRequest(
    new Request('https://worker.invalid/internal/creator/projects/project-1/master-render', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(new TextEncoder().encode(body).byteLength) },
      body,
    }),
    {},
    {
      async authenticate() { return false; },
      workerIdentity: 'test-worker',
      runtime: {
        async prepareWorkspace() { runtimeCalled = true; },
        async run() { runtimeCalled = true; return { stdout: '', stderr: '' }; },
        async writeFile() { runtimeCalled = true; },
        async readFile() { runtimeCalled = true; return new Uint8Array(); },
        async sha256() { runtimeCalled = true; return '0'.repeat(64); },
      },
      store: {
        async get() { runtimeCalled = true; return null; },
        async put() { runtimeCalled = true; },
        async delete() { runtimeCalled = true; },
      },
    },
  );
  assert.equal(response?.status, 401);
  assert.equal(runtimeCalled, false, 'unauthenticated requests must never invoke media runtime');
  console.log('IZAKHONO master render HTTP authentication test: PASS');
}
void main();
