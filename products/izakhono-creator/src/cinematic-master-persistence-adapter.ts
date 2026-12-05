import type { CinematicProduction } from './cinematic-production-graph';
import type { GraphMasterRenderProfile } from './cinematic-master-graph-adapter';
import {
  executeProductionMasterRender,
  type MasterAssetStore,
  type MasterRenderRuntime,
  type ProductionMasterRenderRequest,
  type ProductionMasterRenderResult,
} from './cinematic-master-render-worker';
import { getProject, saveProjectIfUnchanged, type CreatorStorageEnv } from './project-store';
import type { PrivateObjectStore } from './private-object-store';

export type ReconciliableMasterAssetStore = MasterAssetStore & {
  delete(key: string): Promise<void>;
};

/**
 * Executes a master render against the latest canonical Creator graph and
 * persists the resulting master asset/task with optimistic concurrency.
 * If graph persistence loses a race, the uncommitted private object is removed.
 */
export async function executeAndPersistProductionMaster(
  env: CreatorStorageEnv,
  projectId: string,
  expectedUpdatedAt: string,
  request: ProductionMasterRenderRequest,
  profile: GraphMasterRenderProfile,
  runtime: MasterRenderRuntime,
  store: ReconciliableMasterAssetStore,
  now: () => string = () => new Date().toISOString(),
): Promise<{ result: ProductionMasterRenderResult; projectUpdatedAt: string }> {
  if (!env.DB) throw new Error('Creator D1 storage is required for master graph persistence.');
  if (!projectId.trim() || !expectedUpdatedAt.trim() || !Number.isFinite(Date.parse(expectedUpdatedAt))) {
    throw new Error('Project ID and expected update timestamp are required.');
  }
  const project = await getProject(env, projectId);
  if (!project) throw new Error('Canonical Creator project was not found.');
  if (project.updatedAt !== expectedUpdatedAt) throw new Error('Project changed before master rendering began; reload and retry.');
  if (!project.packageData || typeof project.packageData !== 'object' || Array.isArray(project.packageData)) {
    throw new Error('Creator project has no canonical package data.');
  }
  const packageData = project.packageData as Record<string, unknown>;
  const graph = packageData.cinematicProduction;
  if (!graph || typeof graph !== 'object' || Array.isArray(graph)) {
    throw new Error('Creator project has no canonical cinematic production graph.');
  }
  const production = graph as CinematicProduction;
  const result = await executeProductionMasterRender(production, request, profile, runtime, store, now);
  let committed = false;
  try {
    committed = await saveProjectIfUnchanged(env, {
      id: project.id,
      brief: result.production.brief,
      packageData: { ...packageData, cinematicProduction: result.production },
    }, project.updatedAt);
  } catch (error) {
    try { await store.delete(result.asset.storageKey!); }
    catch { throw new Error('Master graph persistence failed and private-object cleanup failed; operator reconciliation is required.'); }
    throw error;
  }
  if (!committed) {
    try { await store.delete(result.asset.storageKey!); }
    catch { throw new Error('Master graph version conflict and private-object cleanup failed; operator reconciliation is required.'); }
    throw new Error('Project changed during master rendering; uncommitted master object was removed. Reload and retry.');
  }
  const saved = await getProject(env, projectId);
  if (!saved) throw new Error('Master was committed but canonical project could not be re-read; operator reconciliation is required.');
  return { result, projectUpdatedAt: saved.updatedAt };
}

/** Adapt Creator's existing private object store to the master worker byte port. */
export function createMasterAssetStoreAdapter(store: PrivateObjectStore): ReconciliableMasterAssetStore {
  return {
    async get(key) {
      const object = await store.get(key);
      return object?.bytes ?? null;
    },
    put(key, bytes, metadata) {
      return store.put(key, bytes, metadata);
    },
    delete(key) {
      return store.delete(key);
    },
  };
}
