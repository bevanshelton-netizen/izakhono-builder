/** IZAKHONO Repository Fabric v1 — storage and metadata contracts.
 * This module defines interfaces only. It does not claim a live Git server.
 */

export type RepositoryVisibility = 'private' | 'internal' | 'public';
export type RepositoryObjectKind = 'blob' | 'tree' | 'commit' | 'tag' | 'pack' | 'lfs' | 'artifact';
export type StorageHealth = 'healthy' | 'degraded' | 'full' | 'unavailable';

export interface RepositoryIdentity {
  /** Stable tenant-scoped ID; slug is a mutable alias. */
  repositoryId: string;
  tenantId: string;
  slug: string;
  visibility: RepositoryVisibility;
  createdAt: string;
}

export interface RepositoryRef {
  repositoryId: string;
  name: string; // refs/heads/main, refs/tags/v1.0.0
  objectId: string;
  updatedAt: string;
  version: number;
}

export interface ImmutableObjectDescriptor {
  repositoryId: string;
  kind: RepositoryObjectKind;
  objectId: string;
  byteLength: number;
  sha256: string;
  storageKey: string;
  verified: boolean;
}

export interface CapacitySnapshot {
  backendId: string;
  health: StorageHealth;
  /** Unknown means the backend does not report a reliable capacity estimate. */
  availableBytes: number | null;
  usedBytes: number | null;
  replicationLagSeconds: number | null;
  observedAt: string;
}

export interface ObjectWriteResult {
  objectId: string;
  sha256: string;
  byteLength: number;
  durable: boolean;
  replicasVerified: number;
}

export interface ObjectStore {
  putImmutable(key: string, bytes: Uint8Array, expectedSha256: string): Promise<ObjectWriteResult>;
  get(key: string): Promise<Uint8Array>;
  has(key: string): Promise<boolean>;
  deleteAfterGracePeriod(key: string, notBefore: string): Promise<void>;
  capacity(): Promise<CapacitySnapshot>;
}

export interface RepositoryMetadataStore {
  createRepository(identity: RepositoryIdentity): Promise<void>;
  getRepository(tenantId: string, repositoryId: string): Promise<RepositoryIdentity | null>;
  listRepositories(tenantId: string, cursor?: string): Promise<{ items: RepositoryIdentity[]; nextCursor: string | null }>;
  getRef(repositoryId: string, refName: string): Promise<RepositoryRef | null>;
  /** Compare-and-swap: expectedObjectId=null means the ref must not yet exist. */
  updateRef(repositoryId: string, refName: string, expectedObjectId: string | null, nextObjectId: string): Promise<RepositoryRef>;
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const REF_COMPONENT = /^[A-Za-z0-9._-]+$/;

export function validateRepositorySlug(value: string): string {
  const slug = String(value || '').trim().toLowerCase();
  if (!SLUG.test(slug) || slug.includes('..') || slug.endsWith('.git')) {
    throw new Error('Repository slug is invalid.');
  }
  return slug;
}

export function validateGitRefName(value: string): string {
  const name = String(value || '');
  if (!name.startsWith('refs/') || name.length > 1024 || name.endsWith('/') ||
      name.includes('..') || name.includes('//') || name.includes('@{') ||
      /[\\~^:?*\[\s\x00-\x1f\x7f]/.test(name)) {
    throw new Error('Git ref name is invalid.');
  }
  const parts = name.split('/');
  if (parts.some(part => !part || part.startsWith('.') || part.endsWith('.lock') || !REF_COMPONENT.test(part))) {
    throw new Error('Git ref name contains an invalid component.');
  }
  return name;
}

export function contentAddressedKey(tenantId: string, repositoryId: string, kind: RepositoryObjectKind, sha256: string): string {
  if (!tenantId.trim() || !repositoryId.trim()) throw new Error('Tenant and repository IDs are required.');
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('Expected a lowercase SHA-256 digest.');
  return `tenants/${tenantId}/repositories/${repositoryId}/objects/${kind}/sha256/${sha256.slice(0, 2)}/${sha256}`;
}

export function canAcceptObject(snapshot: CapacitySnapshot, incomingBytes: number): { accepted: boolean; reason?: string } {
  if (!Number.isSafeInteger(incomingBytes) || incomingBytes < 0) return { accepted: false, reason: 'Invalid object size.' };
  if (snapshot.health === 'unavailable') return { accepted: false, reason: 'Storage backend unavailable.' };
  if (snapshot.health === 'full' || (snapshot.availableBytes !== null && snapshot.availableBytes < incomingBytes)) {
    return { accepted: false, reason: 'Storage capacity pressure: provision or select another approved storage pool.' };
  }
  return { accepted: true };
}
