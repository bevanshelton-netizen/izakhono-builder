import assert from 'node:assert/strict';
import { createCommandCentreIdentityAdapter } from './identity-adapter.js';

const adapter = createCommandCentreIdentityAdapter({
  verifyRequest: async request => request.headers.get('x-test-session') === 'verified'
    ? { subject: 'supervisor-1', roles: [], projectGrants: { 'PRJ-1': ['project-supervisor'] } }
    : null,
});
const denied = await adapter.authenticate(new Request('https://example.test', { headers: { 'x-test-session': 'spoofed' } }));
assert.equal(denied, null);
const actor = await adapter.authenticate(new Request('https://example.test', { headers: { 'x-test-session': 'verified' } }));
assert.ok(actor);
assert.equal(actor.id, 'supervisor-1');
assert.equal(await adapter.authorize(actor, 'incident:transition', 'PRJ-1'), true);
assert.equal(await adapter.authorize(actor, 'project:read', 'PRJ-2'), false);
assert.deepEqual(await adapter.accessibleProjectIds(actor), ['PRJ-1']);
assert.equal(await adapter.authorize({ id: 'supervisor-1' }, 'project:create'), false,
  'actor objects not issued by the adapter must be denied');
console.log('IZAKHONO Command Centre identity adapter tests: PASS');
