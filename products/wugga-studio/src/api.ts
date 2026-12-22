import { buildWuggaProductionPlan, validateWuggaEpisode, type WuggaEpisode } from './core';
import { getProject, listProjects, saveProject, type CreatorStorageEnv } from '../../izakhono-creator/src/project-store';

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
    const projects = await listProjects(env, 100);
    const episodes = projects.filter(project => project.id.startsWith('wugga-')).map(project => ({
      id: project.id,
      tenantId: (project.packageData as { tenantId?: string } | null)?.tenantId,
      brief: project.brief,
      episode: (project.packageData as { episode?: WuggaEpisode } | null)?.episode ?? null,
      updatedAt: project.updatedAt,
    }));
    return json({ episodes });
  }

  if (request.method === 'POST' && url.pathname === '/api/wugga/episodes') {
    const body = await request.json().catch(() => null) as { episode?: WuggaEpisode; tenantId?: string; ownerId?: string } | null;
    if (!body?.episode || typeof body.episode !== 'object') return json({ error: 'episode object is required.' }, 400);
    const issues = validateWuggaEpisode(body.episode);
    if (issues.some(issue => issue.severity === 'error')) return json({ error: 'Episode validation failed.', issues }, 422);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(body.episode.id)) return json({ error: 'Episode id must use only letters, numbers, dots, underscores or hyphens.' }, 400);
    if (!body.tenantId || !body.ownerId) return json({ error: 'FORTRESS tenant and owner context is required.' }, 403);
    const id = `wugga-${body.episode.id}`;
    const existing = await getProject(env, id);
    const existingPackage = existing?.packageData as { product?: string; tenantId?: string } | null;
    if (existing && (existingPackage?.product !== 'wugga-studio' || existingPackage.tenantId !== body.tenantId)) return json({ error: 'Episode id is already reserved and cannot be overwritten across tenants.' }, 409);
    const project = await saveProject(env, {
      id,
      brief: body.episode.logline,
      packageData: { product: 'wugga-studio', schema: 'izakhono.wugga.episode.v1', tenantId: body.tenantId, ownerId: body.ownerId, episode: body.episode },
    });
    return json({ status: 'saved', project, issues }, 201);
  }

  const match = url.pathname.match(/^\/api\/wugga\/episodes\/([^/]+)\/(plan)?$/);
  if (match) {
    const id = decodeURIComponent(match[1]);
    const project = await getProject(env, id.startsWith('wugga-') ? id : `wugga-${id}`);
    if (!project || !(project.packageData as { product?: string } | null)?.product || (project.packageData as { product: string }).product !== 'wugga-studio') return json({ error: 'Wugga episode not found.' }, 404);
    const episode = (project.packageData as { episode?: WuggaEpisode }).episode;
    if (!episode) return json({ error: 'Stored project has no Wugga episode.' }, 409);
    if (request.method === 'GET' && !match[2]) return json({ episode, issues: validateWuggaEpisode(episode) });
    if (request.method === 'POST' && match[2]) {
      const plan = buildWuggaProductionPlan(episode);
      return json({ status: 'planned', plan, note: 'Planning only: animation, voice, lip-sync and rendering workers must be separately configured and verified.' });
    }
  }
  return json({ error: 'Unsupported Wugga API route or method.' }, 404);
}
