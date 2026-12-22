import { buildWuggaProductionPlan, validateWuggaEpisode, type WuggaEpisode } from './core';
import { ensureSchema, getProject, listProjects, type CreatorStorageEnv } from '../../izakhono-creator/src/project-store';

type WuggaEnv = CreatorStorageEnv & { CREATOR_GENERATION_SECRET?: string };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});
const authorized = (request: Request, env: WuggaEnv) =>
  Boolean(env.CREATOR_GENERATION_SECRET) &&
  request.headers.get('x-creator-generation-secret') === env.CREATOR_GENERATION_SECRET;

/** Wugga episode API. Uses IZAKHONO Creator's canonical project store; no separate database. */
export async function handleWuggaApi(request: Request, env: WuggaEnv): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/wugga/')) return null;
  if (!authorized(request, env)) return json({ error: 'Wugga API requires configured server-side Creator authentication.' }, env.CREATOR_GENERATION_SECRET ? 401 : 503);
  if (!env.DB) return json({ error: 'IZAKHONO Creator database binding is not configured.' }, 503);

  if (request.method === 'GET' && url.pathname === '/api/wugga/episodes') {
    const tenantId = request.headers.get('x-fortress-tenant-id');
    const ownerId = request.headers.get('x-fortress-principal-id');
    if (!tenantId || !ownerId) return json({ error: 'Verified FORTRESS tenant and principal context is required.' }, 403);
    const projects = await listProjects(env, 100);
    const episodes = projects.filter(project => {
      if (!project.id.startsWith('wugga-')) return false;
      const stored = project.packageData as { product?: string; tenantId?: string; ownerId?: string } | null;
      return stored?.product === 'wugga-studio' && stored.tenantId === tenantId && stored.ownerId === ownerId;
    }).map(project => ({
      id: project.id,
      tenantId,
      brief: project.brief,
      episode: (project.packageData as { episode?: WuggaEpisode } | null)?.episode ?? null,
      updatedAt: project.updatedAt,
    }));
    return json({ episodes });
  }

  if (request.method === 'POST' && url.pathname === '/api/wugga/episodes') {
    const body = await request.json().catch(() => null) as { episode?: WuggaEpisode } | null;
    if (!body?.episode || typeof body.episode !== 'object') return json({ error: 'episode object is required.' }, 400);
    const issues = validateWuggaEpisode(body.episode);
    if (issues.some(issue => issue.severity === 'error')) return json({ error: 'Episode validation failed.', issues }, 422);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(body.episode.id)) return json({ error: 'Episode id must use only letters, numbers, dots, underscores or hyphens.' }, 400);
    const tenantId = request.headers.get('x-fortress-tenant-id');
    const ownerId = request.headers.get('x-fortress-principal-id');
    if (!tenantId || !ownerId) return json({ error: 'Verified FORTRESS tenant and principal context is required.' }, 403);
    const id = `wugga-${body.episode.id}`;
    const timestamp = new Date().toISOString();
    const packageData = { product: 'wugga-studio', schema: 'izakhono.wugga.episode.v1', tenantId, ownerId, episode: body.episode };
    await ensureSchema(env.DB);
    // Ownership is enforced in the same SQLite statement as the upsert. A
    // separate read-then-write check would allow concurrent cross-owner claims.
    const write = await env.DB.prepare(`INSERT INTO creator_projects (id,brief,package_json,created_at,updated_at)
      VALUES (?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET brief=excluded.brief,package_json=excluded.package_json,updated_at=excluded.updated_at
      WHERE json_extract(creator_projects.package_json,'$.product')='wugga-studio'
        AND json_extract(creator_projects.package_json,'$.tenantId')=?
        AND json_extract(creator_projects.package_json,'$.ownerId')=?`)
      .bind(id, body.episode.logline, JSON.stringify(packageData), timestamp, timestamp, tenantId, ownerId)
      .run() as { meta?: { changes?: number } };
    if (write.meta?.changes === 0) return json({ error: 'Episode id is already reserved and cannot be overwritten by another tenant or owner.' }, 409);
    const project = await getProject(env, id);
    if (!project) return json({ error: 'Episode save could not be verified.' }, 503);
    const saved = project.packageData as { product?: string; tenantId?: string; ownerId?: string } | null;
    if (saved?.product !== 'wugga-studio' || saved.tenantId !== tenantId || saved.ownerId !== ownerId) return json({ error: 'Episode ownership verification failed.' }, 409);
    return json({ status: 'saved', project, issues }, 201);
  }

  const match = url.pathname.match(/^\/api\/wugga\/episodes\/([^/]+)(?:\/(plan))?\/?$/);
  if (match) {
    const id = decodeURIComponent(match[1]);
    const project = await getProject(env, id.startsWith('wugga-') ? id : `wugga-${id}`);
    if (!project || !(project.packageData as { product?: string } | null)?.product || (project.packageData as { product: string }).product !== 'wugga-studio') return json({ error: 'Wugga episode not found.' }, 404);
    const storedPackage = project.packageData as { episode?: WuggaEpisode; tenantId?: string; ownerId?: string };
    const tenantId = request.headers.get('x-fortress-tenant-id');
    const ownerId = request.headers.get('x-fortress-principal-id');
    if (!tenantId || storedPackage.tenantId !== tenantId) return json({ error: 'FORTRESS tenant isolation denied access to this episode.' }, 404);
    if (!ownerId || storedPackage.ownerId !== ownerId) return json({ error: 'FORTRESS owner isolation denied access to this episode.' }, 404);
    const episode = storedPackage.episode;
    if (!episode) return json({ error: 'Stored project has no Wugga episode.' }, 409);
    if (request.method === 'GET' && !match[2]) return json({ episode, issues: validateWuggaEpisode(episode) });
    if (request.method === 'POST' && match[2]) {
      const plan = buildWuggaProductionPlan(episode);
      return json({ status: 'planned', plan, note: 'Planning only: animation, voice, lip-sync and rendering workers must be separately configured and verified.' });
    }
  }
  return json({ error: 'Unsupported Wugga API route or method.' }, 404);
}
