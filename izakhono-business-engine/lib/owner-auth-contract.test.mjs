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
