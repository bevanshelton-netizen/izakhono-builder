import type { ApplicationArtifactBundle } from "./application-artifacts.js";
import type { ApplicationBlueprint } from "./application-factory.js";
import type { PlatformStackPlan } from "./platform-stack.js";
export interface QueueDbStatement {
  bind(...values: unknown[]): QueueDbStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
export interface QueueDb { prepare(sql: string): QueueDbStatement; }

export type QueueJob = {
  id: string;
  tenantId?: string;
  projectId: string;
  instruction: string;
  requestedBy: string;
  status: string;
  requiresApproval: boolean;
  approvedBy?: string;
  platformStack?: PlatformStackPlan;
  applicationBlueprint?: ApplicationBlueprint;
  applicationArtifacts?: ApplicationArtifactBundle;
  events: Array<{ at: string; status: string; detail: string }>;
  createdAt: string;
  updatedAt: string;
};

export type JobProcessor = (job: QueueJob) => Promise<{
  ok: boolean;
  summary: string;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
}>;

export class NativeBuilderQueue {
  constructor(
    private readonly db: QueueDb,
    private readonly processor: JobProcessor,
    private readonly workerId: string,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly tenantId = "izakhono-owner",
  ) {
    if (!workerId.trim()) throw new Error("workerId is required");
  }

  async processOne(): Promise<{ claimed: false } | { claimed: true; jobId: string; status: "succeeded" | "failed"; summary: string }> {
    const stamp = this.now();
    const row = await this.db.prepare(
      "SELECT id, payload_json FROM native_builder_jobs WHERE status = 'queued' AND (requires_approval = 0 OR approved_by IS NOT NULL) AND COALESCE(json_extract(payload_json, '$.tenantId'), json_extract(payload_json, '$.platformStack.tenantId'), 'izakhono-owner') = ?1 ORDER BY created_at LIMIT 1",
    ).bind(this.tenantId).first<{ id: string; payload_json: string }>();
    if (!row) return { claimed: false };
    const job = JSON.parse(row.payload_json) as QueueJob;
    if ((job.tenantId ?? job.platformStack?.tenantId ?? "izakhono-owner") !== this.tenantId) {
      return { claimed: false };
    }

    const claim = await this.db.prepare(
      "UPDATE native_builder_jobs SET status='running', updated_at=?1 WHERE id=?2 AND status='queued' AND (requires_approval = 0 OR approved_by IS NOT NULL) AND COALESCE(json_extract(payload_json, '$.tenantId'), json_extract(payload_json, '$.platformStack.tenantId'), 'izakhono-owner') = ?3",
    ).bind(stamp, row.id, this.tenantId).run();
    if (claim.meta?.changes !== 1) return { claimed: false };
    let outcome: { ok: boolean; summary: string; checks: Array<{ name: string; passed: boolean; detail: string }> };
    if (job.platformStack?.readiness === "blocked") {
      outcome = {
        ok: false,
        summary: "Production release blocked by unresolved platform requirements.",
        checks: [{
          name: "platform-readiness",
          passed: false,
          detail: job.platformStack.blockers.join("; ") || "Platform stack is not production-ready.",
        }],
      };
    } else {
      try {
        outcome = await this.processor(job);
      } catch (error) {
        outcome = { ok: false, summary: error instanceof Error ? error.message : String(error), checks: [{ name: "processor", passed: false, detail: "Processor reported an error." }] };
      }
    }

    const passed = outcome.ok && outcome.checks.length > 0 && outcome.checks.every(check => check.passed);
    const status = passed ? "succeeded" : "failed";
    const finished = this.now();
    const updated: QueueJob = {
      ...job,
      status,
      updatedAt: finished,
      events: [...job.events, { at: finished, status, detail: outcome.summary }],
    };
    await this.db.prepare(
      "UPDATE native_builder_jobs SET status=?1, updated_at=?2, payload_json=?3 WHERE id=?4 AND status='running'",
    ).bind(status, finished, JSON.stringify(updated), row.id).run();

    await this.db.prepare(
      "INSERT INTO native_builder_execution_evidence (id, job_id, worker_id, evidence_type, evidence_json, created_at) VALUES (?1, ?2, ?3, 'result', ?4, ?5)",
    ).bind(crypto.randomUUID(), row.id, this.workerId, JSON.stringify(outcome), finished).run();

    return { claimed: true, jobId: job.id, status, summary: outcome.summary };
  }
}
