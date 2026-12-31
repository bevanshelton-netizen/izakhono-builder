import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
async function source(path) {
  return readFile(new URL(path, root), 'utf8');
}

test('customer workspace and commercial onboarding routes require verified owners', async () => {
  for (const path of [
    'app/api/onboarding/route.ts',
    'app/api/commercial/onboarding/route.ts',
    'app/api/growth-plan/route.ts',
  ]) {
    const text = await source(path);
    assert.match(text, /requireVerifiedOwner/);
    assert.match(text, /if\s*\(auth\.response\)\s*return auth\.response/);
  }
});

test('checkout and payment status are scoped to the authenticated order owner', async () => {
  for (const path of [
    'app/api/payments/checkout/route.ts',
    'app/api/payments/status/route.ts',
  ]) {
    const text = await source(path);
    assert.match(text, /requireVerifiedOwner/);
    assert.match(text, /customer_user_id/);
    assert.match(text, /auth\.user\.id/);
  }
});

test('onboarding never accepts an owner ID supplied by the browser', async () => {
  for (const path of [
    'app/api/onboarding/route.ts',
    'app/api/commercial/onboarding/route.ts',
  ]) {
    const text = await source(path);
    assert.doesNotMatch(text, /body\?\.ownerUserId/);
    assert.match(text, /owner_user_id:\s*auth\.user\.id|p_owner_user_id:\s*auth\.user\.id/);
  }
});

test('owner authentication requires a confirmed email identity', async () => {
  const text = await source('lib/owner-auth.ts');
  assert.match(text, /auth\/v1\/user/);
  assert.match(text, /email_confirmed_at/);
});

test('customer UI sends owner access tokens and uses the API response contract', async () => {
  const page = await source('app/page.tsx');
  const onboarding = await source('app/api/commercial/onboarding/route.ts');
  const checkout = await source('app/api/payments/checkout/route.ts');
  const status = await source('app/api/payments/status/route.ts');
  assert.match(page, /signInWithOtp/);
  assert.match(page, /authHeaders\(\)/);
  assert.match(page, /data\.orderId/);
  assert.match(page, /checkoutData\.checkoutUrl/);
  assert.match(onboarding, /orderId:\s*row\.order_id/);
  assert.match(checkout, /checkoutUrl:\s*checkout\.checkoutUrl/);
  assert.match(status, /orderStatus:\s*order\.status/);
  assert.match(status, /checkoutStatus:/);
});

test('workspace lookup uses the verified owner identifier consistently', async () => {
  const text = await source('app/api/onboarding/route.ts');
  assert.doesNotMatch(text, /ownerUserId/);
  assert.match(text, /owner_user_id=eq\.\$\{encodeURIComponent\(auth\.user\.id\)\}/);
});
