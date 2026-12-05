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

export type MasterRenderHttpDependencies = {
  authenticate(request: Request): Promise<boolean>;
  runtime: MasterRenderRuntime;
  store: ReconciliableMasterAssetStore;
  workerIdentity: string;
  now?: () => string;
};

const masterJson = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

/** Internal Node-hosted render endpoint. No filesystem path or object key is caller-controlled. */
export async function handleProductionMasterRenderRequest(
  request: Request,
  env: CreatorStorageEnv,
  dependencies: MasterRenderHttpDependencies,
): Promise<Response | null> {
  const pathname = new URL(request.url).pathname;
  const routePrefix = '/internal/creator/projects/';
  const routeSuffix = '/master-render';
  if (!pathname.startsWith(routePrefix) || !pathname.endsWith(routeSuffix)) return null;
  const rawProjectId = pathname.slice(routePrefix.length, -routeSuffix.length);
  if (!rawProjectId || rawProjectId.includes('/')) return null;
  if (request.method !== 'POST') return masterJson({ error: 'POST is required.' }, 405);
  let authenticated = false;
  try { authenticated = await dependencies.authenticate(request); }
  catch { return masterJson({ error: 'Worker authentication could not be verified.' }, 503); }
  if (!authenticated) return masterJson({ error: 'Worker authentication required.' }, 401);
  if (!dependencies.workerIdentity.trim()) return masterJson({ error: 'A configured worker identity is required.' }, 503);
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (!Number.isSafeInteger(declaredLength) || declaredLength < 1 || declaredLength > 16_384) {
    return masterJson({ error: 'Master render request must be between 1 byte and 16 KB.' }, 413);
  }
  if (!request.body) return masterJson({ error: 'A JSON request body is required.' }, 400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bodyBytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bodyBytes += part.value.byteLength;
      if (bodyBytes > 16_384) {
        await reader.cancel();
        return masterJson({ error: 'Master render request exceeds the 16 KB limit.' }, 413);
      }
      chunks.push(part.value);
    }
  } catch {
    return masterJson({ error: 'Could not read the master render request.' }, 400);
  }
  const raw = new Uint8Array(bodyBytes);
  let offset = 0;
  for (const chunk of chunks) { raw.set(chunk, offset); offset += chunk.byteLength; }
  const body = (() => { try { return JSON.parse(new TextDecoder().decode(raw)) as {
    expectedUpdatedAt?: unknown; renderTaskId?: unknown; masterAssetId?: unknown; profile?: unknown;
  }; } catch { return null; } })();
  if (!body || typeof body.expectedUpdatedAt !== 'string' || typeof body.renderTaskId !== 'string'
    || typeof body.masterAssetId !== 'string' || !body.profile || typeof body.profile !== 'object') {
    return masterJson({ error: 'expectedUpdatedAt, renderTaskId, masterAssetId and profile are required.' }, 400);
  }
  let projectId: string;
  try { projectId = decodeURIComponent(rawProjectId); }
  catch { return masterJson({ error: 'Invalid project identifier encoding.' }, 400); }
  if (!projectId.trim() || projectId.length > 160) return masterJson({ error: 'Invalid project identifier.' }, 400);
  try {
    const result = await executeAndPersistProductionMaster(
      env,
      projectId,
      body.expectedUpdatedAt,
      {
        renderTaskId: body.renderTaskId,
        masterAssetId: body.masterAssetId,
        recordedBy: dependencies.workerIdentity,
      },
      body.profile as GraphMasterRenderProfile,
      dependencies.runtime,
      dependencies.store,
      dependencies.now,
    );
    return masterJson({
      status: 'completed',
      projectId,
      projectUpdatedAt: result.projectUpdatedAt,
      asset: result.result.asset,
      contentHash: result.result.contentHash,
      byteLength: result.result.byteLength,
      machineChecks: result.result.machineChecks,
      plan: result.result.plan,
    }, 201);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Master render failed.';
    const status = /changed|conflict|reload/i.test(message) ? 409 : /D1 storage|not found|no canonical/i.test(message) ? 503 : 422;
    return masterJson({ error: message }, status);
  }
}


/**
 * Node-hosted persistence path for deployments that reach Creator through its
 * authenticated API instead of holding a direct D1 binding. The API PATCH uses
 * expectedUpdatedAt compare-and-swap, and a failed commit removes the private
 * master object before returning.
 */
export async function executeAndPersistProductionMasterViaApi(
  apiBaseUrl: string,
  projectId: string,
  expectedUpdatedAt: string,
  request: ProductionMasterRenderRequest,
  profile: GraphMasterRenderProfile,
  runtime: MasterRenderRuntime,
  store: ReconciliableMasterAssetStore,
  serviceSecret: string,
  fetcher: typeof fetch = fetch,
  now: () => string = () => new Date().toISOString(),
): Promise<{ result: ProductionMasterRenderResult; projectUpdatedAt: string }> {
  if (!serviceSecret.trim()) throw new Error('Creator service credential is required for master persistence.');
  const base = new URL(apiBaseUrl);
  if (base.protocol !== 'https:' && base.hostname !== 'localhost' && base.hostname !== '127.0.0.1') {
    throw new Error('Creator API persistence requires HTTPS outside localhost.');
  }
  if (!projectId.trim() || !expectedUpdatedAt.trim() || !Number.isFinite(Date.parse(expectedUpdatedAt))) {
    throw new Error('Project ID and valid expected update timestamp are required.');
  }
  const projectUrl = new URL('/api/cinematic/projects/' + encodeURIComponent(projectId), base);
  const headers = { 'content-type': 'application/json', 'x-creator-generation-secret': serviceSecret };
  const currentResponse = await fetcher(projectUrl, { method: 'GET', headers });
  if (!currentResponse.ok) throw new Error('Creator API project read failed with HTTP ' + currentResponse.status + '.');
  const currentPayload = await currentResponse.json() as {
    project?: { id?: string; updatedAt?: string };
    production?: CinematicProduction;
  };
  if (currentPayload.project?.id !== projectId || !currentPayload.production
    || currentPayload.project.updatedAt !== expectedUpdatedAt) {
    throw new Error('Creator API returned a missing, mismatched or changed canonical project.');
  }
  const result = await executeProductionMasterRender(
    currentPayload.production, request, profile, runtime, store, now,
  );
  const patchResponse = await fetcher(projectUrl, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ production: result.production, expectedUpdatedAt }),
  });
  if (!patchResponse.ok) {
    try { await store.delete(result.asset.storageKey!); }
    catch { throw new Error('Creator API rejected master persistence and private-object cleanup failed; operator reconciliation is required.'); }
    throw new Error('Creator API rejected master graph persistence with HTTP ' + patchResponse.status + '.');
  }
  const savedResponse = await fetcher(projectUrl, { method: 'GET', headers });
  if (!savedResponse.ok) throw new Error('Master graph was committed but the canonical project could not be re-read.');
  const savedPayload = await savedResponse.json() as { project?: { updatedAt?: string } };
  if (!savedPayload.project?.updatedAt) throw new Error('Master graph was committed but the project version token is missing.');
  return { result, projectUpdatedAt: savedPayload.project.updatedAt };
}
