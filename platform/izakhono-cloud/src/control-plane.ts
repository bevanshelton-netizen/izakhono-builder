export type Permission = 'projects.read' | 'projects.create' | 'compute.instances.read' | 'compute.instances.create' | 'compute.instances.delete' | 'usage.read';
export type InstanceState = 'requested' | 'provisioning' | 'running' | 'stopping' | 'stopped' | 'deleting' | 'deleted' | 'failed';
export type OperationState = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
export interface Principal { subject: string; organizationId: string; projectIds: string[]; permissions: Permission[]; }
export interface Quota { maxInstances: number; maxVcpu: number; maxMemoryMb: number; }
export interface InstanceProfile { id: string; vcpu: number; memoryMb: number; diskGb: number; }
export interface Organization { id: string; name: string; }
export interface Project { id: string; organizationId: string; name: string; region: string; }
export interface CloudInstance { id: string; organizationId: string; projectId: string; name: string; profile: InstanceProfile; image: string; state: InstanceState; adapter: string; createdAt: string; }
export interface CloudOperation { id: string; organizationId: string; projectId: string; kind: string; status: OperationState; resourceId?: string; createdAt: string; completedAt?: string; error?: { code: string; message: string }; }
export interface AuditEvent { id: string; organizationId: string; projectId?: string; actor: string; action: string; outcome: 'allowed' | 'denied'; detail: Record<string, unknown>; createdAt: string; }
export interface ComputeAdapter { readonly name: string; create(input: { id: string; name: string; profile: InstanceProfile; image: string; projectId: string }): Promise<{ state: 'running' | 'failed' }>; delete(instance: CloudInstance): Promise<void>; }
export interface CloudStore { organizations: Map<string, Organization>; projects: Map<string, Project>; instances: Map<string, CloudInstance>; operations: Map<string, CloudOperation>; audit: AuditEvent[]; idempotency: Map<string, string>; }
export interface ControlPlaneOptions { adapter: ComputeAdapter; profiles: InstanceProfile[]; quota: Quota; store?: CloudStore; now?: () => Date; id?: () => string; }
export class CloudError extends Error { constructor(public readonly code: string, message: string, public readonly status: number) { super(message); this.name = 'CloudError'; } }
const newStore = (): CloudStore => ({ organizations: new Map(), projects: new Map(), instances: new Map(), operations: new Map(), audit: [], idempotency: new Map() });

