import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeviceCommandHandler } from '../src/api/handler.mjs';

test('missing auth adapter fails closed at construction', () => {
  assert.throws(() => createDeviceCommandHandler({ store: {} }));
});

test('authentication failure returns 401 and does not call store', async () => {
  let touched = false;
  const handler = createDeviceCommandHandler({
    auth: { async authenticate() { throw new Error('no session'); } },
    store: { async listDevices() { touched = true; return []; } }
  });
  const response = await handler(new Request('https://example.invalid/v1/devices'));
  assert.equal(response.status, 401);
  assert.equal(touched, false);
});
