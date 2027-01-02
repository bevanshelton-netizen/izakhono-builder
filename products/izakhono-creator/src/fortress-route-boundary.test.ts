import assert from 'node:assert/strict';
import creatorWorker from './index';

const env = {
  CREATOR_GENERATION_SECRET: 'server-only-creator-secret',
  CREATOR_GENERATION_ENABLED: 'true',
} as never;

async function request(path: string, method = 'GET', body?: unknown) {
  return creatorWorker.fetch(new Request('https://creator.example' + path, {
    method,
    headers: {
      'content-type': 'application/json',
      // A service secret alone must never substitute for a FORTRESS user session.
      'x-creator-generation-secret': 'server-only-creator-secret',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }), env);
}

async function run() {
  for (const [method, path, body] of [
    ['GET', '/api/projects'],
    ['POST', '/api/projects', { id: 'p-1', brief: 'private project' }],
    ['GET', '/api/assets/a-1/content'],
    ['PUT', '/api/assets/a-1/content'],
    ['POST', '/api/assets/a-1/select'],
    ['POST', '/api/assets/a-1/regenerate'],
    ['GET', '/api/jobs/runway/job-1'],
    ['GET', '/api/renders/r-1'],
    ['POST', '/api/renders/r-1/complete', { status: 'completed', outputUrl: 'https://example.invalid/output.mp4' }],
    ['POST', '/api/generate', { approved: true, projectId: 'p-1', requests: [{ kind: 'video', prompt: 'test' }] }],
  ] as Array<[string, string, unknown?]>) {
    const response = await request(path, method, body);
    assert.equal(response.status, 503, `${method} ${path} must fail closed until the unified FORTRESS dispatcher is integrated`);
    const payload = await response.json() as { error?: string };
    assert.match(payload.error || '', /FORTRESS route enforcement is not yet integrated/);
  }

  const plan = await request('/api/plan', 'POST', { brief: 'A short product introduction' });
  assert.equal(plan.status, 200, 'explicit planning-only endpoint remains available');
  const unknown = await request('/api/unclassified');
  assert.equal(unknown.status, 404, 'unclassified Creator API routes fail closed');

  console.log('Creator FORTRESS route boundary tests: PASS');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
