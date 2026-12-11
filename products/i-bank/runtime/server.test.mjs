import test from 'node:test';
import assert from 'node:assert/strict';
import { createIBankRuntime } from './server.mjs';

async function withServer(fn) {
  const server = createIBankRuntime();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try {
    await fn(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('health endpoint reports prototype-only capabilities', async () => {
  await withServer(async base => {
    const response = await fetch(`${base}/healthz`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.ready, true);
    assert.equal(body.status, 'prototype');
    assert.equal(body.money_movement_enabled, false);
    assert.equal(body.sponsor_bank_connected, false);
    assert.equal(body.fortress_connected, false);
  });
});

test('serves the I-BANK demonstration and security headers', async () => {
  await withServer(async base => {
    const response = await fetch(base);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /I-BANK/i);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.match(response.headers.get('content-security-policy'), /connect-src 'none'/);
  });
});

test('rejects unsupported methods', async () => {
  await withServer(async base => {
    const response = await fetch(base, { method: 'POST' });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
  });
});

test('does not expose paths outside the application root', async () => {
  await withServer(async base => {
    const response = await fetch(`${base}/%2e%2e/package.json`);
    assert.ok([400, 404].includes(response.status));
  });
});
