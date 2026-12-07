import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'izakhono-runtime-'));
const port = 18080 + Math.floor(Math.random() * 500);
const token = 'smoke-token';
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('.', import.meta.url).pathname,
  env: {...process.env, PORT:String(port), DATA_DIR:root, HOST_RUNTIME_TOKEN:token, HOST_STORAGE_DRIVER:'filesystem'},
  stdio:['ignore','pipe','pipe']
});
let childStdout = '';
let childStderr = '';
child.stdout.setEncoding('utf8').on('data', chunk => { childStdout = (childStdout + chunk).slice(-4000); });
child.stderr.setEncoding('utf8').on('data', chunk => { childStderr = (childStderr + chunk).slice(-4000); });
const childExit = new Promise(resolve => {
  child.once('exit', (code, signal) => resolve({code, signal}));
});

const base = `http://127.0.0.1:${port}`;
async function waitForHealth() {
  for (let i=0;i<100;i++) {
    try { const r=await fetch(base+'/health'); if(r.ok) return; } catch {}
    await new Promise(r=>setTimeout(r,200));
  }
  throw new Error(`runtime did not become healthy; child=${JSON.stringify(await Promise.race([childExit, Promise.resolve('still-running')]))}; stdout=${childStdout}; stderr=${childStderr}`);
}
async function request(path, init={}) {
  const r=await fetch(base+path, {headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},...init});
  const data=await r.json();
  if(!r.ok) throw new Error(`${path}: ${r.status} ${JSON.stringify(data)}`);
  return data;
}

async function requestSiteWithHostHeader() {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/',
      method: 'GET',
      headers: { Host: 'smoke.example.test' },
    }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({
        statusCode: response.statusCode,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}
try {
  await waitForHealth();
  const provisioned = await request('/api/sites/provision', {method:'POST',body:JSON.stringify({site_id:'smoke_site',domain:'smoke.example.test',source_ref:'ci'})});
  if (provisioned.site?.domain !== 'smoke.example.test') throw new Error('provision failed');
  const page = await requestSiteWithHostHeader();
  if (page.statusCode !== 200 || !page.body.includes('smoke.example.test')) throw new Error(`site serving failed: status=${page.statusCode}; body=${page.body.slice(0,240)}`);
  const unauthorized = await fetch(base+'/api/sites');
  if (unauthorized.status !== 401) throw new Error('owner authorization boundary failed');
  const ask = await fetch(base+'/api/tls/ask?domain=smoke.example.test');
  if (!ask.ok) throw new Error('TLS admission failed');
  const booleanOnly = await fetch(base+'/api/sites/smoke_site/accept', {
    method:'POST',
    headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},
    body:JSON.stringify({https:true,dns:true,content:true}),
  });
  if (booleanOnly.status !== 503) throw new Error('site acceptance did not remain fail-closed without a trusted verifier');
  const booleanOnlyBody = await booleanOnly.json();
  if (booleanOnlyBody.error !== 'trusted_evidence_verifier_not_configured') throw new Error('site acceptance fail-closed reason was not explicit');
  const staleEvidence = Object.fromEntries(['https','dns','content'].map(kind => [kind, {
    verified:true, evidence_id:`stale-${kind}`, observed_at:new Date(Date.now()-48*60*60*1000).toISOString(),
  }]));
  const stale = await fetch(base+'/api/sites/smoke_site/accept', {
    method:'POST',
    headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},
    body:JSON.stringify({evidence:staleEvidence}),
  });
  if (stale.status !== 503) throw new Error('site acceptance did not remain fail-closed for stale evidence');
  const staleBody = await stale.json();
  if (staleBody.error !== 'trusted_evidence_verifier_not_configured') throw new Error('stale evidence acceptance did not fail for the missing trusted verifier');
  const forgedEvidence = Object.fromEntries(['https','dns','content'].map(kind => [kind, {
    verified:true, evidence_id:`ci-${kind}`, observed_at:new Date().toISOString(),
  }]));
  const acceptance = await fetch(base+'/api/sites/smoke_site/accept', {
    method:'POST',
    headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},
    body:JSON.stringify({evidence:forgedEvidence}),
  });
  if (acceptance.status !== 503) throw new Error('caller-submitted evidence incorrectly enabled public acceptance');
  const acceptanceBody = await acceptance.json();
  if (acceptanceBody.error !== 'trusted_evidence_verifier_not_configured') throw new Error('acceptance verifier containment reason was not explicit');
  console.log('IZAKHONO native runtime smoke test: PASS');
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  await childExit;
  await rm(root,{recursive:true,force:true});
}
