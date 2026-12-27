import assert from 'node:assert/strict';
import { resolveCreatorRoutePolicy } from './fortress-route-policy';

const cases: Array<[string, string, string, string]> = [
  ['GET','/health','public','health'],
  ['POST','/api/plan','public','planning-only'],
  ['POST','/api/production-package','public','planning-only'],
  ['GET','/api/projects','session','tenant-list'],
  ['POST','/api/projects','session','create-project'],
  ['GET','/api/projects/p-1','session','project-id'],
  ['GET','/api/projects/p-1/assets','session','project-id'],
  ['POST','/api/projects/p-1/renders','session','project-id'],
  ['GET','/api/assets/a-1/content','session','asset-id'],
  ['PUT','/api/assets/a-1/content','session','asset-id'],
  ['POST','/api/assets/a-1/select','session','asset-id'],
  ['POST','/api/assets/a-1/regenerate','session','asset-id'],
  ['GET','/api/jobs/runway/job-1','session','job-id'],
  ['GET','/api/renders/r-1','session','render-id'],
  ['POST','/api/renders/r-1/complete','trusted-worker','render-id'],
  ['POST','/api/generate','session','project-id'],
  ['GET','/api/cinematic/projects','session','tenant-list'],
  ['POST','/api/cinematic/projects/p-1/approvals/generation','session','project-id'],
  ['POST','/api/cinematic/projects/p-1/tasks/t-1/submit','session','project-id'],
  ['GET','/api/cinematic/projects/p-1/tasks/t-1/status','session','project-id'],
  ['GET','/api/wugga/episodes','session','tenant-list'],
  ['POST','/api/wugga/episodes','session','create-project'],
  ['GET','/api/wugga/episodes/e-1','session','episode-id'],
  ['POST','/api/wugga/episodes/e-1/plan','session','episode-id'],
  ['GET','/api/fortress/session','identity-service',''],
];

for (const [method, path, expectedKind, expectedScope] of cases) {
  const policy = resolveCreatorRoutePolicy(method, path);
  assert.equal(policy.kind, expectedKind, `${method} ${path} classification`);
  if ('scope' in policy) assert.equal(policy.scope, expectedScope, `${method} ${path} resource scope`);
  else if (policy.kind === 'public') assert.equal(policy.reason, expectedScope, `${method} ${path} public reason`);
  else assert.equal(expectedScope, '');
}

for (const [method, path] of [
  ['DELETE','/api/projects/p-1'],
  ['POST','/api/renders/r-1'],
  ['GET','/api/renders/r-1/complete'],
  ['POST','/api/unknown'],
  ['GET','/api/unknown/anything'],
  ['POST','/api/providers'],
  ['GET','/api/plan'],
  ['GET','/api/wugga/unimplemented'],
  ['POST','/api/wugga/episodes/e-1'],
] as const) {
  assert.equal(resolveCreatorRoutePolicy(method, path).kind, 'deny', `${method} ${path} must fail closed`);
}

const approval = resolveCreatorRoutePolicy('POST', '/api/cinematic/projects/p-1/approvals/generation');
assert.equal(approval.kind, 'session');
if (approval.kind === 'session') assert.equal(approval.permission, 'creator:approve');
const generation = resolveCreatorRoutePolicy('POST', '/api/assets/a-1/regenerate');
assert.equal(generation.kind, 'session');
if (generation.kind === 'session') assert.equal(generation.permission, 'creator:generate');
const complete = resolveCreatorRoutePolicy('POST', '/api/renders/r-1/complete');
assert.equal(complete.kind, 'trusted-worker', 'render completion is not a normal browser/user action');

console.log('Creator FORTRESS route policy tests: PASS');