export class CloudControlPlane {
  readonly store: CloudStore;
  private readonly now: () => Date;
  private readonly id: () => string;
  constructor(private readonly options: ControlPlaneOptions) { this.store = options.store ?? newStore(); this.now = options.now ?? (() => new Date()); this.id = options.id ?? (() => crypto.randomUUID()); }
  private stamp() { return this.now().toISOString(); }
  private audit(principal: Principal, action: string, outcome: 'allowed' | 'denied', detail: Record<string, unknown> = {}, projectId?: string) { this.store.audit.push({ id: this.id(), organizationId: principal.organizationId, projectId, actor: principal.subject, action, outcome, detail, createdAt: this.stamp() }); }
  private require(principal: Principal, permission: Permission) { if (!principal.permissions.includes(permission)) { this.audit(principal, permission, 'denied', { reason: 'permission_denied' }); throw new CloudError('permission_denied', 'The caller is not authorised for this operation', 403); } }
  private project(principal: Principal, projectId: string, permission: Permission) { this.require(principal, permission); const project = this.store.projects.get(projectId); if (!project || project.organizationId !== principal.organizationId || !principal.projectIds.includes(projectId)) { this.audit(principal, permission, 'denied', { reason: 'project_scope_denied', projectId }, projectId); throw new CloudError('project_not_found', 'Project not found in the caller scope', 404); } return project; }
  registerOrganization(organization: Organization) { this.store.organizations.set(organization.id, { ...organization }); }
  createProject(principal: Principal, input: { name: string; region?: string }, idempotencyKey: string): Project {
    this.require(principal, 'projects.create'); if (!idempotencyKey || idempotencyKey.length < 16) throw new CloudError('invalid_idempotency_key', 'A key of at least 16 characters is required', 400);
    const idem = `${principal.organizationId}:project:${idempotencyKey}`; const existing = this.store.idempotency.get(idem); if (existing) { const found = this.store.projects.get(existing); if (found) return found; }
    if (!this.store.organizations.has(principal.organizationId)) throw new CloudError('organization_not_found', 'Organization not found', 404);
    const name = input.name.trim(); if (name.length < 2 || name.length > 80) throw new CloudError('invalid_name', 'Project name must contain 2 to 80 characters', 400);
    const project = { id: this.id(), organizationId: principal.organizationId, name, region: input.region?.trim() || 'default' };
    this.store.projects.set(project.id, project); this.store.idempotency.set(idem, project.id); this.audit(principal, 'projects.create', 'allowed', { projectId: project.id }, project.id); return project;
  }
  listProjects(principal: Principal): Project[] { this.require(principal, 'projects.read'); return [...this.store.projects.values()].filter(p => p.organizationId === principal.organizationId && principal.projectIds.includes(p.id)); }
  listInstances(principal: Principal, projectId: string): CloudInstance[] { this.project(principal, projectId, 'compute.instances.read'); return [...this.store.instances.values()].filter(i => i.organizationId === principal.organizationId && i.projectId === projectId); }
  async createInstance(principal: Principal, input: { projectId: string; name: string; profileId: string; image: string }, idempotencyKey: string): Promise<{ instance: CloudInstance; operation: CloudOperation }> {
    const project = this.project(principal, input.projectId, 'compute.instances.create'); if (!idempotencyKey || idempotencyKey.length < 16) throw new CloudError('invalid_idempotency_key', 'A key of at least 16 characters is required', 400);
    const idem = `${principal.organizationId}:${project.id}:instance:${idempotencyKey}`; const priorId = this.store.idempotency.get(idem); if (priorId) { const instance = this.store.instances.get(priorId); const operation = [...this.store.operations.values()].find(o => o.resourceId === priorId); if (instance && operation) return { instance, operation }; }
    const name = input.name.trim(); if (!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,62}$/.test(name)) throw new CloudError('invalid_instance_name', 'Instance name must be 1–63 letters, digits or hyphens and start with a letter or digit', 400);
    if (!input.image.trim()) throw new CloudError('invalid_image', 'An immutable image identifier is required', 400);
    const profile = this.options.profiles.find(p => p.id === input.profileId); if (!profile) throw new CloudError('profile_not_found', 'Requested profile is not in the approved catalogue', 400);
    const current = [...this.store.instances.values()].filter(i => i.organizationId === principal.organizationId && i.state !== 'deleted'); const usedVcpu = current.reduce((n, i) => n + i.profile.vcpu, 0); const usedMemory = current.reduce((n, i) => n + i.profile.memoryMb, 0);
    if (current.length + 1 > this.options.quota.maxInstances || usedVcpu + profile.vcpu > this.options.quota.maxVcpu || usedMemory + profile.memoryMb > this.options.quota.maxMemoryMb) { this.audit(principal, 'compute.instances.create', 'denied', { reason: 'quota_exceeded', profileId: profile.id }, project.id); throw new CloudError('quota_exceeded', 'The requested instance exceeds the organisation quota', 409); }
    const instance: CloudInstance = { id: this.id(), organizationId: principal.organizationId, projectId: project.id, name, profile: { ...profile }, image: input.image.trim(), state: 'provisioning', adapter: this.options.adapter.name, createdAt: this.stamp() };
    const operation: CloudOperation = { id: this.id(), organizationId: principal.organizationId, projectId: project.id, kind: 'compute.instance.create', status: 'running', resourceId: instance.id, createdAt: this.stamp() };
    this.store.instances.set(instance.id, instance); this.store.operations.set(operation.id, operation); this.store.idempotency.set(idem, instance.id); this.audit(principal, 'compute.instances.create', 'allowed', { instanceId: instance.id, profileId: profile.id, adapter: this.options.adapter.name }, project.id);
    try { const result = await this.options.adapter.create({ id: instance.id, name, profile, image: instance.image, projectId: project.id }); instance.state = result.state; operation.status = result.state === 'running' ? 'succeeded' : 'failed'; if (result.state === 'failed') operation.error = { code: 'adapter_failed', message: 'Compute adapter reported failure' }; }
    catch (error) { instance.state = 'failed'; operation.status = 'failed'; operation.error = { code: 'adapter_error', message: error instanceof Error ? error.message : 'Compute adapter failed' }; }
    operation.completedAt = this.stamp(); return { instance: { ...instance, profile: { ...instance.profile } }, operation: { ...operation } };
  }
  async deleteInstance(principal: Principal, instanceId: string, confirmation: string): Promise<CloudOperation> {
    this.require(principal, 'compute.instances.delete'); if (!confirmation || confirmation.length < 20) throw new CloudError('confirmation_required', 'A valid explicit destruction confirmation is required', 403);
    const instance = this.store.instances.get(instanceId); if (!instance || instance.organizationId !== principal.organizationId || !principal.projectIds.includes(instance.projectId)) throw new CloudError('instance_not_found', 'Instance not found in the caller scope', 404);
    if (instance.state === 'deleted') { const prior = [...this.store.operations.values()].find(o => o.resourceId === instanceId && o.kind === 'compute.instance.delete'); if (prior) return { ...prior }; }
    const operation: CloudOperation = { id: this.id(), organizationId: principal.organizationId, projectId: instance.projectId, kind: 'compute.instance.delete', status: 'running', resourceId: instance.id, createdAt: this.stamp() }; instance.state = 'deleting'; this.store.operations.set(operation.id, operation);
    try { await this.options.adapter.delete(instance); instance.state = 'deleted'; operation.status = 'succeeded'; } catch (error) { instance.state = 'failed'; operation.status = 'failed'; operation.error = { code: 'adapter_error', message: error instanceof Error ? error.message : 'Compute adapter failed' }; }
    operation.completedAt = this.stamp(); this.audit(principal, 'compute.instances.delete', 'allowed', { instanceId, status: operation.status }, instance.projectId); return { ...operation };
  }
  getOperation(principal: Principal, operationId: string): CloudOperation { const op = this.store.operations.get(operationId); if (!op || op.organizationId !== principal.organizationId || !principal.projectIds.includes(op.projectId)) throw new CloudError('operation_not_found', 'Operation not found in the caller scope', 404); return { ...op }; }
  getUsage(principal: Principal, projectId: string) { this.project(principal, projectId, 'usage.read'); const instances = [...this.store.instances.values()].filter(i => i.organizationId === principal.organizationId && i.projectId === projectId && i.state !== 'deleted'); return { projectId, instances: instances.length, vcpu: instances.reduce((n, i) => n + i.profile.vcpu, 0), memoryMb: instances.reduce((n, i) => n + i.profile.memoryMb, 0) }; }
}