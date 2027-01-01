import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const webDirectory = new URL('../web/', import.meta.url);

test('campus HTML remains compatible with the restrictive HOST content security policy', async () => {
  const files = (await readdir(webDirectory)).filter((name) => name.endsWith('.html'));
  assert.ok(files.length > 0, 'campus HTML pages must be present');

  for (const file of files) {
    const html = await readFile(new URL(file, webDirectory), 'utf8');
    assert.doesNotMatch(html, /\\sstyle\\s*=/i, file + ' must not use inline style attributes');
    assert.doesNotMatch(html, /\\son[a-z]+\\s*=/i, file + ' must not use inline event-handler attributes');
    assert.doesNotMatch(html, /<script\\b(?![^>]*\\bsrc\\s*=)[^>]*>/i, file + ' must not contain inline scripts');
  }
});

test('HOST route contract keeps scripts and styles same-origin without unsafe-inline', async () => {
  const contract = await readFile(new URL('../HOST-ROUTE-CONTRACT.md', import.meta.url), 'utf8');
  assert.match(contract, /script-src 'self'/);
  assert.match(contract, /style-src 'self'/);
  assert.doesNotMatch(contract, /unsafe-inline/);
  assert.match(contract, /frame-ancestors 'none'/);
});
