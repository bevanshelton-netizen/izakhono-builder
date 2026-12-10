import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const runtimeDirectory = path.dirname(fileURLToPath(import.meta.url));
const root = await mkdtemp(path.join(tmpdir(), 'izakhono-runtime-'));
const port = 18080 + Math.floor(Math.random() * 500);
const token = 'smoke-token';
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: runtimeDirectory,
  env: { ...process.env, PORT: String(port), DATA_DIR: root, HOST_RUNTIME_TOKEN: token },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let childOutput = '';
let childError = null;
child.stdout.on('data', chunk => { childOutput += chunk.toString(); });
child.stderr.on('data', chunk => { childOutput += chunk.toString(); });
child.on('error', error => { childError = error; });

const base = `http://127.0.0.1:${port}`;

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    if (childError) throw childError;
    if (child.exitCode !== null) {
      throw new Error(`runtime exited before becoming healthy (code ${child.exitCode}): ${childOutput}`);
    }
    try {
      const response = await fetch(base + '/health');
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`runtime did not become healthy: ${childOutput}`);
}

async function request(urlPath, init = {}) {
  const response = await fetch(base + urlPath, {
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...init,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`${urlPath}: ${response.status} ${JSON.stringify(data)}`);
  return data;
}

async function requestSiteWithHostHeader() {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/',
      method: 'GET',
      headers: { Host: 'smoke.example.test' },
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({
        statusCode: response.statusCode,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

function waitForChildExit() {
  return new Promise(resolve => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    child.once('exit', resolve);
  });
}

try {
  await waitForHealth();
  const provisioned = await request('/api/sites/provision', {
    method: 'POST',
    body: JSON.stringify({ site_id: 'smoke_site', domain: 'smoke.example.test', source_ref: 'ci' }),
  });
  if (provisioned.site?.domain !== 'smoke.example.test') throw new Error('provision failed');

  const page = await requestSiteWithHostHeader();
  if (page.statusCode !== 200 || !page.body.includes('smoke.example.test')) {
    throw new Error(`site serving failed: status=${page.statusCode}; body=${page.body.slice(0, 240)}`);
  }

  const unauthorized = await fetch(base + '/api/sites');
  if (unauthorized.status !== 401) throw new Error('owner authorization boundary failed');

  const ask = await fetch(base + '/api/tls/ask?domain=smoke.example.test');
  if (!ask.ok) throw new Error('TLS admission failed');

  const booleanOnly = await fetch(base + '/api/sites/smoke_site/accept', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ https: true, dns: true, content: true }),
  });
  if (booleanOnly.status !== 409) throw new Error('boolean-only acceptance bypassed evidence gate');

  const staleEvidence = Object.fromEntries(['https', 'dns', 'content'].map(kind => [kind, {
    verified: true,
    evidence_id: `stale-${kind}`,
    observed_at: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
  }]));
  const stale = await fetch(base + '/api/sites/smoke_site/accept', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ evidence: staleEvidence }),
  });
  if (stale.status !== 409) throw new Error('stale acceptance evidence was accepted');

  const observedAt = new Date().toISOString();
  const evidence = Object.fromEntries(['https', 'dns', 'content'].map(kind => [kind, {
    verified: true,
    evidence_id: `ci-${kind}`,
    observed_at: observedAt,
  }]));
  const accepted = await request('/api/sites/smoke_site/accept', {
    method: 'POST',
    body: JSON.stringify({ evidence }),
  });
  if (!accepted.site?.public_live) throw new Error('evidence-backed acceptance gate failed');

  console.log('IZAKHONO native runtime smoke test: PASS');
} finally {
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
    await Promise.race([
      waitForChildExit(),
      new Promise(resolve => setTimeout(resolve, 2000)),
    ]);
  }
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await waitForChildExit();
  }
  await rm(root, { recursive: true, force: true });
}
