/**
 * IZAKHONO Native Builder Core
 * Provider-independent project registry and controlled build-job lifecycle.
 *
 * This module is an application-layer foundation. Persistence, authentication,
 * worker isolation and deployment adapters are injected by the host runtime.
 */

import {
  createApplicationBlueprint,
  type ApplicationBlueprint,
} from "./application-factory.js";
import {
  compileApplicationBlueprint,
  type ApplicationArtifactBundle,
} from "./application-artifacts.js";
import {
  createPlatformStackPlan,
  type ApplicationKind,
  type PlatformServiceId,
  type PlatformStackPlan,
} from "./platform-stack.js";

export type ProjectStatus =
  | "discovered" | "imported" | "editable" | "validated"
  | "release_candidate" | "deployed_owned" | "verified_owned" | "retired";

export type JobStatus =
  | "queued" | "planning" | "awaiting_approval" | "running"
  | "testing" | "packaging" | "deploying" | "verifying"
  | "succeeded" | "failed" | "cancelled";

export type RiskClass = "routine" | "sensitive" | "destructive" | "financial" | "external";

export interface BuilderProject {
  /** Trusted tenant scope assigned by the store/runtime, never taken from a browser payload. */
  tenantId?: string;
  id: string;
  name: string;
  description: string;
  repository?: string;
  sourceOfTruth: "izakhono_internal" | "git_mirror" | "external_pending_import";
  status: ProjectStatus;
  dependencies: string[];
  createdAt: string;
  updatedAt: string;
}

export interface BuildRequest {
  projectId: string;
  instruction: string;
  requestedBy: string;
  risk: RiskClass;
  productionRelease?: boolean;
  /** Supply tenant scope to attach a governed service plan to this build. */
  tenantId?: string;
  applicationKind?: ApplicationKind;
  requestedFeatures?: PlatformServiceId[];
  /** Optional customer-facing product name and full natural-language brief. */
  applicationName?: string;
  applicationBrief?: string;
}

export interface BuildJob {
  /** Tenant boundary copied from the owning project at job creation. */
  tenantId?: string;
  id: string;
  projectId: string;
  instruction: string;
  requestedBy: string;
  status: JobStatus;
  requiresApproval: boolean;
  approvedBy?: string;
  /** Snapshot of the platform services this application requires. */
  platformStack?: PlatformStackPlan;
  /** Structured application specification generated from the natural-language brief. */
  applicationBlueprint?: ApplicationBlueprint;
  /** Portable manifests and static preview scaffold compiled from the blueprint. */
  applicationArtifacts?: ApplicationArtifactBundle;
  events: Array<{ at: string; status: JobStatus; detail: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface BuilderStore {
  /** The store instance is created per authenticated tenant scope. */
  readonly tenantId?: string;
  getProject(id: string): Promise<BuilderProject | null>;
  saveProject(project: BuilderProject): Promise<void>;
  getJob(id: string): Promise<BuildJob | null>;
  saveJob(job: BuildJob): Promise<void>;
}

export interface BuilderClock {
  now(): string;
  id(): string;
}

export class BuilderError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = "BuilderError";
  }
}

const APPROVAL_RISKS = new Set<RiskClass>([
  "sensitive", "destructive", "financial", "external",
]);

