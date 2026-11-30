import {
  transitionIncident,
  buildCommandCentreSnapshot,
  type AssetRecord,
  type IncidentRecord,
  type ProjectKind,
  type ProjectRecord,
  type IncidentStatus,
  type Severity,
} from './index.js';

export interface CommandCentreActor { id: string; }
export interface CommandCentreStore {
  saveProject(project: ProjectRecord, actorId: string, at: string): Promise<void>;
  getProject(id: string, actorId: string): Promise<ProjectRecord | null>;
  saveAsset(asset: AssetRecord, actorId: string, at: string): Promise<void>;
  saveIncident(incident: IncidentRecord, actorId: string, at: string): Promise<void>;
  getIncident(id: string, actorId: string): Promise<IncidentRecord | null>;
  listAssets(projectId: string, actorId: string): Promise<AssetRecord[]>;
  listIncidents(projectId: string, actorId: string): Promise<IncidentRecord[]>;
}
export interface CommandCentreApiDependencies {
  authenticate(request: Request): Promise<CommandCentreActor | null>;
  authorize(actor: CommandCentreActor, action: string, projectId?: string): Promise<boolean>;
  verifyApproval(actor: CommandCentreActor, approvalId: string, incident: IncidentRecord): Promise<boolean>;
  /** Must return only project IDs the authenticated actor is allowed to see. */
  accessibleProjectIds(actor: CommandCentreActor): Promise<string[]>;
  store: CommandCentreStore;
  now?: () => Date;
  id?: () => string;
}
const PROJECT_KINDS: ProjectKind[] = [
  'PHYSICAL_CONSTRUCTION','DIGITAL_PRODUCT','HOSTING_INFRASTRUCTURE',
  'BUSINESS_SYSTEM','AI_SYSTEM','INTEGRATION',
];
const SEVERITIES: Severity[] = ['P1','P2','P3','P4'];
const STATUSES: IncidentStatus[] = [
  'DETECTED','CLASSIFIED','ASSIGNED','ACKNOWLEDGED','INVESTIGATING',
  'AWAITING_APPROVAL','RESOLVED','VERIFYING','CLOSED','REOPENED',
];
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});
const error = (status: number, message: string) => json({ error: message }, status);
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const nonempty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
async function body(request: Request): Promise<Record<string, unknown> | null> {
  try { const value: unknown = await request.json(); return isRecord(value) ? value : null; }
  catch { return null; }
}

