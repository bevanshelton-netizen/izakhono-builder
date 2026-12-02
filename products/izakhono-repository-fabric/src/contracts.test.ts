import { strict as assert } from 'node:assert';
import {
  canAcceptObject,
  contentAddressedKey,
  validateGitRefName,
  validateRepositorySlug,
} from './contracts';

assert.equal(validateRepositorySlug('Izakhono-Code'), 'izakhono-code');
assert.throws(() => validateRepositorySlug('../bad'));
assert.equal(validateGitRefName('refs/heads/main'), 'refs/heads/main');
assert.throws(() => validateGitRefName('refs/heads/../main'));
assert.match(
  contentAddressedKey('tenant-a', 'repo-a', 'blob', 'a'.repeat(64)),
  /sha256\/aa\//,
);

const healthy = {
  backendId: 'owned-pool-1',
  health: 'healthy' as const,
  availableBytes: null,
  usedBytes: null,
  replicationLagSeconds: 0,
  observedAt: new Date(0).toISOString(),
};
assert.deepEqual(canAcceptObject(healthy, 1024), { accepted: true });
assert.equal(canAcceptObject({ ...healthy, health: 'full' }, 1).accepted, false);
assert.equal(canAcceptObject({ ...healthy, health: 'unavailable' }, 1).accepted, false);
console.log('Repository Fabric contract checks passed.');
