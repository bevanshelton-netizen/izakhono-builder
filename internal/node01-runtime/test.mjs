import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

const port = 19090;
const token = 'ci-node01-runtime-token';
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('.', import.meta.url),
  env: { ...process.env, PORT: String(port), NODE01_ADMIN_TOKEN: token, NODE_ID: 'NODE01-TEST' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('NODE01 runtime did not start');
}

try {
  await waitForServer();
  const origin = `http://127.0.0.1:${port}`;

  let response = await fetch(`${origin}/health`);
  assert.equal(response.status, 200);
  let data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.service, 'izakhono-node01-runtime');
  assert.equal('node' in data, false);
  assert.equal('active' in data, false);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');

  response = await fetch(`${origin}/status`);
  assert.equal(response.status, 401);

  response = await fetch(`${origin}/status`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(response.status, 200);
  data = await response.json();
  assert.equal(data.node, 'NODE01-TEST');

  response = await fetch(`${origin}/deploy`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ image: 'ghcr.io/bevanshelton-netizen/app:latest' }),
  });
  assert.equal(response.status, 401);

  const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  response = await fetch(`${origin}/deploy`, {
    method: 'POST', headers: auth,
    body: JSON.stringify({ image: 'ghcr.io/bevanshelton-netizen/app:latest', health: '/../private' }),
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'invalid_health_path');

  response = await fetch(`${origin}/deploy`, {
    method: 'POST', headers: auth,
    body: JSON.stringify({ image: 'ghcr.io/bevanshelton-netizen/app:latest' }),
  });
  assert.equal(response.status, 202);

  response = await fetch(`${origin}/deploy`, {
    method: 'POST', headers: auth,
    body: ' '.repeat(65537),
  });
  assert.equal(response.status, 413);

  console.log('[PASS] NODE01 runtime security and API contract validated.');
} finally {
  child.kill('SIGTERM');
}
