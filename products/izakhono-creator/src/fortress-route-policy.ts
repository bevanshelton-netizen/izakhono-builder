/**
 * Route-level FORTRESS policy for the Creator Worker.
 *
 * This module is a fail-closed route contract. It classifies routes and their
 * authorization requirements; the Worker gateway must enforce the returned
 * policy and resolve every resource scope before dispatch.
 */
export type CreatorPermission =
  | 'creator:read'
  | 'creator:write'
  | 'creator:approve'
  | 'creator:generate'
  | 'creator:publish';

export type CreatorResourceScope =
  | 'none'
  | 'tenant-list'
  | 'create-project'
  | 'project-id'
  | 'asset-id'
  | 'job-id'
  | 'render-id'
  | 'episode-id';

export type CreatorRoutePolicy =
  | { kind: 'public'; reason: 'health' | 'planning-only' }
  | { kind: 'identity-service' }
  | { kind: 'session'; permission: CreatorPermission; scope: CreatorResourceScope }
  | { kind: 'trusted-worker'; scope: 'render-id' }
  | { kind: 'deny'; reason: string };

const deny = (reason: string): CreatorRoutePolicy => ({ kind: 'deny', reason });
const session = (permission: CreatorPermission, scope: CreatorResourceScope): CreatorRoutePolicy =>
  ({ kind: 'session', permission, scope });

/** Exact path/method classification. Unknown routes and method combinations deny by default. */
export function resolveCreatorRoutePolicy(method: string, pathname: string): CreatorRoutePolicy {
  const verb = method.toUpperCase();

  if (pathname === '/health' && verb === 'GET') return { kind: 'public', reason: 'health' };
  if (pathname.startsWith('/api/fortress/')) return { kind: 'identity-service' };

  // These endpoints must remain planning-only: no tenant data, provider calls,
  // storage writes, job creation, or publication may be reachable from them.
  if ((pathname === '/api/plan' || pathname === '/api/production-package') && verb === 'POST') {
    return { kind: 'public', reason: 'planning-only' };
  }

  if (pathname === '/api/cinematic/session' && verb === 'GET') return session('creator:read', 'none');
  if (pathname === '/api/cinematic/projects') {
    if (verb === 'GET') return session('creator:read', 'tenant-list');
    if (verb === 'POST') return session('creator:write', 'create-project');
    return deny('method-not-allowed');
  }
  let match = pathname.match(/^\/api\/cinematic\/projects\/([^/]+)$/);
  if (match) {
    if (verb === 'GET') return session('creator:read', 'project-id');
    if (verb === 'PATCH') return session('creator:write', 'project-id');
    return deny('method-not-allowed');
  }
  match = pathname.match(/^\/api\/cinematic\/projects\/([^/]+)\/approvals\/([^/]+)$/);
  if (match) return verb === 'POST' ? session('creator:approve', 'project-id') : deny('method-not-allowed');
  match = pathname.match(/^\/api\/cinematic\/projects\/([^/]+)\/tasks\/([^/]+)\/submit$/);
  if (match) return verb === 'POST' ? session('creator:generate', 'project-id') : deny('method-not-allowed');
  match = pathname.match(/^\/api\/cinematic\/projects\/([^/]+)\/tasks\/([^/]+)\/status$/);
  if (match) return verb === 'GET' ? session('creator:read', 'project-id') : deny('method-not-allowed');
  match = pathname.match(/^\/api\/cinematic\/projects\/([^/]+)\/tasks\/([^/]+)$/);
  if (match) return verb === 'PATCH' ? session('creator:write', 'project-id') : deny('method-not-allowed');

  if (pathname === '/api/wugga/episodes') {
    if (verb === 'GET') return session('creator:read', 'tenant-list');
    if (verb === 'POST') return session('creator:write', 'create-project');
    return deny('method-not-allowed');
  }
  match = pathname.match(/^\\/api\\/wugga\\/episodes\\/([^/]+)$/);
  if (match) return verb === 'GET' ? session('creator:read', 'episode-id') : deny('method-not-allowed');
  match = pathname.match(/^\\/api\\/wugga\\/episodes\\/([^/]+)\\/plan$/);
  if (match) return verb === 'POST' ? session('creator:read', 'episode-id') : deny('method-not-allowed');

  if (pathname === '/api/projects') {
    if (verb === 'GET') return session('creator:read', 'tenant-list');
    if (verb === 'POST') return session('creator:write', 'create-project');
    return deny('method-not-allowed');
  }
  match = pathname.match(/^\\/api\\/projects\\/([^/]+)\\/(assets|renders)$/);
  if (match) {
    if (verb === 'GET') return session('creator:read', 'project-id');
    if (match[2] === 'renders' && verb === 'POST') return session('creator:generate', 'project-id');
    return deny('method-not-allowed');
  }
  match = pathname.match(/^\\/api\\/projects\\/([^/]+)$/);
  if (match) return verb === 'GET' ? session('creator:read', 'project-id') : deny('method-not-allowed');
  match = pathname.match(/^\\/api\\/projects\\/([^/]+)\\/(master|master-factory)$/);
  if (match) return verb === 'POST' ? session('creator:generate', 'project-id') : deny('method-not-allowed');
  match = pathname.match(/^\/api\/projects\/([^/]+)\/(renders|master|master-factory)$/);
  if (match) {
    if (verb === 'POST') return session('creator:generate', 'project-id');
    return deny('method-not-allowed');
  }

  match = pathname.match(/^\/api\/assets\/([^/]+)\/content$/);
  if (match) {
    if (verb === 'GET') return session('creator:read', 'asset-id');
    if (verb === 'PUT') return session('creator:write', 'asset-id');
    return deny('method-not-allowed');
  }
  match = pathname.match(/^\/api\/assets\/([^/]+)\/select$/);
  if (match) return verb === 'POST' ? session('creator:write', 'asset-id') : deny('method-not-allowed');
  match = pathname.match(/^\/api\/assets\/([^/]+)\/regenerate$/);
  if (match) return verb === 'POST' ? session('creator:generate', 'asset-id') : deny('method-not-allowed');

  match = pathname.match(/^\/api\/jobs\/([^/]+)\/([^/]+)$/);
  if (match) return verb === 'GET' ? session('creator:read', 'job-id') : deny('method-not-allowed');
  match = pathname.match(/^\/api\/renders\/([^/]+)$/);
  if (match) return verb === 'GET' ? session('creator:read', 'render-id') : deny('method-not-allowed');
  match = pathname.match(/^\/api\/renders\/([^/]+)\/complete$/);
  if (match) return verb === 'POST' ? { kind: 'trusted-worker', scope: 'render-id' } : deny('method-not-allowed');

  if (pathname === '/api/generate') return verb === 'POST' ? session('creator:generate', 'project-id') : deny('method-not-allowed');
  if (pathname === '/api/providers' || pathname === '/api/skills' || pathname.startsWith('/api/skills/')) {
    return verb === 'GET' ? session('creator:read', 'none') : deny('method-not-allowed');
  }

  if (pathname.startsWith('/api/')) return deny('unclassified-api-route');
  return deny('not-a-creator-api-route');
}
