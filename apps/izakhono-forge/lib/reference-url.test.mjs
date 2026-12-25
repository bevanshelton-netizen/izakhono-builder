import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReferenceUrl } from './reference-url.mjs';

test('accepts a public HTTPS DNS URL and strips fragment', () => {
  assert.equal(validateReferenceUrl('https://example.com/path#section'), 'https://example.com/path');
});

test('rejects non-HTTPS, credentials, and non-standard ports', () => {
  for (const url of [
    'http://example.com',
    'https://user:pass@example.com',
    'https://example.com:8443',
  ]) assert.equal(validateReferenceUrl(url), null);
});

test('rejects local and internal hostnames', () => {
  for (const url of [
    'https://localhost',
    'https://service.local',
    'https://host.internal',
    'https://machine.localhost',
    'https://intranet',
  ]) assert.equal(validateReferenceUrl(url), null);
});

test('rejects IPv4, IPv6, and URL-normalized numeric IP forms', () => {
  for (const url of [
    'https://127.0.0.1',
    'https://10.0.0.2',
    'https://169.254.169.254',
    'https://[::1]',
    'https://2130706433',
    'https://0x7f000001',
  ]) assert.equal(validateReferenceUrl(url), null, url);
});

test('rejects malformed or oversized values', () => {
  assert.equal(validateReferenceUrl('not a URL'), null);
  assert.equal(validateReferenceUrl('https://' + 'a'.repeat(2050) + '.com'), null);
});
