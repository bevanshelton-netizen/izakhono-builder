import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const html = await fs.readFile(new URL('./index.html', import.meta.url), 'utf8');
assert.match(html, /<main class="shell">/);
assert.match(html, /id="connection-notice"/);
assert.match(html, /\/api\/control-centre\/v1/);
assert.match(html, /\["VERIFIED","PARTIAL"\]/);
assert.match(html, /data\.summary\?\.executionHosts/);
assert.match(html, /data\.sources\?\.approvals\?\.status==="VERIFIED"/);
assert.match(html, /cache:"no-store"/);
assert.doesNotMatch(html, /<script\s+src=/i, 'Dashboard must not load third-party scripts');
assert.doesNotMatch(html, /https?:\/\//i, 'Dashboard must not depend on external URLs');

const match = html.match(/<script>([\s\S]*?)<\/script>/i);
assert.ok(match, 'Dashboard must include its local script');
new vm.Script(match[1], { filename: 'control-centre-dashboard.js' });

for (const id of ['apps','hosts','nodes','incidents','inventory','approvals','operations']) {
  assert.ok(html.includes('id="' + id + '"'), 'Missing dashboard region: ' + id);
}

console.log('[PASS] Control Centre dashboard markup, offline-safe source policy, partial-evidence handling and JavaScript syntax.');
