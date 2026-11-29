import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

const pay = new URL('../', import.meta.url);

test('production and sandbox use the iKhokha-capable JavaScript runtime and isolated migrations', async () => {
  for (const name of ['wrangler.production.jsonc', 'wrangler.sandbox.jsonc']) {
    const config = await readFile(new URL(name, pay), 'utf8');
    assert.match(config, /"main":\s*"src\/index\.js"/, name);
    assert.match(config, /"migrations_dir":\s*"migrations-merchant-runtime"/, name);
  }
  const generic = await readFile(new URL('wrangler.jsonc', pay), 'utf8');
  assert.match(generic, /"main":\s*"src\/index\.ts"/);
  const ci = await readFile(new URL('wrangler.ci.jsonc', pay), 'utf8');
  assert.match(ci, /"database_name":\s*"izakhono-pay-ci"/);
  assert.match(ci, /"migrations_dir":\s*"migrations-merchant-runtime"/);
});

test('merchant runtime migration history has unique ordered prefixes and stages Topic PDFs', async () => {
  const dir = new URL('migrations-merchant-runtime/', pay);
  const files = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
  const prefixes = files.map((name) => name.slice(0, 4));
  assert.equal(new Set(prefixes).size, prefixes.length, 'migration prefixes must be unique');
  assert.deepEqual(prefixes, ['0001','0002','0003','0004','0005','0006','0007','0008','0009']);
  const stage = await readFile(new URL('0009_topic_pdf_merchant_staged.sql', dir), 'utf8');
  assert.match(stage, /'topic-pdfs'/);
  assert.match(stage, /'staged'/);
  assert.match(stage, /does not activate the merchant/i);
});
