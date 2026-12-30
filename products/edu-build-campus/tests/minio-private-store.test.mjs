import test from 'node:test';
import assert from 'node:assert/strict';
import { IzakhonoPrivateMinioStore, safeObjectKey } from '../src/minio-private-store.mjs';

const NOW = new Date('2026-12-30T09:00:00.000Z');
const bytes = new Uint8Array([1, 2, 3, 4]);

async function digest(input) {
  const value = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function fixture() {
  const calls = [];
  const store = new IzakhonoPrivateMinioStore({
    endpoint: 'https://objects.internal:9000/minio',
    bucket: 'edu-build-private',
    region: 'af-south-1',
    accessKeyId: 'test-access',
    secretAccessKey: 'test-secret-not-real',
    privateBucket: true,
    fetcher: async (url, options) => {
      calls.push({ url, options });
      return new Response(null, { status: 200 });
    },
    clock: () => NOW,
  });
  return { store, calls };
}

test('private object keys must remain inside the EDU-BUILD namespace', () => {
  assert.equal(safeObjectKey('edu-build/tenant-a/uuid'), true);
  assert.equal(safeObjectKey('../public/file'), false);
  assert.equal(safeObjectKey('edu-build/tenant-a/../public'), false);
  assert.equal(safeObjectKey('edu-build/tenant-a\\secret'), false);
});

test('store refuses to initialise without a provisioned private bucket assertion', () => {
  assert.throws(() => new IzakhonoPrivateMinioStore({
    endpoint: 'https://objects.internal',
    bucket: 'edu-build-private',
    accessKeyId: 'a',
    secretAccessKey: 'b',
  }), /private-bucket policy/);
});

test('private upload uses SigV4, checksum validation and private metadata', async () => {
  const f = fixture();
  const checksum = await digest(bytes);
  const result = await f.store.putPrivate({
    key: 'edu-build/tenant-a/document-1',
    bytes,
    mediaType: 'application/pdf',
    sha256: checksum,
    metadata: { tenantId: 'tenant-a', documentType: 'identity_document' },
  });
  assert.equal(result.stored, true);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].options.method, 'PUT');
  assert.match(f.calls[0].options.headers.get('authorization'), /AWS4-HMAC-SHA256/);
  assert.equal(f.calls[0].options.headers.get('x-amz-meta-tenant-id'), 'tenant-a');
  assert.equal(f.calls[0].options.headers.get('x-amz-server-side-encryption'), 'AES256');
  assert.match(f.calls[0].url, /edu-build-private\/edu-build\/tenant-a\/document-1/);
});

test('upload rejects checksum mismatch and unsafe object keys before network access', async () => {
  const f = fixture();
  await assert.rejects(f.store.putPrivate({
    key: 'edu-build/tenant-a/document-1',
    bytes,
    mediaType: 'application/pdf',
    sha256: '0'.repeat(64),
  }), /checksum/);
  await assert.rejects(f.store.deletePrivate({ key: 'edu-build/tenant-a/../public' }), /object key is invalid/);
  assert.equal(f.calls.length, 0);
});

test('private read URL is signed and expires within the configured short window', async () => {
  const f = fixture();
  const result = await f.store.createPrivateReadUrl({
    key: 'edu-build/tenant-a/document-1',
    expiresInSeconds: 60,
  });
  const url = new URL(result.url);
  assert.equal(url.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '60');
  assert.match(url.searchParams.get('X-Amz-Signature'), /^[a-f0-9]{64}$/);
  assert.equal(result.expiresAt, '2026-12-30T09:01:00.000Z');
  assert.equal(f.calls.length, 0);
});

test('private read URL refuses long expiry', async () => {
  const f = fixture();
  await assert.rejects(f.store.createPrivateReadUrl({
    key: 'edu-build/tenant-a/document-1',
    expiresInSeconds: 3600,
  }), /between 15 and 300 seconds/);
});

test('delete is signed and treats missing objects as already deleted', async () => {
  const f = fixture();
  const result = await f.store.deletePrivate({ key: 'edu-build/tenant-a/document-1' });
  assert.equal(result.deleted, true);
  assert.equal(f.calls[0].options.method, 'DELETE');
  assert.match(f.calls[0].options.headers.get('authorization'), /AWS4-HMAC-SHA256/);
});
