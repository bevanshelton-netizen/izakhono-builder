import assert from 'node:assert/strict';
import { StoragePlaneError, VirtualStoragePlane, type StorageBackend } from './storage-plane.js';
async function main(): Promise<void> {
  let sequence = 0; const calls: string[] = [];
  const backend: StorageBackend = {
    createVolume: async input => { calls.push('create:' + input.volumeId); return { backendVolumeId: 'disk-' + input.volumeId }; },
    createSnapshot: async input => { calls.push('snapshot:' + input.volumeId); return { backendSnapshotId: 'snap-' + input.volumeId, checksum: 'sha256:' + 'a'.repeat(64) }; },
    restoreSnapshot: async input => { calls.push('restore:' + input.targetBackendVolumeId); },
    deleteSnapshot: async id => { calls.push('delete-snapshot:' + id); },
    deleteVolume: async id => { calls.push('delete-volume:' + id); }
  };
  const plane = new VirtualStoragePlane(backend, () => ({ maxVolumeCount: 3, maxTotalGb: 100, allowedClasses: ['standard','ssd'] }), () => 'id-' + (++sequence), () => new Date('2026-12-05T00:00:00Z'));
  const source = await plane.createVolume({ organizationId: 'org', projectId: 'p1', name: 'database-primary', sizeGb: 20, storageClass: 'ssd', encrypted: true });
  const target = await plane.createVolume({ organizationId: 'org', projectId: 'p1', name: 'restore-target', sizeGb: 25, storageClass: 'standard', encrypted: true });
  assert.equal(source.state, 'available'); assert.equal(source.encrypted, true);
  const snapshot = await plane.createSnapshot('org', 'p1', source.id);
  assert.equal(snapshot.state, 'available'); assert.match(snapshot.checksum, /^sha256:/);
  await plane.restoreSnapshot('org', 'p1', snapshot.id, target.id);
  await assert.rejects(() => plane.restoreSnapshot('org', 'p2', snapshot.id, target.id), (e: unknown) => e instanceof StoragePlaneError && e.code === 'snapshot_not_found');
  await assert.rejects(() => plane.createVolume({ organizationId: 'org', projectId: 'p1', name: 'too-large', sizeGb: 60, storageClass: 'ssd', encrypted: true }), (e: unknown) => e instanceof StoragePlaneError && e.code === 'quota_exceeded');
  assert.equal(await plane.deleteSnapshot('org', 'p1', snapshot.id), true);
  assert.equal(await plane.deleteSnapshot('org', 'p1', snapshot.id), false);
  assert.equal(await plane.deleteVolume('org', 'p1', source.id), true);
  assert.equal(plane.listVolumes('org', 'p1').length, 1);
  assert.ok(calls.includes('restore:disk-' + target.id));
  console.log('IZAKHONO software-defined storage tests passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
