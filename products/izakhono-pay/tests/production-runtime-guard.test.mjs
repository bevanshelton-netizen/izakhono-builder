import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

for (const path of [
  '/api/v1/intents',
  '/api/demo/intents',
  '/api/demo/mock-complete',
  '/api/webhooks/ikhokha'
]) {
  test(`production D1 runtime blocks payment mutation: ${path}`, async () => {
    const response = await worker.fetch(
      new Request(`https://pay.izakhono.africa${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}'
      }),
      { APP_ENV: 'production', PAYMENT_MODE: 'live' }
    );
    assert.equal(response.status, 503);
    const payload = await response.json();
    assert.equal(payload.error.code, 'production_runtime_disabled');
  });
}

test('live payment mode fails closed even when app environment is not labelled production', async () => {
  const response = await worker.fetch(
    new Request('https://pay.izakhono.africa/api/v1/intents', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    }),
    { APP_ENV: 'sandbox', PAYMENT_MODE: 'live' }
  );
  assert.equal(response.status, 503);
  const payload = await response.json();
  assert.equal(payload.error.code, 'production_runtime_disabled');
});
