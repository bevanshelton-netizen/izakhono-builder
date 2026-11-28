import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createComputerApi } from './computer-api.mjs';
import { createComputeRegistry } from './compute-provider.mjs';
import { createServiceRegistry } from './service-registry.mjs';

const PORT = Number(process.env.PORT || 8940);
const DATA_DIR = process.env.NODE01_DATA_DIR || path.join(process.cwd(), 'data');
const WORKSPACE_ROOT = process.env.NODE01_WORKSPACE_ROOT || path.join(DATA_DIR, 'workspaces');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const UI_FILE = path.join(process.cwd(), 'public', 'computer.html');
const TOKEN = process.env.NODE01_TOKEN || '';
const NODE_ID = process.env.NODE_ID || `NODE01-SW-${os.hostname()}`;
const state = { workspaces: [], jobs: [] };

async function loadState() {
  await mkdir(DATA_DIR, { recursive: true });
  await mkdir(WORKSPACE_ROOT, { recursive: true });
  try { Object.assign(state, JSON.parse(await readFile(STATE_FILE, 'utf8'))); }
  catch { await persist(); }
}

async function persist() {
  const tmp = `${STATE_FILE}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2));
  await rename(tmp, STATE_FILE);
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function authorized(req) { return !TOKEN || req.headers.authorization === `Bearer ${TOKEN}`; }

async function body(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  if (!raw) return {};
  if (raw.length > 1024 * 1024) throw new Error('payload too large');
  return JSON.parse(raw);
}

function capabilities() {
  return {
    code: true, workspaces: true, files: true, apps: true, jobs: true,
    build: true, test: true, run: false, deploy: false, provisioner: false,
    arbitrary_shell: false, portable_compute: true,
    executor: 'typed-provider-adapter'
  };
}

const computer = createComputerApi({ workspaceRoot: WORKSPACE_ROOT, state, persist });
const providers = createComputeRegistry({ computer });
const services = createServiceRegistry();
const safeWorkspace = (id) => computer.getWorkspace(id) || null;

async function executeJob(job, provider) {
  job.status = 'RUNNING';
  job.started_at = new Date().toISOString();
  await persist();
  try {
    const result = await provider.execute(job);
    job.status = 'COMPLETED';
    job.result = result;
    job.completed_at = new Date().toISOString();
  } catch (error) {
    job.status = 'FAILED';
    job.error = error.message || 'job execution failed';
    job.completed_at = new Date().toISOString();
  }
  await persist();
  return job;
}

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (req.method === 'GET' && pathname === '/') {
    res.writeHead(302, { location: '/computer' }); return res.end();
  }
  if (req.method === 'GET' && pathname === '/computer') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(await readFile(UI_FILE, 'utf8'));
  }
  if (req.method === 'GET' && pathname === '/health') {
    return json(res, 200, { ok: true, node_id: NODE_ID, service: 'NODE01-SW', version: '0.4.1', portable_compute: true });
  }
  if (pathname.startsWith('/v1/') && !authorized(req)) return json(res, 401, { error: 'unauthorized' });

  if (req.method === 'GET' && pathname === '/v1/node') {
    return json(res, 200, { node_id: NODE_ID, hostname: os.hostname(), platform: process.platform, arch: process.arch, uptime_s: Math.floor(process.uptime()), capabilities: capabilities() });
  }
  if (req.method === 'GET' && pathname === '/v1/capabilities') return json(res, 200, capabilities());
  if (req.method === 'GET' && pathname === '/v1/providers') return json(res, 200, { providers: providers.list() });
  if (req.method === 'GET' && pathname === '/v1/apps') return json(res, 200, { apps: computer.apps.list() });
  if (req.method === 'GET' && pathname === '/v1/services') return json(res, 200, { services: services.list() });

  const serviceHealthMatch = pathname.match(/^\\/v1\\/services\\/([^/]+)\\/health$/);
  if (req.method === 'GET' && serviceHealthMatch) {
    const result = await services.health(serviceHealthMatch[1]);
    return result
      ? json(res, result.healthy ? 200 : 503, result)
      : json(res, 404, { error: 'service not found' });
  }
  if (req.method === 'GET' && pathname === '/v1/workspaces') return json(res, 200, { workspaces: state.workspaces });

  if (req.method === 'POST' && pathname === '/v1/workspaces') {
    const input = await body(req);
    const name = String(input.name || '').trim();
    if (!/^[a-zA-Z0-9._-]{1,80}$/.test(name)) return json(res, 400, { error: 'invalid workspace name' });
    if (state.workspaces.some((item) => item.name === name)) return json(res, 409, { error: 'workspace already exists' });
    const workspace = { id: randomUUID(), name, status: 'READY', created_at: new Date().toISOString() };
    await computer.createWorkspace(workspace);
    return json(res, 201, workspace);
  }

  const fileMatch = pathname.match(/^\/v1\/workspaces\/([^/]+)\/files\/(.*)$/);
  if (fileMatch) {
    const ws = safeWorkspace(fileMatch[1]);
    if (!ws) return json(res, 404, { error: 'workspace not found' });
    const filePath = '/' + decodeURIComponent(fileMatch[2]);
    if (req.method === 'GET') {
      if (filePath === '/') return json(res, 200, { files: await computer.listFiles(ws, '/') });
      return json(res, 200, { path: filePath, content: await computer.readFile(ws, filePath) });
    }
    if (req.method === 'PUT') {
      const input = await body(req);
      await computer.writeFile(ws, filePath, String(input.content ?? ''));
      return json(res, 200, { ok: true, path: filePath });
    }
  }

  const appMatch = pathname.match(/^\/v1\/apps\/([^/]+)$/);
  if (req.method === 'POST' && appMatch) {
    const app = computer.apps.get(appMatch[1]);
    if (!app) return json(res, 404, { error: 'application not found' });
    return json(res, 200, { ok: true, app, execution: 'typed-provider-adapter' });
  }

  if (req.method === 'GET' && pathname === '/v1/jobs') return json(res, 200, { jobs: state.jobs });

  if (req.method === 'POST' && pathname === '/v1/jobs') {
    const input = await body(req);
    const type = String(input.type || '').toUpperCase();
    const allowed = new Set(['BUILD', 'TEST', 'RUN', 'DEPLOY', 'PROVISION']);
    if (!allowed.has(type)) return json(res, 400, { error: 'unsupported job type', allowed: [...allowed] });
    const required = type === 'BUILD' || type === 'TEST' ? ['build'] : type === 'RUN' ? ['run'] : type === 'DEPLOY' ? ['deploy'] : ['provision'];
    const provider = providers.get(input.provider_id) || providers.select(required);
    if (!provider || typeof provider.execute !== 'function') return json(res, 503, { error: 'no executable compute provider satisfies job requirements', required_capabilities: required });
    const job = { id: randomUUID(), type, workspace_id: input.workspace_id || null, provider_id: provider.id, status: 'QUEUED', payload: input.payload || {}, created_at: new Date().toISOString() };
    state.jobs.push(job); await persist();
    const completed = await executeJob(job, provider);
    return json(res, completed.status === 'COMPLETED' ? 200 : 422, completed);
  }

  const match = pathname.match(/^\/v1\/jobs\/([^/]+)$/);
  if (req.method === 'GET' && match) {
    const job = state.jobs.find((item) => item.id === match[1]);
    return job ? json(res, 200, job) : json(res, 404, { error: 'job not found' });
  }
  return json(res, 404, { error: 'not found' });
}

await loadState();
const server = createServer((req, res) => route(req, res).catch((err) => json(res, 400, { error: err.message || 'request failed' })));
server.listen(PORT, '0.0.0.0', () => console.log(`IZAKHONO NODE01-SW listening on :${PORT}`));
