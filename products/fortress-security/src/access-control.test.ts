import assert from 'node:assert/strict';
import { authorize, can } from './access-control.js';

const analyst = { id: 'user-1', tenantId: 'tenant-a', role: 'ANALYST' as const, active: true };
const viewer = { id: 'user-2', tenantId: 'tenant-a', role: 'VIEWER' as const, active: true };

assert.doesNotThrow(() => authorize(analyst, 'tenant-a', 'scan:run'));
assert.throws(() => authorize(viewer, 'tenant-a', 'scan:run'), /lacks scan:run/);
assert.throws(() => authorize(analyst, 'tenant-b', 'finding:read'), /cross-tenant/);
assert.throws(() => authorize({ ...analyst, active: false }, 'tenant-a', 'finding:read'), /inactive/);
assert.doesNotThrow(() => authorize(analyst, 'tenant-a', 'creator:generate'));
assert.throws(() => authorize(viewer, 'tenant-a', 'creator:write'), /lacks creator:write/);
assert.throws(() => authorize(analyst, 'tenant-b', 'creator:read'), /cross-tenant/);

// Runtime guards: TypeScript types do not validate untrusted JSON or database rows.
assert.throws(
  () => authorize({ ...analyst, role: 'toString' } as never, 'tenant-a', 'scan:run'),
  /role is invalid/,
);
assert.throws(
  () => authorize({ ...analyst, role: 'ROOT' } as never, 'tenant-a', 'scan:run'),
  /role is invalid/,
);
assert.throws(
  () => authorize({ ...analyst, active: undefined } as never, 'tenant-a', 'scan:run'),
  /inactive/,
);
assert.throws(
  () => authorize({ ...analyst, id: '   ' }, 'tenant-a', 'scan:run'),
  /identity is incomplete/,
);
assert.throws(
  () => authorize(analyst, '   ', 'scan:run'),
  /tenant scope is missing or invalid/,
);
assert.throws(
  () => authorize({ ...analyst, id: " user-1" }, "tenant-a", "scan:run"),
  /identity is incomplete/,
);
assert.equal(can(analyst, ''), false);
assert.throws(() => authorize(analyst, 'tenant-a', ''), /lacks/);

console.log('FORTRESS access-control tests: PASS');