/** Framework-neutral Fetch API router. Identity, project policy and approval verification are injected. */
export function createCommandCentreApi(deps: CommandCentreApiDependencies) {
  const now = () => (deps.now?.() ?? new Date()).toISOString();
  const makeId = (prefix: string) => `${prefix}_${(deps.id?.() ?? crypto.randomUUID())}`;
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'GET' && request.method !== 'POST' && request.method !== 'PATCH') {
      return error(405, 'Method not allowed');
    }
    let actor: CommandCentreActor | null;
    try { actor = await deps.authenticate(request); }
    catch { return error(401, 'Authentication required'); }
    if (!actor || !nonempty(actor.id)) return error(401, 'Authentication required');

    const url = new URL(request.url);
    const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
    if (parts[0] !== 'api' || parts[1] !== 'command-centre') return error(404, 'Not found');
    const resource = parts[2];
    const entityId = parts[3];

    try {
      if (resource === 'overview' && !entityId && request.method === 'GET') {
        const projectIds = [...new Set(await deps.accessibleProjectIds(actor))].filter(nonempty);
        const projects: ProjectRecord[] = [];
        const assets: AssetRecord[] = [];
        const incidents: IncidentRecord[] = [];
        for (const projectId of projectIds) {
          if (!(await deps.authorize(actor, 'project:read', projectId))) continue;
          const project = await deps.store.getProject(projectId, actor.id);
          if (!project) continue;
          projects.push(project);
          const [projectAssets, projectIncidents] = await Promise.all([
            deps.store.listAssets(projectId, actor.id),
            deps.store.listIncidents(projectId, actor.id),
          ]);
          assets.push(...projectAssets);
          incidents.push(...projectIncidents);
        }
        return json({ overview: buildCommandCentreSnapshot(projects, incidents, assets, now()) });
      }

      if (resource === 'projects' && !entityId && request.method === 'GET') {
        const projectIds = [...new Set(await deps.accessibleProjectIds(actor))].filter(nonempty);
        const projects: ProjectRecord[] = [];
        for (const projectId of projectIds) {
          if (!(await deps.authorize(actor, 'project:read', projectId))) continue;
          const project = await deps.store.getProject(projectId, actor.id);
          if (project) projects.push(project);
        }
        return json({ projects });
      }

      if (resource === 'projects' && !entityId && request.method === 'POST') {
        if (!(await deps.authorize(actor, 'project:create'))) return error(403, 'Forbidden');
        const input = await body(request);
        if (!input || !nonempty(input.name) || !PROJECT_KINDS.includes(input.kind as ProjectKind) ||
            !nonempty(input.ownerId) || !nonempty(input.accountableSupervisorId)) {
          return error(400, 'Invalid project payload');
        }
        const at = now();
        const project: ProjectRecord = {
          id: makeId('prj'), name: input.name.trim(), kind: input.kind as ProjectKind,
          status: 'INTAKE', ownerId: input.ownerId.trim(),
          accountableSupervisorId: input.accountableSupervisorId.trim(), createdAt: at,
        };
        await deps.store.saveProject(project, actor.id, at);
        return json({ project }, 201);
      }

      if (resource === 'projects' && entityId && request.method === 'GET') {
        if (!(await deps.authorize(actor, 'project:read', entityId))) return error(403, 'Forbidden');
        const project = await deps.store.getProject(entityId, actor.id);
        return project ? json({ project }) : error(404, 'Project not found');
      }

      if (resource === 'assets' && !entityId && request.method === 'POST') {
        const input = await body(request);
        if (!input || !nonempty(input.projectId) || !nonempty(input.name) ||
            !['SOFTWARE','EXECUTION_ENVIRONMENT','PHYSICAL_ASSET','SERVICE'].includes(String(input.assetType))) {
          return error(400, 'Invalid asset payload');
        }
        if (!(await deps.authorize(actor, 'asset:create', input.projectId))) return error(403, 'Forbidden');
        const project = await deps.store.getProject(input.projectId, actor.id);
        if (!project) return error(404, 'Project not found');
        const asset: AssetRecord = {
          id: makeId('ast'), projectId: input.projectId, name: input.name.trim(),
          assetType: input.assetType as AssetRecord['assetType'],
        };
        if (input.logicalNodeId !== undefined) {
          if (input.logicalNodeId !== 'NODE01' || !isRecord(input.runtimeBinding)) return error(400, 'Invalid NODE01 runtime binding');
          const binding = input.runtimeBinding;
          if (binding.logicalNodeId !== 'NODE01' || binding.identityType !== 'software-runtime' ||
              binding.runtimeHostIsSeparate !== true || !nonempty(binding.runtimeHost) ||
              binding.runtimeHost.trim().toUpperCase() === 'NODE01') return error(400, 'Invalid NODE01 runtime binding');
          asset.logicalNodeId = 'NODE01';
          asset.runtimeBinding = {
            logicalNodeId: 'NODE01', identityType: 'software-runtime',
            runtimeHost: binding.runtimeHost.trim(), runtimeHostIsSeparate: true,
          };
        }
        await deps.store.saveAsset(asset, actor.id, now());
        return json({ asset }, 201);
      }

      if (resource === 'incidents' && !entityId && request.method === 'POST') {
        const input = await body(request);
        if (!input || !nonempty(input.projectId) || !nonempty(input.title) ||
            !SEVERITIES.includes(input.severity as Severity) ||
            (input.assetId !== undefined && !nonempty(input.assetId))) return error(400, 'Invalid incident payload');
        if (!(await deps.authorize(actor, 'incident:create', input.projectId))) return error(403, 'Forbidden');
        const project = await deps.store.getProject(input.projectId, actor.id);
        if (!project) return error(404, 'Project not found');
        if (input.assetId) {
          const projectAssets = await deps.store.listAssets(input.projectId, actor.id);
          if (!projectAssets.some(asset => asset.id === input.assetId)) return error(400, 'Asset must belong to the selected project');
        }
        const at = now();
        const incident: IncidentRecord = {
          id: makeId('inc'), projectId: input.projectId,
          ...(input.assetId ? { assetId: String(input.assetId) } : {}),
          title: input.title.trim(), severity: input.severity as Severity,
          status: 'DETECTED', detectedAt: at, history: [],
        };
        await deps.store.saveIncident(incident, actor.id, at);
        return json({ incident }, 201);
      }

      if (resource === 'incidents' && entityId && request.method === 'GET') {
        const incident = await deps.store.getIncident(entityId, actor.id);
        if (!incident) return error(404, 'Incident not found');
        if (!(await deps.authorize(actor, 'incident:read', incident.projectId))) return error(403, 'Forbidden');
        return json({ incident });
      }

      if (resource === 'incidents' && entityId && request.method === 'PATCH') {
        const incident = await deps.store.getIncident(entityId, actor.id);
        if (!incident) return error(404, 'Incident not found');
        if (!(await deps.authorize(actor, 'incident:transition', incident.projectId))) return error(403, 'Forbidden');
        const input = await body(request);
        if (!input || !STATUSES.includes(input.status as IncidentStatus)) return error(400, 'Invalid incident transition payload');
        if (input.approvalId !== undefined) {
          if (!nonempty(input.approvalId) || !(await deps.verifyApproval(actor, input.approvalId, incident))) {
            return error(403, 'Approval could not be verified');
          }
        }
        const updated = transitionIncident(incident, input.status as IncidentStatus, actor.id, now(), {
          ...(nonempty(input.note) ? { note: input.note } : {}),
          ...(nonempty(input.assignedTo) ? { assignedTo: input.assignedTo } : {}),
          ...(nonempty(input.approvalId) ? { approvalId: input.approvalId } : {}),
          ...(nonempty(input.resolution) ? { resolution: input.resolution } : {}),
          ...(Array.isArray(input.verificationEvidence) && input.verificationEvidence.every(nonempty)
            ? { verificationEvidence: input.verificationEvidence as string[] } : {}),
        });
        await deps.store.saveIncident(updated, actor.id, now());
        return json({ incident: updated });
      }
      return error(404, 'Route not found');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Request failed';
      if (/Invalid incident transition|assignee is required|must be assigned|approval must be recorded|resolution summary|Verified evidence/.test(message)) {
        return error(409, message);
      }
      if (message === 'Command Centre authorization denied') return error(403, 'Forbidden');
      return error(400, message);
    }
  };
}
