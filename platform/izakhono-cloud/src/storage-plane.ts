export type StorageClass = 'standard' | 'ssd' | 'archive';
export type VolumeState = 'provisioning' | 'available' | 'deleting' | 'deleted' | 'error';
export type SnapshotState = 'creating' | 'available' | 'deleting' | 'deleted' | 'error';
export interface StorageQuota { maxVolumeCount: number; maxTotalGb: number; allowedClasses: StorageClass[]; }
export interface VolumeRequest { organizationId: string; projectId: string; name: string; sizeGb: number; storageClass: StorageClass; encrypted: boolean; }
export interface VirtualVolume extends VolumeRequest { id: string; state: VolumeState; backendVolumeId: string; createdAt: string; updatedAt: string; }
export interface SnapshotRecord { id: string; organizationId: string; projectId: string; volumeId: string; sizeGb: number; state: SnapshotState; backendSnapshotId: string; checksum: string; createdAt: string; }
export interface StorageBackend {
  createVolume(input: { volumeId: string; sizeGb: number; storageClass: StorageClass; encrypted: boolean }): Promise<{ backendVolumeId: string }>;
  createSnapshot(input: { volumeId: string; backendVolumeId: string }): Promise<{ backendSnapshotId: string; checksum: string }>;
  restoreSnapshot(input: { backendSnapshotId: string; targetBackendVolumeId: string }): Promise<void>;
  deleteSnapshot(backendSnapshotId: string): Promise<void>;
  deleteVolume(backendVolumeId: string): Promise<void>;
}
export class StoragePlaneError extends Error {
  constructor(readonly code: 'invalid_request' | 'quota_exceeded' | 'volume_not_found' | 'snapshot_not_found' | 'invalid_transition' | 'backend_failure', message: string) { super(message); this.name = 'StoragePlaneError'; }
}
const cloneVolume = (v: VirtualVolume): VirtualVolume => ({ ...v });
const cloneSnapshot = (s: SnapshotRecord): SnapshotRecord => ({ ...s });
export class VirtualStoragePlane {
  private volumes = new Map<string, VirtualVolume>();
  private snapshots = new Map<string, SnapshotRecord>();
  constructor(
    private readonly backend: StorageBackend,
    private readonly quotaFor: (organizationId: string, projectId: string) => StorageQuota,
    private readonly id: () => string = () => crypto.randomUUID(),
    private readonly now: () => Date = () => new Date()
  ) {}
  listVolumes(organizationId: string, projectId: string): VirtualVolume[] {
    return [...this.volumes.values()].filter(v => v.organizationId === organizationId && v.projectId === projectId && v.state !== 'deleted').map(cloneVolume);
  }
  async createVolume(input: VolumeRequest): Promise<VirtualVolume> {
    if (!input.organizationId || !input.projectId || !input.name.trim() || !Number.isSafeInteger(input.sizeGb) || input.sizeGb < 1 || !['standard','ssd','archive'].includes(input.storageClass) || typeof input.encrypted !== 'boolean') throw new StoragePlaneError('invalid_request', 'Volume identity, positive whole-GB size, class and encryption choice are required');
    const quota = this.quotaFor(input.organizationId, input.projectId);
    const current = this.listVolumes(input.organizationId, input.projectId);
    if (!quota.allowedClasses.includes(input.storageClass) || current.length + 1 > quota.maxVolumeCount || current.reduce((n,v) => n + v.sizeGb, 0) + input.sizeGb > quota.maxTotalGb) throw new StoragePlaneError('quota_exceeded', 'Storage class or project volume quota would be exceeded');
    const id = this.id(), timestamp = this.now().toISOString();
    const pending: VirtualVolume = { ...input, name: input.name.trim(), id, state: 'provisioning', backendVolumeId: '', createdAt: timestamp, updatedAt: timestamp };
    this.volumes.set(id, pending);
    try {
      const result = await this.backend.createVolume({ volumeId: id, sizeGb: input.sizeGb, storageClass: input.storageClass, encrypted: input.encrypted });
      const ready: VirtualVolume = { ...pending, backendVolumeId: result.backendVolumeId, state: 'available', updatedAt: this.now().toISOString() };
      this.volumes.set(id, ready); return cloneVolume(ready);
    } catch {
      this.volumes.set(id, { ...pending, state: 'error', updatedAt: this.now().toISOString() });
      throw new StoragePlaneError('backend_failure', 'Storage backend could not provision the volume');
    }
  }
  async createSnapshot(organizationId: string, projectId: string, volumeId: string): Promise<SnapshotRecord> {
    const volume = this.volumes.get(volumeId);
    if (!volume || volume.organizationId !== organizationId || volume.projectId !== projectId || volume.state !== 'available') throw new StoragePlaneError('volume_not_found', 'Available volume not found in the caller project scope');
    const id = this.id();
    const pending: SnapshotRecord = { id, organizationId, projectId, volumeId, sizeGb: volume.sizeGb, state: 'creating', backendSnapshotId: '', checksum: '', createdAt: this.now().toISOString() };
    this.snapshots.set(id, pending);
    try {
      const result = await this.backend.createSnapshot({ volumeId, backendVolumeId: volume.backendVolumeId });
      if (!/^sha256:[a-f0-9]{64}$/.test(result.checksum)) throw new Error('Backend snapshot checksum missing or invalid');
      const ready = { ...pending, backendSnapshotId: result.backendSnapshotId, checksum: result.checksum, state: 'available' as const };
      this.snapshots.set(id, ready); return cloneSnapshot(ready);
    } catch {
      this.snapshots.set(id, { ...pending, state: 'error' });
      throw new StoragePlaneError('backend_failure', 'Snapshot creation failed or returned invalid integrity metadata');
    }
  }
  async restoreSnapshot(organizationId: string, projectId: string, snapshotId: string, targetVolumeId: string): Promise<void> {
    const snapshot = this.snapshots.get(snapshotId), target = this.volumes.get(targetVolumeId);
    if (!snapshot || snapshot.organizationId !== organizationId || snapshot.projectId !== projectId || snapshot.state !== 'available') throw new StoragePlaneError('snapshot_not_found', 'Available snapshot not found in the caller project scope');
    if (!target || target.organizationId !== organizationId || target.projectId !== projectId || target.state !== 'available') throw new StoragePlaneError('volume_not_found', 'Available target volume not found in the caller project scope');
    if (target.sizeGb < snapshot.sizeGb) throw new StoragePlaneError('invalid_request', 'Restore target cannot be smaller than the source snapshot');
    try { await this.backend.restoreSnapshot({ backendSnapshotId: snapshot.backendSnapshotId, targetBackendVolumeId: target.backendVolumeId }); }
    catch { throw new StoragePlaneError('backend_failure', 'Snapshot restore failed'); }
  }
  async deleteSnapshot(organizationId: string, projectId: string, snapshotId: string): Promise<boolean> {
    const snapshot = this.snapshots.get(snapshotId);
    if (!snapshot || snapshot.organizationId !== organizationId || snapshot.projectId !== projectId) throw new StoragePlaneError('snapshot_not_found', 'Snapshot not found in the caller project scope');
    if (snapshot.state === 'deleted') return false;
    if (snapshot.state !== 'available') throw new StoragePlaneError('invalid_transition', 'Only available snapshots can be deleted');
    this.snapshots.set(snapshotId, { ...snapshot, state: 'deleting' });
    try { await this.backend.deleteSnapshot(snapshot.backendSnapshotId); this.snapshots.set(snapshotId, { ...snapshot, state: 'deleted' }); return true; }
    catch { this.snapshots.set(snapshotId, snapshot); throw new StoragePlaneError('backend_failure', 'Snapshot deletion failed'); }
  }
  async deleteVolume(organizationId: string, projectId: string, volumeId: string): Promise<boolean> {
    const volume = this.volumes.get(volumeId);
    if (!volume || volume.organizationId !== organizationId || volume.projectId !== projectId) throw new StoragePlaneError('volume_not_found', 'Volume not found in the caller project scope');
    if (volume.state === 'deleted') return false;
    if (volume.state !== 'available') throw new StoragePlaneError('invalid_transition', 'Only available volumes can be deleted');
    this.volumes.set(volumeId, { ...volume, state: 'deleting' });
    try { await this.backend.deleteVolume(volume.backendVolumeId); this.volumes.set(volumeId, { ...volume, state: 'deleted', updatedAt: this.now().toISOString() }); return true; }
    catch { this.volumes.set(volumeId, volume); throw new StoragePlaneError('backend_failure', 'Volume deletion failed'); }
  }
}
