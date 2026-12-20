import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');

assert.match(html, /R149/);
assert.match(html, /noindex,nofollow/);
assert.match(html, /Checkout verification in progress/);
assert.match(html, /Ordering temporarily paused/);
assert.match(html, /disabled aria-disabled="true"/);
assert.doesNotMatch(html, /pay\.ikhokha\.com/i);
assert.doesNotMatch(html, /Instant digital purchase/i);
assert.match(html, /TAKE THE 60-SECOND TEST/);
assert.match(html, /SHOW MY RESULT/);
assert.match(html, /function score\(\)/);

console.log('Business of Music campaign acceptance: PASS');
console.log('R149 offer, interactive test and release-gated checkout are present.');
