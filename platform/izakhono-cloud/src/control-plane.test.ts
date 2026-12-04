import assert from 'node:assert/strict';
import { CloudControlPlane, CloudError, type Principal } from './control-plane';
import { MockComputeAdapter } from './mock-adapter';

async function main() {
const adapter = new MockComputeAdapter();
let next = 0;
const cloud = new CloudControlPlane({ adapter, profiles: [{ id: 'small', vcpu: 1, memoryMb: 1024, diskGb: 20 }, { id: 'large', vcpu: 4, memoryMb: 8192, diskGb: 100 }], quota: { maxInstances: 2, maxVcpu: 3, maxMemoryMb: 4096 }, id: () => `id-${++next}`, now: () => new Date('2026-12-04T12:00:00.000Z') });
cloud.registerOrganization({ id: 'org-a', name: 'IZAKHONO' });
cloud.registerOrganization({ id: 'org-b', name: 'Other tenant' });
const owner: Principal = { subject: 'owner', organizationId: 'org-a', projectIds: [], permissions: ['projects.read','projects.create','compute.instances.read','compute.instances.create','compute.instances.delete','usage.read'] };
const other: Principal = { subject: 'other', organizationId: 'org-b', projectIds: [], permissions: ['projects.read','projects.create','compute.instances.read','compute.instances.create','compute.instances.delete','usage.read'] };
const project = cloud.createProject(owner, { name: 'Core workloads' }, 'project-idempotency-0001');
owner.projectIds.push(project.id);
assert.equal(cloud.createProject(owner, { name: 'Ignored duplicate' }, 'project-idempotency-0001').id, project.id, 'project idempotency returns original resource');
assert.equal(cloud.listProjects(other).length, 0, 'tenant cannot list another organisation projects');
const created = await cloud.createInstance(owner, { projectId: project.id, name: 'web-01', profileId: 'small', image: 'ubuntu-24.04@sha256:example' }, 'instance-idempotency-0001');
assert.equal(created.instance.state, 'running'); assert.equal(created.operation.status, 'succeeded'); assert.equal(adapter.created.length, 1);
const replay = await cloud.createInstance(owner, { projectId: project.id, name: 'web-01', profileId: 'small', image: 'ubuntu-24.04@sha256:example' }, 'instance-idempotency-0001');
assert.equal(replay.instance.id, created.instance.id); assert.equal(adapter.created.length, 1, 'idempotent replay must not create twice');
assert.equal(cloud.getUsage(owner, project.id).vcpu, 1);
await assert.rejects(() => cloud.createInstance(owner, { projectId: project.id, name: 'big-01', profileId: 'large', image: 'ubuntu' }, 'instance-idempotency-0002'), (e: unknown) => e instanceof CloudError && e.code === 'quota_exceeded');
await assert.rejects(() => cloud.createInstance(other, { projectId: project.id, name: 'intrude', profileId: 'small', image: 'ubuntu' }, 'instance-idempotency-0003'), (e: unknown) => e instanceof CloudError && e.status === 404);
await assert.rejects(() => cloud.deleteInstance(owner, created.instance.id, 'no'), (e: unknown) => e instanceof CloudError && e.code === 'confirmation_required');
const deleted = await cloud.deleteInstance(owner, created.instance.id, 'owner-confirmed-destruction-0001');
assert.equal(deleted.status, 'succeeded'); assert.equal(adapter.deleted[0], created.instance.id);
assert.equal(cloud.getUsage(owner, project.id).instances, 0);
assert.ok(cloud.store.audit.some(e => e.outcome === 'denied' && e.action === 'compute.instances.create'), 'denied actions are audited');
assert.ok(cloud.store.audit.length >= 4, 'allowed and denied actions are audited');
console.log('IZAKHONO CLOUD control-plane tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });