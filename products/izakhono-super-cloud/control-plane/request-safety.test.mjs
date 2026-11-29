import assert from 'node:assert/strict';
import { mutationsEnabled, readJsonBody } from './request-safety.mjs';

function request(headers, chunks) {
  return {
    headers,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield Buffer.from(chunk);
    }
  };
}

assert.equal(mutationsEnabled(undefined), false);
assert.equal(mutationsEnabled(''), false);
assert.equal(mutationsEnabled('TRUE'), false);
assert.equal(mutationsEnabled('true'), true);

assert.deepEqual(
  await readJsonBody(request({ 'content-type': 'application/json' }, ['{"tenant":"demo"}'])),
  { tenant: 'demo' }
);
await assert.rejects(
  readJsonBody(request({ 'content-type': 'text/plain' }, ['{}'])),
  error => error.statusCode === 415
);
await assert.rejects(
  readJsonBody(request({ 'content-type': 'application/json', 'content-length': '999' }, ['{}']), 8),
  error => error.statusCode === 413
);
await assert.rejects(
  readJsonBody(request({ 'content-type': 'application/json' }, ['{"large":"123456789"}']), 8),
  error => error.statusCode === 413
);
await assert.rejects(
  readJsonBody(request({ 'content-type': 'application/json' }, ['not-json'])),
  error => error.statusCode === 400
);
await assert.rejects(
  readJsonBody(request({ 'content-type': 'application/json' }, ['[]'])),
  error => error.statusCode === 400
);

console.log('SUPER CLOUD request safety tests passed');
