import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before } from 'node:test';

const here = path.dirname(fileURLToPath(import.meta.url));
const provisionerDir = path.resolve(here, '..');

let authServer;
let child;
let baseUrl;
let authPort;
let appPort;
let childOutput = '';

async function freePort(excludedPorts = []) {
  while (true) {
    const server = net.createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (!excludedPorts.includes(port)) return port;
  }
}

before(async () => {
  authPort = await freePort();
  // freePort releases its temporary listener; explicitly exclude the first
  // port so the auth stub and application server cannot select the same one.
  appPort = await freePort([authPort]);

  authServer = http.createServer((req, res) => {
    if (req.url !== '/auth/v1/user') {
      res.writeHead(404).end();
      return;
    }

    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (token === 'operator-token') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        id: 'operator-1',
        email: 'operator@example.invalid',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        role: 'authenticated',
      }));
      return;
    }

    if (token === 'ordinary-token') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        id: 'customer-1',
        email: 'customer@example.invalid',
        app_metadata: {},
        user_metadata: {},
        aud: 'authenticated',
        role: 'authenticated',
      }));
      return;
    }

    res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({
      message: 'Invalid token',
      code: 'invalid_token',
    }));
  });
  authServer.listen(authPort, '127.0.0.1');
  await once(authServer, 'listening');

  child = spawn(process.execPath, ['src/server.js'], {
    cwd: provisionerDir,
    env: {
      ...process.env,
      PORT: String(appPort),
      SUPABASE_URL: `http://127.0.0.1:${authPort}`,
      SUPABASE_SERVICE_ROLE_KEY: 'test-only-service-role-key',
      PROVISIONER_OPERATOR_USER_IDS: 'operator-1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.on('data', (chunk) => { childOutput += chunk.toString(); });
  child.stderr.on('data', (chunk) => { childOutput += chunk.toString(); });

  baseUrl = `http://127.0.0.1:${appPort}`;
  const started = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Provisioner server did not start')), 5000);
    child.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('listening')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    child.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Provisioner server exited before startup (code ${code}): ${childOutput}`));
    });
  });
  await started;
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM');
    await Promise.race([once(child, 'exit'), new Promise((resolve) => setTimeout(resolve, 2000))]);
  }
  if (authServer?.listening) {
    await new Promise((resolve) => authServer.close(resolve));
  }
});

test('health and root endpoints do not claim provisioning readiness', async () => {
  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, 'ok');

  const root = await fetch(`${baseUrl}/`);
  assert.equal(root.status, 200);
  assert.equal((await root.json()).status, 'configured_not_certified');
});

test('provisioning routes reject missing and invalid bearer tokens', async () => {
  const missing = await fetch(`${baseUrl}/v1/provisioning/start`, { method: 'POST' });
  assert.equal(missing.status, 401);
  assert.equal((await missing.json()).error, 'missing_or_invalid_bearer_token');

  const invalid = await fetch(`${baseUrl}/v1/provisioning/start`, {
    method: 'POST',
    headers: { authorization: 'Bearer invalid-token' },
  });
  assert.equal(invalid.status, 401);
  assert.equal((await invalid.json()).error, 'invalid_token');
});

test('authenticated non-operators cannot invoke provisioning routes', async () => {
  const response = await fetch(`${baseUrl}/v1/provisioning/start`, {
    method: 'POST',
    headers: { authorization: 'Bearer ordinary-token' },
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'operator_access_required');
});

test('allowlisted operators still receive fail-closed 501 until the contract is implemented', async () => {
  for (const route of ['start', 'advance', 'handover']) {
    const response = await fetch(`${baseUrl}/v1/provisioning/${route}`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer operator-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ transaction_id: 'not-payment-proof' }),
    });
    assert.equal(response.status, 501);
    assert.equal((await response.json()).error, 'provisioning_contract_not_implemented');
  }
});

test('unknown routes remain unavailable', async () => {
  const response = await fetch(`${baseUrl}/v1/provisioning/unknown`, {
    method: 'POST',
    headers: { authorization: 'Bearer operator-token' },
  });
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, 'not_found');
});

test('authenticated requests reject malformed JSON without exposing parser details', async () => {
  const response = await fetch(`${baseUrl}/v1/provisioning/start`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer operator-token',
      'content-type': 'application/json',
    },
    body: '{invalid-json',
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'invalid_json' });
});

test('authenticated requests reject bodies larger than one MiB', async () => {
  const response = await fetch(`${baseUrl}/v1/provisioning/start`, {
    method: 'POST',
    headers: {
      authorization: 'Bearer operator-token',
      'content-type': 'application/json',
    },
    body: 'x'.repeat(1024 * 1024 + 1),
  });
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: 'payload_too_large' });
});
