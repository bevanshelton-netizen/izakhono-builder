import http from 'node:http';
import { Pool } from 'pg';
import { parseJwks, createEd25519SessionResolver } from './session.mjs';
import { createPostgresApprovalVerifier } from './approval.mjs';
import { createGuardianEventReceiver } from './guardian.mjs';
import { PostgresCycleJournal, PostgresCycleJournalDatabase } from './dist/cycle-journal.js';
import { FortressCycleService } from './dist/cycle-service.js';
import { FortressAuthorizedCycleService } from './dist/cycle-access-service.js';
import { createFortressCycleHandler } from './dist/cycle-api.js';

const PORT = Number(process.env.PORT || 8092);
const MAX_BODY_BYTES = 32 * 1024;
const ISSUER = required('FORTRESS_ISSUER');
const AUDIENCE = required('FORTRESS_AUDIENCE');
const DATABASE_URL = required('FORTRESS_DATABASE_URL');
const jwks = parseJwks(required('FORTRESS_JWKS_JSON'));
const approvalJwks = parseJwks(required('FORTRESS_APPROVAL_JWKS_JSON'));
const guardianJwks = parseJwks(required('FORTRESS_GUARDIAN_JWKS_JSON'));
const pool = new Pool({ connectionString: DATABASE_URL, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
const journal = new PostgresCycleJournal(new PostgresCycleJournalDatabase(pool));
const cycleService = new FortressCycleService(journal);
const approvalVerifier = createPostgresApprovalVerifier({
  pool,
  jwks: approvalJwks,
  issuer: required('FORTRESS_APPROVAL_ISSUER'),
  audience: required('FORTRESS_APPROVAL_AUDIENCE'),
});
const authorizedService = new FortressAuthorizedCycleService(cycleService, approvalVerifier);
const sessions = createEd25519SessionResolver({
  jwks,
  issuer: ISSUER,
  audience: AUDIENCE,
  isRevoked: async (jti, tenantId) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
      const result = await client.query(
        'SELECT 1 FROM fortress_session_revocations WHERE tenant_id = $1 AND jti = $2 LIMIT 1',
        [tenantId, jti],
      );
      await client.query('COMMIT');
      return result.rows.length > 0;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  },
});

const guardianReceiver = createGuardianEventReceiver({ pool, cycles: cycleService, jwks: guardianJwks, issuer: required('FORTRESS_GUARDIAN_ISSUER'), audience: required('FORTRESS_GUARDIAN_AUDIENCE') });
const handler = createFortressCycleHandler(authorizedService, sessions);

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error(name + '_REQUIRED');
  return value;
}
async function readBody(request) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw Object.assign(new Error('Request body too large'), { statusCode: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function send(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'" });
  res.end(JSON.stringify(value));
}

const server = http.createServer(async (incoming, outgoing) => {
  const url = new URL(incoming.url || '/', 'http://' + (incoming.headers.host || 'localhost'));
  if (incoming.method === 'GET' && url.pathname === '/health') {
    try {
      const result = await pool.query("SELECT 1 AS ok, to_regclass('public.fortress_cycle_journal') AS journal");
      if (result.rows[0]?.journal !== 'fortress_cycle_journal') return send(outgoing, 503, { ok: false, service: 'FORTRESS', state: 'MIGRATION_REQUIRED' });
      return send(outgoing, 200, { ok: true, service: 'IZAKHONO FORTRESS', mode: 'owned-postgresql', cycleJournal: 'available' });
    } catch {
      return send(outgoing, 503, { ok: false, service: 'FORTRESS', state: 'DATABASE_UNAVAILABLE' });
    }
  }
  if (url.pathname === '/api/fortress/guardian/events') {
    if (incoming.method !== 'POST') return send(outgoing, 405, { error: 'Method not allowed' });
    try {
      if (!(incoming.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return send(outgoing, 415, { error: 'application/json content type required' });
      const raw = await readBody(incoming);
      const payload = JSON.parse(raw.toString('utf8'));
      if (!payload || typeof payload.token !== 'string') return send(outgoing, 400, { error: 'Signed GUARDIAN token required' });
      const result = await guardianReceiver.receive(payload.token);
      return send(outgoing, 202, { result });
    } catch {
      return send(outgoing, 401, { error: 'GUARDIAN event rejected' });
    }
  }
  if (url.pathname !== '/api/fortress/cycle') return send(outgoing, 404, { error: 'Not found' });
  try {
    const body = incoming.method === 'POST' ? await readBody(incoming) : undefined;
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (typeof value === 'string') headers.set(name, value);
    }
    const forwardedProto = incoming.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const publicHost = incoming.headers.host;
    if (!publicHost) return send(outgoing, 400, { error: 'Host header required' });
    const request = new Request(forwardedProto + '://' + publicHost + url.pathname + url.search, {
      method: incoming.method,
      headers,
      ...(body ? { body, duplex: 'half' } : {}),
    });
    const response = await handler(request);
    const responseBody = Buffer.from(await response.arrayBuffer());
    outgoing.writeHead(response.status, Object.fromEntries(response.headers.entries()));
    outgoing.end(responseBody);
  } catch (error) {
    send(outgoing, error?.statusCode || 400, { error: error?.statusCode === 413 ? 'Request body too large' : 'Request could not be processed' });
  }
});

server.listen(PORT, '0.0.0.0', () => process.stdout.write('FORTRESS runtime listening on ' + PORT + '\n'));
let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  await new Promise(resolve => server.close(resolve));
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
