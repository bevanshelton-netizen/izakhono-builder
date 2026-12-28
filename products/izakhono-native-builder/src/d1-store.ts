import type { BuilderProject, BuildJob, BuilderStore } from "./index.js";

/** Minimal Cloudflare D1-compatible interfaces; no provider SDK is required. */
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
}
export interface D1Database {
  prepare(sql: string): D1PreparedStatement;
}

/**
 * Durable D1 adapter for the native builder domain.
 * The same BuilderStore contract can be implemented by PostgreSQL or IZAKHONO-owned SQL.
 */
export class D1BuilderStore implements BuilderStore {
  constructor(
    private readonly db: D1Database,
    readonly tenantId: string,
  ) {
    if (!tenantId.trim()) throw new Error("tenantId is required");
  }

  private storageId(kind: "project" | "job", id: string): string {
    return `tenant:${encodeURIComponent(this.tenantId)}:${kind}:${encodeURIComponent(id)}`;
  }

  async getProject(id: string): Promise<BuilderProject | null> {
    const key = this.storageId("project", id);
    let row = await this.db.prepare(
      "SELECT payload_json FROM native_builder_projects WHERE id = ?1",
    ).bind(key).first<{ payload_json: string }>();
    let legacyRecord = false;
    // Owner-only compatibility for records created before tenant-keyed storage.
    if (!row && this.tenantId === "izakhono-owner") {
      row = await this.db.prepare(
        "SELECT payload_json FROM native_builder_projects WHERE id = ?1",
      ).bind(id).first<{ payload_json: string }>();
      legacyRecord = Boolean(row);
    }
    if (!row) return null;
    const project = parsePayload<BuilderProject>(row.payload_json, "project");
    const storedTenant = project.tenantId ?? "izakhono-owner";
    if (storedTenant !== this.tenantId) return null;
    const scopedProject = { ...project, tenantId: this.tenantId };
    if (legacyRecord) await this.saveProject(scopedProject);
    return scopedProject;
  }

  async saveProject(project: BuilderProject): Promise<void> {
    if (project.tenantId && project.tenantId !== this.tenantId) {
      throw new Error("Project tenant does not match D1 store scope.");
    }
    const scopedProject = { ...project, tenantId: this.tenantId };
    await this.db.prepare(`
      INSERT INTO native_builder_projects
        (id, name, status, source_of_truth, updated_at, payload_json)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6)
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name,
        status=excluded.status,
        source_of_truth=excluded.source_of_truth,
        updated_at=excluded.updated_at,
        payload_json=excluded.payload_json
    `).bind(
      this.storageId("project", project.id), scopedProject.name, scopedProject.status, scopedProject.sourceOfTruth,
      scopedProject.updatedAt, JSON.stringify(scopedProject),
    ).run();
  }

  async getJob(id: string): Promise<BuildJob | null> {
    const key = this.storageId("job", id);
    let row = await this.db.prepare(
      "SELECT payload_json FROM native_builder_jobs WHERE id = ?1",
    ).bind(key).first<{ payload_json: string }>();
    if (!row && this.tenantId === "izakhono-owner") {
      row = await this.db.prepare(
        "SELECT payload_json FROM native_builder_jobs WHERE id = ?1",
      ).bind(id).first<{ payload_json: string }>();
    }
    if (!row) return null;
    const job = parsePayload<BuildJob>(row.payload_json, "job");
    const storedTenant = job.tenantId ?? job.platformStack?.tenantId ?? "izakhono-owner";
    if (storedTenant !== this.tenantId) return null;
    return { ...job, tenantId: this.tenantId };
  }

  async saveJob(job: BuildJob): Promise<void> {
    const jobTenantId = job.tenantId ?? job.platformStack?.tenantId ?? this.tenantId;
    if (jobTenantId !== this.tenantId) {
      throw new Error("Build job tenant does not match D1 store scope.");
    }
    const scopedJob = { ...job, tenantId: this.tenantId };
    await this.db.prepare(`
      INSERT INTO native_builder_jobs
        (id, project_id, status, requires_approval, requested_by, approved_by,
         created_at, updated_at, payload_json)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
      ON CONFLICT(id) DO UPDATE SET
        project_id=excluded.project_id,
        status=excluded.status,
        requires_approval=excluded.requires_approval,
        requested_by=excluded.requested_by,
        approved_by=excluded.approved_by,
        updated_at=excluded.updated_at,
        payload_json=excluded.payload_json
    `).bind(
      this.storageId("job", job.id), this.storageId("project", job.projectId), scopedJob.status, scopedJob.requiresApproval ? 1 : 0,
      scopedJob.requestedBy, scopedJob.approvedBy ?? null, scopedJob.createdAt, scopedJob.updatedAt,
      JSON.stringify(scopedJob),
    ).run();
  }
}

function parsePayload<T>(value: string, kind: string): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new Error(`Native Builder stored ${kind} payload is invalid JSON.`);
  }
}