const TRANSITIONS: Record<JobStatus, JobStatus[]> = {
  queued: ["planning", "cancelled"],
  planning: ["awaiting_approval", "running", "failed", "cancelled"],
  awaiting_approval: ["running", "cancelled"],
  running: ["testing", "failed", "cancelled"],
  testing: ["packaging", "failed", "cancelled"],
  packaging: ["deploying", "succeeded", "failed", "cancelled"],
  deploying: ["verifying", "failed", "cancelled"],
  verifying: ["succeeded", "failed"],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export interface PlatformStackCapabilityResolver {
  /** Trusted server-side lookup; never accept gateway readiness from a browser request. */
  isPaymentGatewayConfigured(tenantId: string): Promise<boolean>;
}

const noConfiguredPaymentGateway: PlatformStackCapabilityResolver = {
  isPaymentGatewayConfigured: async () => false,
};

export class NativeBuilderCore {
  constructor(
    private readonly store: BuilderStore,
    private readonly clock: BuilderClock,
    private readonly platformCapabilities: PlatformStackCapabilityResolver = noConfiguredPaymentGateway,
  ) {}

  async registerProject(input: Omit<BuilderProject, "createdAt" | "updatedAt">): Promise<BuilderProject> {
    if (!input.id.trim() || !input.name.trim()) {
      throw new BuilderError("Project id and name are required.", "INVALID_PROJECT");
    }
    if (this.store.tenantId && input.tenantId && input.tenantId !== this.store.tenantId) {
      throw new BuilderError("Project tenant does not match the authenticated store scope.", "TENANT_SCOPE_MISMATCH");
    }
    const existing = await this.store.getProject(input.id);
    if (existing) throw new BuilderError("Project already exists.", "PROJECT_EXISTS");
    const now = this.clock.now();
    const project: BuilderProject = {
      ...input,
      tenantId: this.store.tenantId ?? input.tenantId ?? "izakhono-owner",
      createdAt: now,
      updatedAt: now,
    };
    await this.store.saveProject(project);
    return project;
  }

  async requestBuild(input: BuildRequest): Promise<BuildJob> {
    const project = await this.store.getProject(input.projectId);
    if (!project) throw new BuilderError("Project not found.", "PROJECT_NOT_FOUND");
    if (project.status === "retired") {
      throw new BuilderError("Retired projects cannot be changed.", "PROJECT_RETIRED");
    }
    if (!input.instruction.trim() || !input.requestedBy.trim()) {
      throw new BuilderError("Instruction and requester are required.", "INVALID_REQUEST");
    }

    const projectTenantId = project.tenantId ?? "izakhono-owner";
    const effectiveTenantId = input.tenantId ?? this.store.tenantId;
    const requestedTenantId = effectiveTenantId ?? "izakhono-owner";
    if (projectTenantId !== requestedTenantId || (this.store.tenantId && projectTenantId !== this.store.tenantId)) {
      throw new BuilderError("Project is not available in the authenticated tenant scope.", "TENANT_SCOPE_MISMATCH");
    }
    if ((input.tenantId && !input.applicationKind) || (input.applicationKind && !effectiveTenantId)) {
      throw new BuilderError(
        "A trusted tenant scope and application kind must be supplied together.",
        "INCOMPLETE_PLATFORM_SCOPE",
      );
    }

    const applicationBlueprint = effectiveTenantId && input.applicationKind
      ? createApplicationBlueprint({
          applicationId: input.projectId,
          tenantId: effectiveTenantId,
          kind: input.applicationKind,
          name: input.applicationName || project.name,
          brief: input.applicationBrief || input.instruction,
          requestedFeatures: input.requestedFeatures,
        })
      : undefined;
    const applicationArtifacts = applicationBlueprint
      ? compileApplicationBlueprint(applicationBlueprint)
      : undefined;
    const paymentGatewayConfigured = effectiveTenantId
      ? await this.platformCapabilities.isPaymentGatewayConfigured(effectiveTenantId)
      : false;
    const platformStack = effectiveTenantId && input.applicationKind && applicationBlueprint
      ? createPlatformStackPlan({
          applicationId: input.projectId,
          tenantId: effectiveTenantId,
          kind: input.applicationKind,
          features: applicationBlueprint.platformFeatures,
          // This value comes only from the trusted server-side capability resolver.
          paymentGatewayConfigured,
          productionRelease: input.productionRelease,
        })
      : undefined;

    const now = this.clock.now();
    const job: BuildJob = {
      tenantId: projectTenantId,
      id: this.clock.id(),
      projectId: input.projectId,
      instruction: input.instruction.trim(),
      requestedBy: input.requestedBy,
      status: "queued",
      requiresApproval: Boolean(input.productionRelease)
        || APPROVAL_RISKS.has(input.risk)
        || Boolean(platformStack?.approvalRequired),
      ...(platformStack ? { platformStack } : {}),
      ...(applicationBlueprint ? { applicationBlueprint } : {}),
      ...(applicationArtifacts ? { applicationArtifacts } : {}),
      events: [{ at: now, status: "queued", detail: "Build request accepted into the controlled queue." }],
      createdAt: now,
      updatedAt: now,
    };
    await this.store.saveJob(job);
    return job;
  }

  async approveJob(jobId: string, approver: string): Promise<BuildJob> {
    const job = await this.requireJob(jobId);
    if (job.status !== "awaiting_approval" || !job.requiresApproval) {
      throw new BuilderError("This job is not awaiting approval.", "NOT_AWAITING_APPROVAL");
    }
    if (!approver.trim() || approver === job.requestedBy) {
      throw new BuilderError("A distinct authorised approver is required.", "APPROVAL_SEPARATION_REQUIRED");
    }
    return this.transition(job, "running", `Approved by ${approver}.`, approver);
  }

  async advance(jobId: string, next: JobStatus, detail: string): Promise<BuildJob> {
    const job = await this.requireJob(jobId);
    if (
      job.requiresApproval
      && !job.approvedBy
      && next !== "planning"
      && next !== "awaiting_approval"
      && next !== "cancelled"
    ) {
      throw new BuilderError("Approval is required before execution.", "APPROVAL_REQUIRED");
    }
    if (job.status === "queued" && next !== "planning" && next !== "cancelled") {
      throw new BuilderError("A queued job must enter planning first.", "INVALID_TRANSITION");
    }
    return this.transition(job, next, detail);
  }

  async cancel(jobId: string, actor: string): Promise<BuildJob> {
    if (!actor.trim()) throw new BuilderError("Actor is required.", "INVALID_ACTOR");
    const job = await this.requireJob(jobId);
    return this.transition(job, "cancelled", `Cancelled by ${actor}.`);
  }

  private async requireJob(id: string): Promise<BuildJob> {
    const job = await this.store.getJob(id);
    if (!job) throw new BuilderError("Build job not found.", "JOB_NOT_FOUND");
    return job;
  }

  private async transition(
    job: BuildJob,
    next: JobStatus,
    detail: string,
    approvedBy?: string,
  ): Promise<BuildJob> {
    if (!TRANSITIONS[job.status].includes(next)) {
      throw new BuilderError(`Transition ${job.status} -> ${next} is not permitted.`, "INVALID_TRANSITION");
    }
    const now = this.clock.now();
    const updated: BuildJob = {
      ...job,
      status: next,
      ...(approvedBy ? { approvedBy } : {}),
      events: [...job.events, { at: now, status: next, detail }],
      updatedAt: now,
    };
    await this.store.saveJob(updated);
    return updated;
  }
}

/** In-memory adapter for unit tests and local development only. */
export class MemoryBuilderStore implements BuilderStore {
  constructor(readonly tenantId = "izakhono-owner") {}
  private projects = new Map<string, BuilderProject>();
  private jobs = new Map<string, BuildJob>();
  async getProject(id: string) { return this.projects.get(id) ?? null; }
  async saveProject(project: BuilderProject) { this.projects.set(project.id, project); }
  async getJob(id: string) { return this.jobs.get(id) ?? null; }
  async saveJob(job: BuildJob) { this.jobs.set(job.id, job); }
}

export const systemBuilderClock: BuilderClock = {
  now: () => new Date().toISOString(),
  id: () => `build_${crypto.randomUUID()}`,
};
