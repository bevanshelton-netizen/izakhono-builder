import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const root = new URL('../../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const campaign = await read('./products/business-of-music-campaign/index.html');
const pages = await Promise.all([
  read('./apps/business-of-music/index.html'),
  read('./the-business-of-music-buy/index.html'),
  read('./products/the-business-of-music-site/index.html'),
]);
const all = [campaign, ...pages];

assert.match(campaign, /R149/);
assert.match(campaign, /noindex,nofollow/);
assert.match(campaign, /Checkout verification in progress/);
assert.match(campaign, /Ordering temporarily paused/);
assert.match(campaign, /disabled aria-disabled="true"/);
assert.doesNotMatch(campaign, /pay\.ikhokha\.com/i);
assert.doesNotMatch(campaign, /Instant digital purchase/i);
assert.match(campaign, /TAKE THE 60-SECOND TEST/);
assert.match(campaign, /SHOW MY RESULT/);
assert.match(campaign, /function score\(\)/);

for (const [index, html] of all.entries()) {
  assert.match(html, /noindex,nofollow/, `purchase surface ${index} must remain noindex`);
  assert.doesNotMatch(html, /pay\.ikhokha\.com/i, `purchase surface ${index} must not expose an unverified iKhokha link`);
  assert.doesNotMatch(html, /supabase\.co\/functions\/v1\/izakhono-ikhokha-checkout/i, `purchase surface ${index} must not expose checkout endpoint`);
  assert.doesNotMatch(html, /Instant digital purchase/i, `purchase surface ${index} must not promise unverified instant delivery`);
}
assert.match(pages[0], /R149/);
assert.match(pages[0], /US\$12/);
assert.match(pages[0], /GBP10/);
assert.match(pages[0], /EUR10/);
assert.match(pages[2], /US\$12/);
assert.match(pages[2], /GBP10/);
assert.match(pages[2], /EUR10/);

console.log('Business of Music campaign acceptance: PASS');
console.log('All four purchase surfaces are noindex and contain no direct unverified checkout links.');
console.log('Approved SA/international prices are consistent; purchase controls remain disabled.');
console.log('The five-question educational assessment remains interactive.');
