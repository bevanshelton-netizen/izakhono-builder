import assert from 'node:assert/strict';
import { createCommandCentreApi, type CommandCentreStore } from './api.js';
import type { AssetRecord, IncidentRecord, ProjectRecord } from './index.js';

const projects = new Map<string, ProjectRecord>();
const incidents = new Map<string, IncidentRecord>();
const store: CommandCentreStore = {
  async saveProject(p) { projects.set(p.id, p); },
  async getProject(id) { return projects.get(id) ?? null; },
  async saveAsset(_a: AssetRecord) {},
  async saveIncident(i) { incidents.set(i.id, i); },
  async getIncident(id) { return incidents.get(id) ?? null; },
  async listAssets(_projectId) { return []; },
  async listIncidents(projectId) { return [...incidents.values()].filter(i => i.projectId === projectId); },
};
let permitted = true;
let approved = false;
const api = createCommandCentreApi({
  authenticate: async request => request.headers.get('authorization') === 'Bearer valid' ? { id: 'actor-1' } : null,
  authorize: async (_actor, _action, projectId) => permitted && (!projectId || projects.has(projectId)),
  verifyApproval: async () => approved,
  accessibleProjectIds: async () => [...projects.keys()],
  store,
  now: () => new Date('2026-11-30T05:00:00.000Z'),
  id: (() => { let n=0; return () => String(++n); })(),
});
const request = (path: string, method = 'GET', payload?: unknown, auth = true) => new Request('https://example.test/api/command-centre/' + path, {
  method, headers: { ...(auth ? { authorization: 'Bearer valid' } : {}), 'content-type': 'application/json' },
  ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
});
const data = async (response: Response) => response.json() as Promise<Record<string, any>>;

assert.equal((await api(request('projects', 'GET', undefined, false))).status, 401);
const invalid = await api(request('projects', 'POST', { name: 'Bad' }));
assert.equal(invalid.status, 400);
const created = await api(request('projects', 'POST', {
  name: 'Site Alpha', kind: 'PHYSICAL_CONSTRUCTION', ownerId: 'owner', accountableSupervisorId: 'chief',
}));
assert.equal(created.status, 201);
const project = (await data(created)).project as ProjectRecord;
assert.equal((await api(request('projects/' + project.id))).status, 200);
const projectList = await api(request('projects'));
assert.equal(projectList.status, 200);
assert.equal(((await data(projectList)).projects as ProjectRecord[]).length, 1);
const overview = await api(request('overview'));
assert.equal(overview.status, 200);
assert.equal(((await data(overview)).overview as { projects: { total: number } }).projects.total, 1);
permitted = false;
assert.equal((await api(request('projects/' + project.id))).status, 403);
const deniedOverview = await api(request('overview'));
assert.equal(((await data(deniedOverview)).overview as { projects: { total: number } }).projects.total, 0);
permitted = true;
const badBinding = await api(request('assets', 'POST', {
  projectId: project.id, name: 'Node', assetType: 'SOFTWARE', logicalNodeId: 'NODE01',
  runtimeBinding: { logicalNodeId: 'NODE01', identityType: 'software-runtime', runtimeHost: 'NODE01', runtimeHostIsSeparate: true },
}, true).then(async r => r);
assert.equal(badBinding.status, 400);
const createdIncident = await api(request('incidents', 'POST', {
  projectId: project.id, title: 'Site alarm', severity: 'P1',
}));
assert.equal(createdIncident.status, 201);
const incident = (await data(createdIncident)).incident as IncidentRecord;
assert.equal((await api(request('incidents/' + incident.id, 'PATCH', { status: 'CLOSED' }))).status, 409);
const patch = (status: string, extra: Record<string, unknown> = {}) =>
  api(request('incidents/' + incident.id, 'PATCH', { status, ...extra }));
assert.equal((await patch('CLASSIFIED')).status, 200);
assert.equal((await patch('ASSIGNED', { assignedTo: 'specialist-1' })).status, 200);
assert.equal((await patch('ACKNOWLEDGED')).status, 200);
assert.equal((await patch('INVESTIGATING')).status, 200);
assert.equal((await patch('AWAITING_APPROVAL')).status, 200);
assert.equal((await patch('RESOLVED', { approvalId: 'APR-1', resolution: 'Approved recovery' })).status, 403);
approved = true;
assert.equal((await patch('RESOLVED', { approvalId: 'APR-1', resolution: 'Approved recovery' })).status, 200);
console.log('IZAKHONO Command Centre API tests: PASS');
