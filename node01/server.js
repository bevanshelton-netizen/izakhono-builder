import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startOutboundAgentFromEnv } from './outbound-agent.js';
import { verifyScopedToken, hasScope } from './scoped-token.js';

const MAX_BODY = 16 * 1024;
const MAX_LOGS = 100;
const MAX_JOBS = 2000;
const MAX_IDEMPOTENCY_KEYS = 10000;
const IDEMPOTENCY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const SAFE_TASKS = new Set(['node.inspect', 'workspace.create']);

function json(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(value));
}
function clean(value, max = 120) { return String(value ?? '').trim().slice(0, max); }
function sameSecret(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right);
}
async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return { ok: false, status: 413, error: 'payload_too_large' };
    chunks.push(chunk);
  }
  try { return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }; }
  catch { return { ok: false, status: 400, error: 'invalid_json' }; }
}
function nodeStatus(startedAt, workspaces) {
  return {
    node: 'NODE01-SW', version: '0.2.0', mode: 'software-defined', status: 'ready',
    uptime_seconds: Math.floor((Date.now() - startedAt) / 1000), host: os.hostname(),
    platform: process.platform, arch: process.arch, cpu_count: os.cpus().length,
    memory_total_bytes: os.totalmem(), memory_free_bytes: os.freemem(),
    load_average: os.loadavg(), workspace_count: workspaces,
    runtime: 'nodejs',
    capabilities: ['node.inspect', 'workspace.create', 'jobs.durable', 'jobs.cancel', 'jobs.logs'],
    execution_policy: 'typed-tasks-only'
  };
}

