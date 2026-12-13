import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createNode01Server } from './server.js';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'node01-scoped-'));
const secret = 'ci-signing-secret-must-be-at-least-32-bytes';
const nodeId = 'node01-ci-01';
const now = Math.floor(Date.now() / 1000);
function issue(scopes, exp = now + 300, jti = crypto.randomUUID()) {
  const payload = Buffer.from(JSON.stringify({
    aud:'node01-sw', sub:nodeId, jti,
    iat:now, exp, scopes
  })).toString('base64url');
  const unsigned = 'v1.' + payload;
  return unsigned + '.' + crypto.createHmac('sha256',secret).update(unsigned).digest('base64url');
}
const app = await createNode01Server({
  root, token:'', signingSecret:secret, nodeId, host:'127.0.0.1', port:0
});
const base = 'http://127.0.0.1:' + app.address.port;
try {
  let response = await fetch(base + '/api/v1/node', {
    headers:{authorization:'Bearer ' + issue(['node.read'])}
  });
  assert.equal(response.status,200);
  response = await fetch(base + '/api/v1/jobs', {
    headers:{authorization:'Bearer ' + issue(['node.read'])}
  });
  assert.equal(response.status,403);
  assert.equal((await response.json()).error,'insufficient_scope');
  response = await fetch(base + '/api/v1/jobs', {
    headers:{authorization:'Bearer ' + issue(['jobs.read'])}
  });
  assert.equal(response.status,200);
  response = await fetch(base + '/api/v1/tasks', {
    headers:{authorization:'Bearer ' + issue(['node.read'])}
  });
  assert.equal(response.status,200);
  assert.equal((await response.json()).tasks.length,2);
  response = await fetch(base + '/api/v1/not-a-route', {
    headers:{authorization:'Bearer ' + issue(['node.read'])}
  });
  assert.equal(response.status,404);
  response = await fetch(base + '/api/v1/node', {
    headers:{authorization:'Bearer ' + issue(['node.read'],now-1)}
  });
  assert.equal(response.status,401);
  response = await fetch(base + '/api/v1/node', {
    headers:{authorization:'Bearer ' + issue(['node.read']).slice(0,-1) + 'x'}
  });
  assert.equal(response.status,401);
  response = await fetch(base + '/api/v1/workspaces', {
    headers:{authorization:'Bearer ' + issue(['node.read'])}
  });
  assert.equal(response.status,403);
  response = await fetch(base + '/api/v1/workspaces', {
    method:'POST',
    headers:{authorization:'Bearer ' + issue(['workspace.write']), 'content-type':'application/json'},
    body:JSON.stringify({name:'scope-test'})
  });
  assert.equal(response.status,201);
  response = await fetch(base + '/api/v1/workspaces', {
    headers:{authorization:'Bearer ' + issue(['workspace.read'])}
  });
  assert.equal(response.status,200);
  assert.ok((await response.json()).workspaces.some(name => name.startsWith('scope-test-')));
  const revokedId = 'revoked-token-identifier';
  await fs.writeFile(path.join(root,'revoked-token-ids.json'),JSON.stringify([revokedId]));
  response = await fetch(base + '/api/v1/node', {
    headers:{authorization:'Bearer ' + issue(['node.read'],now+300,revokedId)}
  });
  assert.equal(response.status,401);
  console.log('NODE01_SCOPED_AUTH_INTEGRATION_TEST=PASS');
} finally {
  await app.close();
  await fs.rm(root,{recursive:true,force:true});
}
