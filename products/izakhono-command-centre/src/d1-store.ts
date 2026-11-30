import type { AssetRecord, IncidentRecord, ProjectRecord } from './index.js';

/** Structural Cloudflare D1 interfaces; adapters can be replaced without changing domain logic. */
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
}
export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

export interface CommandCentreAuditEvent {
  id: string;
  actorId: string;
  action: string;
  entityType: 'project' | 'asset' | 'incident';
  entityId: string;
  occurredAt: string;
  details: Record<string, unknown>;
}
export type AuthorizeCommand = (actorId: string, action: string, entityType: string, projectId?: string) => Promise<boolean> | boolean;

/**
 * D1 persistence adapter. Authorization is injected from IZAKHONO's identity/control plane;
 * this module deliberately does not invent identities, roles, sessions or credentials.
 * Entity writes and their audit events are committed together using D1 batch().
 */
export class D1CommandCentreStore {
  constructor(
    private readonly db: D1Database,
    private readonly authorize: AuthorizeCommand,
  ) {}

  private async requirePermission(actorId: string, action: string, entityType: string, projectId?: string): Promise<void> {
    if (!actorId?.trim() || !(await this.authorize(actorId, action, entityType, projectId))) {
      throw new Error('Command Centre authorization denied');
    }
  }

  async saveProject(project: ProjectRecord, actorId: string, occurredAt: string): Promise<void> {
    await this.requirePermission(actorId, 'project:write', 'project');
    const audit = this.auditStatement({
      id: crypto.randomUUID(), actorId, action: 'project:write', entityType: 'project',
      entityId: project.id, occurredAt, details: { status: project.status, kind: project.kind },
    });
    const write = this.db.prepare(`
      INSERT INTO cc_projects (id,name,kind,status,owner_id,supervisor_id,created_at,updated_at,payload_json)
      VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,status=excluded.status,
        owner_id=excluded.owner_id,supervisor_id=excluded.supervisor_id,
        updated_at=excluded.updated_at,payload_json=excluded.payload_json
    `).bind(project.id,project.name,project.kind,project.status,project.ownerId,
      project.accountableSupervisorId,project.createdAt,occurredAt,JSON.stringify(project));
    await this.db.batch([write,audit]);
  }

  async getProject(id: string, actorId: string): Promise<ProjectRecord | null> {
    await this.requirePermission(actorId, 'project:read', 'project', id);
    const row = await this.db.prepare('SELECT payload_json FROM cc_projects WHERE id=?1')
      .bind(id).first<{payload_json:string}>();
    return row ? parseJson<ProjectRecord>(row.payload_json, 'project') : null;
  }

  async saveAsset(asset: AssetRecord, actorId: string, occurredAt: string): Promise<void> {
    await this.requirePermission(actorId, 'asset:write', 'asset', asset.projectId);
    if (asset.logicalNodeId === 'NODE01') {
      const binding = asset.runtimeBinding;
      if (!binding || binding.logicalNodeId !== 'NODE01' || binding.identityType !== 'software-runtime' ||
          binding.runtimeHostIsSeparate !== true || !binding.runtimeHost.trim() ||
          binding.runtimeHost.trim().toUpperCase() === 'NODE01') {
        throw new Error('NODE01 requires a separately identified execution environment');
      }
    }
    const audit = this.auditStatement({
      id: crypto.randomUUID(), actorId, action: 'asset:write', entityType: 'asset',
      entityId: asset.id, occurredAt, details: { projectId: asset.projectId, assetType: asset.assetType },
    });
    const binding = asset.runtimeBinding;
    const write = this.db.prepare(`
      INSERT INTO cc_assets (id,project_id,name,asset_type,logical_node_id,runtime_host,runtime_host_is_separate,payload_json)
      VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
      ON CONFLICT(id) DO UPDATE SET project_id=excluded.project_id,name=excluded.name,
        asset_type=excluded.asset_type,logical_node_id=excluded.logical_node_id,
        runtime_host=excluded.runtime_host,runtime_host_is_separate=excluded.runtime_host_is_separate,
        payload_json=excluded.payload_json
    `).bind(asset.id,asset.projectId,asset.name,asset.assetType,asset.logicalNodeId ?? null,
      binding?.runtimeHost ?? null,binding?.runtimeHostIsSeparate ? 1 : 0,JSON.stringify(asset));
    await this.db.batch([write,audit]);
  }

  async saveIncident(incident: IncidentRecord, actorId: string, occurredAt: string): Promise<void> {
    await this.requirePermission(actorId, 'incident:write', 'incident', incident.projectId);
    const audit = this.auditStatement({
      id: crypto.randomUUID(), actorId, action: 'incident:write', entityType: 'incident',
      entityId: incident.id, occurredAt,
      details: { projectId: incident.projectId, severity: incident.severity, status: incident.status },
    });
    const write = this.db.prepare(`
      INSERT INTO cc_incidents (id,project_id,asset_id,title,severity,status,assigned_to,detected_at,updated_at,payload_json)
      VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
      ON CONFLICT(id) DO UPDATE SET project_id=excluded.project_id,asset_id=excluded.asset_id,
        title=excluded.title,severity=excluded.severity,status=excluded.status,
        assigned_to=excluded.assigned_to,updated_at=excluded.updated_at,payload_json=excluded.payload_json
    `).bind(incident.id,incident.projectId,incident.assetId ?? null,incident.title,incident.severity,
      incident.status,incident.assignedTo ?? null,incident.detectedAt,occurredAt,JSON.stringify(incident));
    await this.db.batch([write,audit]);
  }

  async getIncident(id: string, actorId: string): Promise<IncidentRecord | null> {
    const row = await this.db.prepare('SELECT payload_json FROM cc_incidents WHERE id=?1')
      .bind(id).first<{payload_json:string}>();
    if (!row) return null;
    const incident = parseJson<IncidentRecord>(row.payload_json, 'incident');
    await this.requirePermission(actorId, 'incident:read', 'incident', incident.projectId);
    return incident;
  }

  async listAssets(projectId: string, actorId: string): Promise<AssetRecord[]> {
    await this.requirePermission(actorId, 'asset:read', 'asset', projectId);
    const rows = await this.db.prepare('SELECT payload_json FROM cc_assets WHERE project_id=?1 ORDER BY id')
      .bind(projectId).all<{payload_json:string}>();
    return rows.results.map(row => parseJson<AssetRecord>(row.payload_json, 'asset'));
  }

  async listIncidents(projectId: string, actorId: string): Promise<IncidentRecord[]> {
    await this.requirePermission(actorId, 'incident:read', 'incident', projectId);
    const rows = await this.db.prepare('SELECT payload_json FROM cc_incidents WHERE project_id=?1 ORDER BY detected_at DESC')
      .bind(projectId).all<{payload_json:string}>();
    return rows.results.map(row => parseJson<IncidentRecord>(row.payload_json, 'incident'));
  }

  private auditStatement(event: CommandCentreAuditEvent): D1PreparedStatement {
    return this.db.prepare(`
      INSERT INTO cc_audit_events (id,actor_id,action,entity_type,entity_id,occurred_at,details_json)
      VALUES (?1,?2,?3,?4,?5,?6,?7)
    `).bind(event.id,event.actorId,event.action,event.entityType,event.entityId,event.occurredAt,JSON.stringify(event.details));
  }
}

function parseJson<T>(value: string, label: string): T {
  try { return JSON.parse(value) as T; }
  catch { throw new Error(`Stored Command Centre ${label} payload is invalid JSON`); }
}