export async function createNode01Server({ root = './node01-data', token = process.env.NODE01_CONTROL_TOKEN || '', signingSecret = process.env.NODE01_TOKEN_SIGNING_SECRET || '', nodeId = process.env.NODE01_NODE_ID || '', host = '127.0.0.1', port = 8940 } = {}) {
  if (host !== '127.0.0.1' && host !== '::1' && host !== 'localhost') {
    if (!token) throw new Error('NODE01_CONTROL_TOKEN_REQUIRED_FOR_NON_LOOPBACK_BIND');
    if (Buffer.byteLength(token, 'utf8') < 32) throw new Error('NODE01_CONTROL_TOKEN_MIN_32_BYTES_REQUIRED');
  }
  const dataRoot = path.resolve(root);
  const workspaceRoot = path.join(dataRoot, 'workspaces');
  const jobsFile = path.join(dataRoot, 'jobs.json');
  await fs.mkdir(workspaceRoot, { recursive: true });
  let jobs = [];
  let idempotencyLedger = [];
  try {
    const saved = JSON.parse(await fs.readFile(jobsFile, 'utf8'));
    const legacy = Array.isArray(saved);
    if (legacy) jobs = saved;
    else if (saved && saved.version === 2 && Array.isArray(saved.jobs) && Array.isArray(saved.idempotency)) {
      jobs = saved.jobs;
      idempotencyLedger = saved.idempotency;
    } else throw new Error('invalid_job_store');
    if (jobs.length > MAX_JOBS || idempotencyLedger.length > MAX_IDEMPOTENCY_KEYS) throw new Error('invalid_job_store');
    const seenIds = new Set();
    const seenIdempotencyKeys = new Set();
    for (const job of jobs) {
      if (!job || typeof job !== 'object' || Array.isArray(job) ||
          typeof job.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(job.id) || seenIds.has(job.id) ||
          !SAFE_TASKS.has(job.task) ||
          !['queued', 'running', 'succeeded', 'failed', 'cancelled'].includes(job.status) ||
          !job.input || typeof job.input !== 'object' || Array.isArray(job.input) ||
          typeof job.created_at !== 'string' || !job.created_at ||
          (job.idempotency_key !== undefined && job.idempotency_key !== null &&
            (typeof job.idempotency_key !== 'string' || !job.idempotency_key || job.idempotency_key.length > 120 ||
             seenIdempotencyKeys.has(job.idempotency_key))) ||
          (job.logs !== undefined && (!Array.isArray(job.logs) || job.logs.length > MAX_LOGS ||
            job.logs.some(log => !log || typeof log !== 'object' || Array.isArray(log) ||
              typeof log.at !== 'string' || !['info', 'warn', 'error'].includes(log.level) ||
              typeof log.message !== 'string' || log.message.length > 500)))) {
        throw new Error('invalid_job_record');
      }
      seenIds.add(job.id);
      if (job.idempotency_key) seenIdempotencyKeys.add(job.idempotency_key);
    }
    const ledgerKeys = new Set();
    for (const entry of idempotencyLedger) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
          typeof entry.key !== 'string' || !entry.key || entry.key.length > 120 || ledgerKeys.has(entry.key) ||
          typeof entry.job_id !== 'string' || !/^[a-f0-9-]{36}$/i.test(entry.job_id) ||
          typeof entry.created_at !== 'string' || !Number.isFinite(Date.parse(entry.created_at))) {
        throw new Error('invalid_idempotency_record');
      }
      ledgerKeys.add(entry.key);
    }
    if (Array.isArray(saved)) {
      idempotencyLedger = jobs.filter(job => job.idempotency_key).map(job => ({
        key: job.idempotency_key, job_id: job.id, created_at: job.created_at
      }));
    }
    if (!legacy) {
      for (const job of jobs) {
        if (job.idempotency_key) {
          const ledgerEntry = idempotencyLedger.find(entry => entry.key === job.idempotency_key);
          if (!ledgerEntry || ledgerEntry.job_id !== job.id) throw new Error('job_idempotency_ledger_mismatch');
        }
      }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('NODE01_JOB_STORE_INVALID');
  }
  // Keep duplicate-submission protection for 30 days, independently of visible job history.
  const retentionCutoff = Date.now() - IDEMPOTENCY_RETENTION_MS;
  idempotencyLedger = idempotencyLedger.filter(entry => Date.parse(entry.created_at) > retentionCutoff);
  const retainedIdempotencyKeys = new Set(idempotencyLedger.map(entry => entry.key));
  for (const job of jobs) {
    if (job.idempotency_key && !retainedIdempotencyKeys.has(job.idempotency_key)) delete job.idempotency_key;
  }
  // Recover interrupted jobs safely: only registered, idempotent task types are re-queued.
  for (const job of jobs) {
    if (job.status === 'running' && SAFE_TASKS.has(job.task)) {
      job.status = 'queued';
      job.recovered_at = new Date().toISOString();
      job.logs = [...(job.logs || []), { at: job.recovered_at, level: 'warn', message: 'Recovered after runtime restart.' }].slice(-MAX_LOGS);
    }
  }
  let persistence = Promise.resolve();
  function persist() {
    persistence = persistence.then(async () => {
      const temporary = jobsFile + '.tmp';
      const handle = await fs.open(temporary, 'w', 0o600);
      try { await handle.chmod(0o600); await handle.writeFile(JSON.stringify({ version: 2, jobs, idempotency: idempotencyLedger }, null, 2)); await handle.sync(); }
      finally { await handle.close(); }
      await fs.rename(temporary, jobsFile);
    });
    return persistence;
  }
  async function createWorkspace(name, idempotencyKey = null) {
    const safe = clean(name || 'project', 60).replace(/[^a-zA-Z0-9_-]/g, '-') || 'project';
    const suffix = idempotencyKey ? crypto.createHash('sha256').update(String(idempotencyKey)).digest('hex').slice(0,12) : crypto.randomBytes(4).toString('hex');
    const id = safe + '-' + suffix;
    const dir = path.join(workspaceRoot, id);
    await fs.mkdir(dir, { recursive: true });
    const marker = path.join(dir, 'NODE01_WORKSPACE.json');
    try { return JSON.parse(await fs.readFile(marker, 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const workspace = { id, created_at: new Date().toISOString() };
    try { await fs.writeFile(marker, JSON.stringify(workspace, null, 2), { mode: 0o600, flag: 'wx' }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; return JSON.parse(await fs.readFile(marker, 'utf8')); }
    return workspace;
  }
  let processing = false;
  async function processQueue() {
    if (processing) return;
    processing = true;
    try {
      while (true) {
        const job = jobs.find(item => item.status === 'queued');
        if (!job) break;
        job.status = 'running'; job.started_at = new Date().toISOString();
        job.logs = [...(job.logs || []), { at: job.started_at, level: 'info', message: 'Task started.' }].slice(-MAX_LOGS);
        await persist();
        try {
          if (job.task === 'node.inspect') {
            const entries = await fs.readdir(workspaceRoot, { withFileTypes: true });
            job.result = nodeStatus(startedAt, entries.filter(entry => entry.isDirectory()).length);
          } else if (job.task === 'workspace.create') {
            job.result = await createWorkspace(job.input?.name, job.id);
          } else {
            throw new Error('task_not_supported');
          }
          job.status = 'succeeded';
          job.logs = [...job.logs, { at: new Date().toISOString(), level: 'info', message: 'Task completed.' }].slice(-MAX_LOGS);
        } catch (error) {
          job.status = 'failed'; job.error = clean(error.message, 160);
          job.logs = [...job.logs, { at: new Date().toISOString(), level: 'error', message: job.error }].slice(-MAX_LOGS);
        }
        job.finished_at = new Date().toISOString();
        await persist();
      }
    } finally { processing = false; }
  }
  const startedAt = Date.now();
  async function executeRemoteTask(task, input = {}, context = {}) {
    if (task === 'node.inspect') { const entries = await fs.readdir(workspaceRoot, { withFileTypes: true }); return nodeStatus(startedAt, entries.filter(entry => entry.isDirectory()).length); }
    if (task === 'workspace.create') { const name = clean(input.name,60); if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}$/.test(name)) throw Object.assign(new Error('invalid_workspace_name'),{code:'invalid_workspace_name'}); return createWorkspace(name, context.jobId); }
    throw Object.assign(new Error('task_not_allowlisted'),{code:'task_not_allowlisted'});
  }
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') {
        const entries = await fs.readdir(workspaceRoot, { withFileTypes: true });
        return json(res, 200, { ok: true, node: 'NODE01-SW', version: '0.2.0', status: 'ready' });
      }
      const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      let revokedIds = new Set();
      try {
        const storedRevocations = JSON.parse(await fs.readFile(path.join(dataRoot, 'revoked-token-ids.json'), 'utf8'));
        if (!Array.isArray(storedRevocations) || storedRevocations.some(id => typeof id !== 'string')) {
          return json(res, 503, { ok: false, error: 'token_revocation_store_invalid' });
        }
        revokedIds = new Set(storedRevocations);
      } catch (error) {
        if (error.code !== 'ENOENT') return json(res, 503, { ok: false, error: 'token_revocation_store_unavailable' });
      }
      const scoped = verifyScopedToken(supplied, { secret: signingSecret, nodeId, revokedIds });
      const isAdmin = Boolean(token && sameSecret(supplied, token));
      if (!scoped && !isAdmin) return json(res, 401, { ok: false, error: 'authentication_required' });
      const requireScope = scope => isAdmin || hasScope(scoped, scope);
      if (req.method === 'GET' && url.pathname === '/api/v1/tasks') {
        if (!requireScope('node.read')) return json(res, 403, { ok: false, error: 'insufficient_scope' });
        return json(res, 200, { tasks: [
          { id: 'node.inspect', risk: 'read-only', description: 'Inspect NODE01 health and resource capacity.' },
          { id: 'workspace.create', risk: 'low', description: 'Create an isolated project workspace.' }
        ] });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/node') {
        if (!requireScope('node.read')) return json(res, 403, { ok: false, error: 'insufficient_scope' });
        const entries = await fs.readdir(workspaceRoot, { withFileTypes: true });
        return json(res, 200, nodeStatus(startedAt, entries.filter(entry => entry.isDirectory()).length));
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/workspaces') {
        if (!requireScope('workspace.read')) return json(res, 403, { ok: false, error: 'insufficient_scope' });
        const entries = await fs.readdir(workspaceRoot, { withFileTypes: true });
        return json(res, 200, { workspaces: entries.filter(entry => entry.isDirectory()).map(entry => entry.name) });
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/jobs') {
        if (!requireScope('jobs.read')) return json(res, 403, { ok: false, error: 'insufficient_scope' });
        return json(res, 200, { jobs });
      }
      const match = url.pathname.match(/^\/api\/v1\/jobs\/([a-f0-9-]+)(?:\/(logs|cancel))?$/i);
      if (req.method === 'GET' && match) {
        if (!requireScope('jobs.read')) return json(res, 403, { ok: false, error: 'insufficient_scope' });
        const job = jobs.find(item => item.id === match[1]);
        if (!job) return json(res, 404, { ok: false, error: 'job_not_found' });
        return json(res, 200, match[2] === 'logs' ? { id: job.id, logs: job.logs || [] } : job);
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/jobs') {
        if (!requireScope('jobs.write')) return json(res, 403, { ok: false, error: 'insufficient_scope' });
        const parsed = await readBody(req);
        if (!parsed.ok) return json(res, parsed.status, { ok: false, error: parsed.error });
        const task = clean(parsed.value.task, 60);
        if (!SAFE_TASKS.has(task)) return json(res, 400, { ok: false, error: 'task_not_allowlisted', allowed_tasks: [...SAFE_TASKS] });
        const idempotencyKey = clean(req.headers['idempotency-key'] || parsed.value.idempotency_key, 120);
        const now = new Date().toISOString();
        idempotencyLedger = idempotencyLedger.filter(entry => Date.parse(entry.created_at) > Date.now() - IDEMPOTENCY_RETENTION_MS);
        if (idempotencyKey) {
          const existingKey = idempotencyLedger.find(entry => entry.key === idempotencyKey);
          if (existingKey) {
            const existingJob = jobs.find(item => item.id === existingKey.job_id);
            return json(res, 200, { ok: true, duplicate: true, job: existingJob || { id: existingKey.job_id, status: 'expired' } });
          }
          if (idempotencyLedger.length >= MAX_IDEMPOTENCY_KEYS) return json(res, 503, { ok: false, error: 'idempotency_capacity_reached' });
        }
        while (jobs.length >= MAX_JOBS) {
          const oldestTerminal = jobs.findIndex(item => ['succeeded', 'failed', 'cancelled'].includes(item.status));
          if (oldestTerminal < 0) return json(res, 503, { ok: false, error: 'job_capacity_reached' });
          jobs.splice(oldestTerminal, 1);
        }
        const job = {
          id: crypto.randomUUID(), task, input: task === 'workspace.create' ? { name: clean(parsed.value.input?.name || parsed.value.name, 60) } : {},
          status: 'queued', idempotency_key: idempotencyKey || null,
          created_at: now, logs: [{ at: now, level: 'info', message: 'Accepted by NODE01-SW.' }]
        };
        jobs.push(job);
        if (idempotencyKey) idempotencyLedger.push({ key: idempotencyKey, job_id: job.id, created_at: now });
        await persist();
        setImmediate(() => { processQueue().catch(() => {}); });
        return json(res, 202, { ok: true, job });
      }
      if (req.method === 'POST' && match && match[2] === 'cancel') {
        if (!requireScope('jobs.cancel')) return json(res, 403, { ok: false, error: 'insufficient_scope' });
        const job = jobs.find(item => item.id === match[1]);
        if (!job) return json(res, 404, { ok: false, error: 'job_not_found' });
        if (job.status !== 'queued') return json(res, 409, { ok: false, error: 'job_not_cancellable', status: job.status });
        job.status = 'cancelled'; job.finished_at = new Date().toISOString();
        job.logs = [...(job.logs || []), { at: job.finished_at, level: 'warn', message: 'Cancelled before execution.' }].slice(-MAX_LOGS);
        await persist();
        return json(res, 200, { ok: true, job });
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/workspaces') {
        if (!requireScope('workspace.write')) return json(res, 403, { ok: false, error: 'insufficient_scope' });
        const parsed = await readBody(req);
        if (!parsed.ok) return json(res, parsed.status, { ok: false, error: parsed.error });
        const workspace = await createWorkspace(parsed.value.name);
        return json(res, 201, workspace);
      }
      return json(res, 404, { ok: false, error: 'not_found' });
    } catch (error) {
      return json(res, 500, { ok: false, error: 'internal_error', message: clean(error.message, 160) });
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  await persist();
  setImmediate(() => { processQueue().catch(() => {}); });
  return {
    server,
    address: server.address(),
    async close() { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); },
    async idle() { while (processing || jobs.some(job => job.status === 'queued')) await new Promise(resolve => setTimeout(resolve, 5)); },
    executeRemoteTask
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const host = process.env.NODE01_HOST || '127.0.0.1';
  const port = Number(process.env.NODE01_PORT || 8940);
  const runtime = await createNode01Server({ root: process.env.NODE01_ROOT || './node01-data', host, port });
  console.log('NODE01_SW=READY');
  console.log('NODE01_VERSION=0.2.0');
  console.log('NODE01_EXECUTION=ALLOWLISTED_TASKS_ONLY');
  console.log('NODE01_PERSISTENT_JOBS=READY');
  console.log('NODE01_PORT=' + port);
  startOutboundAgentFromEnv(process.env, runtime.executeRemoteTask);
}
