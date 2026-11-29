const DIGEST_IMAGE = /^[a-z0-9][a-z0-9._:/-]{0,255}@sha256:[a-f0-9]{64}$/;
const WORKLOAD_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;

export function createNodeAgentDispatcher({
  baseUrl = 'http://node-agent:8193',
  token = '',
  fetchImpl = fetch,
  timeoutMs = 10_000
} = {}) {
  const endpoint = new URL(baseUrl);
  if (endpoint.protocol !== 'http:' || endpoint.hostname !== 'node-agent' ||
      endpoint.port !== '8193' || endpoint.pathname !== '/' ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('node_agent_url_not_allowed');
  }

  async function request(path, method = 'GET', body) {
    if (!token) throw Object.assign(new Error('node_agent_auth_not_configured'), { code: 'NODE_AGENT_AUTH_NOT_CONFIGURED' });
    let response;
    try {
      response = await fetchImpl(new URL(path, endpoint), {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          'x-izakhono-dispatch': 'scheduler-engine'
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch {
      throw Object.assign(new Error('node_agent_unreachable'), { code: 'NODE_AGENT_UNREACHABLE' });
    }
    let payload;
    try { payload = await response.json(); }
    catch { throw Object.assign(new Error('node_agent_invalid_response'), { code: 'NODE_AGENT_INVALID_RESPONSE' }); }
    if (!response.ok) {
      throw Object.assign(new Error('node_agent_rejected_request'), {
        code: 'NODE_AGENT_REJECTED',
        statusCode: response.status,
        publicCode: payload?.error || 'node_agent_rejected_request'
      });
    }
    return { httpStatus: response.status, ...payload };
  }

  async function heartbeat() {
    return request('/v1/heartbeat');
  }

  async function dispatch({ workloadId, image }) {
    if (typeof workloadId !== 'string' || !WORKLOAD_ID.test(workloadId)) {
      throw Object.assign(new Error('invalid_workload_id'), { code: 'INVALID_WORKLOAD_ID' });
    }
    if (typeof image !== 'string' || !DIGEST_IMAGE.test(image)) {
      throw Object.assign(new Error('image_must_be_digest_pinned'), { code: 'INVALID_IMAGE_DIGEST' });
    }
    return request('/v1/workloads', 'POST', { workloadId, image });
  }

  return { dispatch, heartbeat };
}
