/**
 * Fail-closed route classification for Creator's future unified FORTRESS boundary.
 * This module does not authenticate requests or resolve resource ownership.
 * The Worker must enforce every returned policy before dispatch.
 */
export type CreatorPermission = 'creator:read' | 'creator:write' | 'creator:approve' | 'creator:generate' | 'creator:publish';
export type CreatorResourceScope = 'none' | 'tenant-list' | 'create-project' | 'project-id' | 'asset-id' | 'job-id' | 'render-id' | 'episode-id';
export type CreatorRoutePolicy =
  | { kind: 'public'; reason: 'health' | 'planning-only' }
  | { kind: 'identity-service' }
  | { kind: 'session'; permission: CreatorPermission; scope: CreatorResourceScope }
  | { kind: 'trusted-worker'; scope: 'render-id' }
  | { kind: 'deny'; reason: string };

const deny = (reason: string): CreatorRoutePolicy => ({ kind: 'deny', reason });
const session = (permission: CreatorPermission, scope: CreatorResourceScope): CreatorRoutePolicy => ({ kind: 'session', permission, scope });

/** Exact method/path policy. Unknown API paths and method combinations deny by default. */
export function resolveCreatorRoutePolicy(method: string, pathname: string): CreatorRoutePolicy {
  const verb = method.toUpperCase();
  if (pathname === '/health' && verb === 'GET') return { kind: 'public', reason: 'health' };
  if (pathname.startsWith('/api/fortress/')) return { kind: 'identity-service' };

  // Planning endpoints are public only while kept strictly free of tenant data,
  // storage mutation, provider calls, queueing, generation and publication.
  if ((pathname === '/api/plan' || pathname === '/api/production-package') && verb === 'POST') {
    return { kind: 'public', reason: 'planning-only' };
  }

  if (pathname === '/api/cinematic/session') return verb === 'GET' ? session('creator:read', 'none') : deny('method-not-allowed');
  if (pathname === '/api/cinematic/projects') {
    if (verb === 'GET') return session('creator:read', 'tenant-list');
    if (verb === 'POST') return session('creator:write', 'create-project');
    return deny('method-not-allowed');
  }
  if (/^\/api\/cinematic\/projects\/[^/]+\/approvals\/[^/]+$/.test(pathname))
    return verb === 'POST' ? session('creator:approve', 'project-id') : deny('method-not-allowed');
  if (/^\/api\/cinematic\/projects\/[^/]+\/tasks\/[^/]+\/submit$/.test(pathname))
    return verb === 'POST' ? session('creator:generate', 'project-id') : deny('method-not-allowed');
  if (/^\/api\/cinematic\/projects\/[^/]+\/tasks\/[^/]+\/status$/.test(pathname))
    return verb === 'GET' ? session('creator:read', 'project-id') : deny('method-not-allowed');
  if (/^\/api\/cinematic\/projects\/[^/]+\/tasks\/[^/]+$/.test(pathname))
    return verb === 'PATCH' ? session('creator:write', 'project-id') : deny('method-not-allowed');
  if (/^\/api\/cinematic\/projects\/[^/]+$/.test(pathname)) {
    if (verb === 'GET') return session('creator:read', 'project-id');
    if (verb === 'PATCH') return session('creator:write', 'project-id');
    return deny('method-not-allowed');
  }

  if (pathname === '/api/wugga/episodes') {
    if (verb === 'GET') return session('creator:read', 'tenant-list');
    if (verb === 'POST') return session('creator:write', 'create-project');
    return deny('method-not-allowed');
  }
  if (/^\/api\/wugga\/episodes\/[^/]+(?:\/[^/]+)?$/.test(pathname)) {
    if (verb === 'GET') return session('creator:read', 'episode-id');
    if (/^\\/api\\/wugga\\/episodes\\/[^/]+$/.test(pathname))
    return verb === 'GET' ? session('creator:read', 'episode-id') : deny('method-not-allowed');
  if (/^\\/api\\/wugga\\/episodes\\/[^/]+\\/plan$/.test(pathname))
    return verb === 'POST' ? session('creator:write', 'episode-id') : deny('method-not-allowed');
  if (pathname.startsWith('/api/wugga/')) return deny('unclassified-wugga-route');

  if (pathname === '/api/projects') {
    if (verb === 'GET') return session('creator:read', 'tenant-list');
    if (verb === 'POST') return session('creator:write', 'create-project');
    return deny('method-not-allowed');
  }
  if (/^\/api\/projects\/[^/]+\/(renders|master|master-factory)$/.test(pathname))
    return verb === 'POST' ? session('creator:generate', 'project-id') : deny('method-not-allowed');
  if (/^\/api\/projects\/[^/]+(?:\/assets|\/renders)?$/.test(pathname))
    return verb === 'GET' ? session('creator:read', 'project-id') : deny('method-not-allowed');

  if (/^\/api\/assets\/[^/]+\/content$/.test(pathname)) {
    if (verb === 'GET') return session('creator:read', 'asset-id');
    if (verb === 'PUT') return session('creator:write', 'asset-id');
    return deny('method-not-allowed');
  }
  if (/^\/api\/assets\/[^/]+\/select$/.test(pathname))
    return verb === 'POST' ? session('creator:write', 'asset-id') : deny('method-not-allowed');
  if (/^\/api\/assets\/[^/]+\/regenerate$/.test(pathname))
    return verb === 'POST' ? session('creator:generate', 'asset-id') : deny('method-not-allowed');

  if (/^\/api\/jobs\/[^/]+\/[^/]+$/.test(pathname))
    return verb === 'GET' ? session('creator:read', 'job-id') : deny('method-not-allowed');
  if (/^\/api\/renders\/[^/]+\/complete$/.test(pathname))
    return verb === 'POST' ? { kind: 'trusted-worker', scope: 'render-id' } : deny('method-not-allowed');
  if (/^\/api\/renders\/[^/]+$/.test(pathname))
    return verb === 'GET' ? session('creator:read', 'render-id') : deny('method-not-allowed');

  if (pathname === '/api/generate') return verb === 'POST' ? session('creator:generate', 'project-id') : deny('method-not-allowed');
  if (pathname === '/api/providers' || pathname === '/api/skills' || /^\/api\/skills\/[^/]+(?:\/activate)?$/.test(pathname))
    return verb === 'GET' ? session('creator:read', 'none') : deny('method-not-allowed');

  return pathname.startsWith('/api/') ? deny('unclassified-api-route') : deny('not-a-creator-api-route');
}
