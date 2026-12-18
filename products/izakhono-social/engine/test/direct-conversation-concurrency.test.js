import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/social.js', import.meta.url), 'utf8');
const start = source.indexOf('export async function createDirectConversation');
const end = source.indexOf('\nexport async function listMessages', start);
const implementation = source.slice(start, end);

test('direct conversation lookup and creation are serialized per unordered member pair', () => {
  assert.ok(start >= 0 && end > start, 'direct conversation implementation must exist');
  assert.match(implementation, /\[String\(account\.id\), String\(other\.id\)\]\.sort\(\)\.join\(': '\)/);
  assert.match(implementation, /pg_advisory_xact_lock\(hashtextextended\(\$1, 0\)\)/);
  assert.ok(
    implementation.indexOf('pg_advisory_xact_lock') < implementation.indexOf('select c.id,c.kind'),
    'the transaction lock must be acquired before checking for an existing direct conversation',
  );
  assert.match(implementation, /if \(existing\.rowCount\)\s*\{\s*return \{ conversation: existing\.rows\[0\], existing: true \};/);
  assert.match(implementation, /insert into conversations\(kind,updated_at\)/);
});
