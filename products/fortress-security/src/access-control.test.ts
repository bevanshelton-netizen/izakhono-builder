import assert from 'node:assert/strict';
import { authorize } from './access-control.js';

const analyst = { id: 'user-1', tenantId: 'tenant-a', role: 'ANALYST' as const, active: true };
const viewer = { id: 'user-2', tenantId: 'tenant-a', role: 'VIEWER' as const, active: true };

assert.doesNotThrow(() => authorize(analyst, 'tenant-a', 'scan:run'));
assert.throws(() => authorize(viewer, 'tenant-a', 'scan:run'), /lacks scan:run/);
assert.throws(() => authorize(analyst, 'tenant-b', 'finding:read'), /cross-tenant/);
assert.throws(() => authorize({ ...analyst, active: false }, 'tenant-a', 'finding:read'), /inactive/);
assert.doesNotThrow(() => authorize(analyst, 'tenant-a', 'creator:generate'));
assert.throws(() => authorize(viewer, 'tenant-a', 'creator:write'), /lacks creator:write/);
assert.throws(() => authorize(analyst, 'tenant-b', 'creator:read'), /cross-tenant/);
assert.doesNotThrow(() => authorize(analyst, 'tenant-a', 'cycle:read'));
assert.throws(() => authorize(analyst, 'tenant-a', 'cycle:advance'), /lacks cycle:advance/);
assert.throws(() => authorize(viewer, 'tenant-a', 'cycle:reopen'), /lacks cycle:reopen/);
const owner = { id: 'owner-1', tenantId: 'tenant-a', role: 'OWNER' as const, active: true };
assert.doesNotThrow(() => authorize(owner, 'tenant-a', 'cycle:reopen'));
assert.throws(() => authorize(owner, 'tenant-b', 'cycle:read'), /cross-tenant/);

console.log('FORTRESS access-control tests: PASS');
