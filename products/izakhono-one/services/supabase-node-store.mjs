import crypto from 'node:crypto';

function cleanBase(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function headersFor(schema, key, write = false) {
  const headers = {
    accept: 'application/json',
    apikey: key,
    authorization: `Bearer ${key}`,
    'content-type': 'application/json',
    'accept-profile': schema
  };
  if (write) headers['content-profile'] = schema;
  return headers;
}

function parseResponseBody(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function rowFromNode(node) {
  return {
    node_id: node.node_id,
    environment: node.environment,
    capabilities: node.capabilities || [],
    runtime_version: node.runtime_version || 'unknown',
    state: node.state || 'discovered',
    health: node.health || 'unknown',
    last_seen_at: node.last_seen_at || null,
    revision: node.revision || null,
    security_posture: node.security_posture || 'unknown',
    registered_at: node.registered_at || null,
    desired_workload: node.desired_workload || null,
    metadata: node.metadata || {}
  };
}

export function createSupabaseNodeStore({ url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY, schema = 'one', fetchImpl = globalThis.fetch } = {}) {
  const base = cleanBase(url);
  const secret = String(key || '').trim();
  const available = Boolean(base && secret && typeof fetchImpl === 'function');
  const nodes = `${base}/rest/v1/node_registry`;
  const events = `${base}/rest/v1/node_events`;
  const jobs = `${base}/rest/v1/node_jobs`;
  const jobEvents = `${base}/rest/v1/node_job_events`;

  async function request(target, options = {}) {
    if (!available) return { ok: false, status: 503, reason: 'supabase_node_store_not_configured', body: null };
    try {
      const response = await fetchImpl(target, { ...options, headers: { ...headersFor(schema, secret, Boolean(options.method && options.method !== 'GET')), ...(options.headers || {}) }, signal: options.signal || AbortSignal.timeout(5000) });
      const text = await response.text();
      return { ok: response.ok, status: response.status, reason: response.ok ? null : 'supabase_request_failed', body: parseResponseBody(text) };
    } catch (error) {
      return { ok: false, status: 502, reason: 'supabase_unreachable', body: null, error: error?.message || String(error) };
    }
  }

  return {
    contract: { available, persistence: 'supabase', schema, sideEffects: 'explicit_adapter_only', secretConfigured: Boolean(secret) },
    async verifyAgentCredential(nodeId, token) {
      if (!nodeId || !token) return { ok:true, valid:false };
      const result = await request(`${base}/rest/v1/node_agent_credentials?select=token_hash&node_id=eq.${encodeURIComponent(nodeId)}&active=eq.true&revoked_at=is.null&limit=1`);
      if (!result.ok) return { ok:false, valid:false, reason:result.reason, status:result.status };
      const stored=String(result.body?.[0]?.token_hash||'');
      const supplied=crypto.createHash('sha256').update(String(token)).digest('hex');
      const a=Buffer.from(stored),b=Buffer.from(supplied);
      return {ok:true,valid:a.length===b.length&&a.length>0&&crypto.timingSafeEqual(a,b)};
    },
    async read(nodeId) {
      const id = encodeURIComponent(String(nodeId || '').trim());
      if (!id) return { ok: false, reason: 'node_id_required', sideEffects: false };
      const result = await request(`${nodes}?select=*&node_id=eq.${id}&limit=1`);
      if (!result.ok) return { ok: false, reason: result.reason, status: result.status, sideEffects: false };
      return { ok: true, node: result.body?.[0] || null, sideEffects: false };
    },
    async listNodes() {
      const result = await request(`${nodes}?select=*&order=node_id.asc`);
      if (!result.ok) return { ok: false, reason: result.reason, status: result.status, sideEffects: false };
      return { ok: true, nodes: Array.isArray(result.body) ? result.body : [], sideEffects: false };
    },
    async listReady() {
      const cutoff = encodeURIComponent(new Date(Date.now() - 90_000).toISOString());
      const result = await request(`${nodes}?select=*&state=eq.ready&health=eq.healthy&security_posture=eq.ready&last_seen_at=gte.${cutoff}&order=node_id.asc`);
      if (!result.ok) return { ok: false, reason: result.reason, status: result.status, sideEffects: false };
      return { ok: true, nodes: Array.isArray(result.body) ? result.body : [], sideEffects: false };
    },
    async upsert(node) {
      const row = rowFromNode(node);
      const result = await request(nodes, { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(row) });
      return result.ok ? { ok: true, node: row, sideEffects: true } : { ok: false, reason: result.reason, status: result.status, sideEffects: false };
    },
    async createJob(job = {}) {
      const row = {
        node_id: String(job.node_id || '').trim(), task: job.task,
        input: job.input || {}, status: job.status || 'submitted',
        approval_required: Boolean(job.approval_required),
        idempotency_key: job.idempotency_key || null,
        correlation_id: job.correlation_id || null,
        max_attempts: Math.max(1, Math.min(10, Number(job.max_attempts || 3)))
      };
      if (!row.node_id || !['node.inspect','workspace.create'].includes(row.task)) return { ok:false, reason:'invalid_job', sideEffects:false };
      const result = await request(`${jobs}?on_conflict=node_id,idempotency_key`, { method:'POST', headers:{ prefer:'resolution=ignore-duplicates,return=representation' }, body:JSON.stringify(row) });
      if (!result.ok) return { ok:false, reason:result.reason, status:result.status, sideEffects:false };
      if (Array.isArray(result.body) && result.body[0]) return { ok:true, job:result.body[0], duplicate:false, sideEffects:true };
      if (row.idempotency_key) {
        const existing = await this.getJobByIdempotency(row.node_id, row.idempotency_key);
        if (existing.ok && existing.job) return { ok:true, job:existing.job, duplicate:true, sideEffects:false };
      }
      return { ok:false, reason:'job_insert_not_returned', sideEffects:false };
    },
    async activateJob(jobId,status) {
      if(!['queued','awaiting_approval'].includes(status)) return {ok:false,reason:'invalid_activation_status'};
      const result=await request(`${jobs}?id=eq.${encodeURIComponent(jobId)}&status=eq.submitted`,{method:'PATCH',headers:{prefer:'return=representation'},body:JSON.stringify({status,updated_at:new Date().toISOString()})});
      if(!result.ok) return {ok:false,reason:result.reason,status:result.status};
      return {ok:true,job:result.body?.[0]||null};
    },
    async getJobByIdempotency(nodeId, key) {
      const result = await request(`${jobs}?select=*&node_id=eq.${encodeURIComponent(nodeId)}&idempotency_key=eq.${encodeURIComponent(key)}&limit=1`);
      if (!result.ok) return { ok:false, reason:result.reason, status:result.status };
      return { ok:true, job:result.body?.[0] || null };
    },
    async getJob(jobId) {
      const result = await request(`${jobs}?select=*&id=eq.${encodeURIComponent(jobId)}&limit=1`);
      if (!result.ok) return { ok:false, reason:result.reason, status:result.status };
      return { ok:true, job:result.body?.[0] || null };
    },
    async listJobs({ nodeId = null, limit = 100 } = {}) {
      const params = new URLSearchParams({ select:'*', order:'created_at.desc', limit:String(Math.max(1,Math.min(200,Number(limit)||100))) });
      if (nodeId) params.set('node_id', `eq.${nodeId}`);
      const result = await request(`${jobs}?${params}`);
      if (!result.ok) return { ok:false, reason:result.reason, status:result.status };
      return { ok:true, jobs:Array.isArray(result.body) ? result.body : [] };
    },
    async approveJob(jobId, actor) {
      const result = await request(`${jobs}?id=eq.${encodeURIComponent(jobId)}&status=eq.awaiting_approval`, { method:'PATCH', headers:{ prefer:'return=representation' }, body:JSON.stringify({ status:'queued', approved_at:new Date().toISOString(), approved_by:String(actor || 'izakhono-owner'), updated_at:new Date().toISOString() }) });
      if (!result.ok) return { ok:false, reason:result.reason, status:result.status };
      return { ok:true, job:result.body?.[0] || null };
    },
    async cancelJob(jobId) {
      const result = await request(`${jobs}?id=eq.${encodeURIComponent(jobId)}&status=in.(submitted,awaiting_approval,queued)`, { method:'PATCH', headers:{ prefer:'return=representation' }, body:JSON.stringify({ status:'cancelled', finished_at:new Date().toISOString(), updated_at:new Date().toISOString() }) });
      if (!result.ok) return { ok:false, reason:result.reason, status:result.status };
      return { ok:true, job:result.body?.[0] || null };
    },
    async finishJob(jobId,nodeId,leaseOwner,outcome = {}) {
      const status=outcome.status==='succeeded'?'succeeded':'failed';
      const result=await request(`${base}/rest/v1/rpc/finish_node_job`,{
        method:'POST',
        body:JSON.stringify({
          p_job_id:jobId,
          p_node_id:nodeId,
          p_lease_owner:leaseOwner,
          p_status:status,
          p_result:outcome.result||null,
          p_error_code:outcome.error_code||null
        })
      });
      if(!result.ok) return {ok:false,reason:result.reason,status:result.status};
      return {ok:true,job:Array.isArray(result.body)?result.body[0]||null:result.body};
    },
    async claimJob(nodeId, leaseOwner, leaseSeconds = 60) {
      const result = await request(`${base}/rest/v1/rpc/claim_node_job`, { method:'POST', body:JSON.stringify({ p_node_id:nodeId, p_lease_owner:leaseOwner, p_lease_seconds:leaseSeconds }) });
      if (!result.ok) return { ok:false, reason:result.reason, status:result.status };
      return { ok:true, job:Array.isArray(result.body) ? result.body[0] || null : result.body };
    },
    async appendJobEvent(event = {}) {
      const row = { job_id:event.job_id, node_id:event.node_id, event_type:event.event_type, correlation_id:event.correlation_id || null, payload:event.payload || {} };
      if (!row.job_id || !row.node_id || !row.event_type) return { ok:false, reason:'invalid_job_event' };
      const result = await request(jobEvents, { method:'POST', headers:{ prefer:'return=minimal' }, body:JSON.stringify(row) });
      return result.ok ? { ok:true } : { ok:false, reason:result.reason, status:result.status };
    },
    async appendEvent(event = {}) {
      const row = { node_id: String(event.node_id || '').trim(), event_type: event.event_type || 'node.event', correlation_id: event.correlation_id || null, payload: event.payload || {} };
      if (!row.node_id) return { ok: false, reason: 'node_id_required', sideEffects: false };
      const result = await request(events, { method: 'POST', headers: { prefer: 'return=minimal' }, body: JSON.stringify(row) });
      return result.ok ? { ok: true, sideEffects: true } : { ok: false, reason: result.reason, status: result.status, sideEffects: false };
    }
  };
}
