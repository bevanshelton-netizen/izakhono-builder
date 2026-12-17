import http from 'node:http';
import { createClient } from '@supabase/supabase-js';
import { health } from './health.js';
import { isProvisionerOperator, safeErrorCode } from './auth.js';

const port = Number(process.env.PORT || 8080);
const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const MAX_BODY_BYTES = 1024 * 1024;
const operatorUserIds = (process.env.PROVISIONER_OPERATOR_USER_IDS || '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

const admin = supabaseUrl && serviceRoleKey
  ? createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
  : null;

const json = (res, status, body) => {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(body));
};

const readBody = async (req) => {
  const declaredLength = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    const error = new Error('payload_too_large');
    error.status = 413;
    throw error;
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error('payload_too_large');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('invalid_json');
    error.status = 400;
    throw error;
  }
};

const authenticate = async (req) => {
  if (!admin) return { ok: false, status: 503, error: 'provisioner_not_configured' };
  if (operatorUserIds.length === 0) {
    return { ok: false, status: 503, error: 'operator_allowlist_not_configured' };
  }

  const header = req.headers.authorization || '';
  const match = /^Bearer\s+([^\s]+)$/i.exec(header);
  if (!match) return { ok: false, status: 401, error: 'missing_or_invalid_bearer_token' };

  try {
    const { data, error } = await admin.auth.getUser(match[1]);
    if (error || !data?.user) return { ok: false, status: 401, error: 'invalid_token' };
    if (!isProvisionerOperator(data.user, operatorUserIds)) {
      return { ok: false, status: 403, error: 'operator_access_required' };
    }
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, status: 503, error: 'authentication_unavailable' };
  }
};

const rpc = async (fn, args) => {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw error;
  return data;
};

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') return json(res, 200, health());
    if (req.method === 'GET' && req.url === '/') {
      const configured = Boolean(admin && operatorUserIds.length > 0);
      return json(res, configured ? 200 : 503, {
        service: 'izakhono-provisioner',
        status: configured ? 'configured_not_certified' : 'not_ready',
        api: '/v1/provisioning',
        version: '1.3.1',
      });
    }

    if (req.method !== 'POST' || !req.url?.startsWith('/v1/provisioning/')) {
      return json(res, 404, { error: 'not_found' });
    }

    const auth = await authenticate(req);
    if (!auth.ok) return json(res, auth.status, { error: auth.error });

    const body = await readBody(req);

    if ([
      '/v1/provisioning/start',
      '/v1/provisioning/advance',
      '/v1/provisioning/handover',
    ].includes(req.url)) {
      // These routes remain disabled until the live paid-order and queue
      // contracts have an independently tested, owner-bound implementation.
      return json(res, 501, { error: 'provisioning_contract_not_implemented' });
    }

    return json(res, 404, { error: 'not_found' });
  } catch (error) {
    const status = error?.status === 400 || error?.status === 413 ? error.status : 500;
    const code = status === 400 ? 'invalid_json' : status === 413 ? 'payload_too_large' : safeErrorCode(error);
    console.error('provisioner_error', { code });
    return json(res, status, { error: status === 500 ? 'provisioner_error' : code });
  }
});

server.listen(port, '0.0.0.0', () => console.log(\`IZAKHONO Provisioner listening on \${port}\`));
