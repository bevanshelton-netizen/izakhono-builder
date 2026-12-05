import { assertMutationApproval } from '../runtime/resource-model.mjs';

function required(value, name) {
  if (!value) throw new Error(`${name}_REQUIRED`);
  return value;
}

function parseAllowedNodes(value = '') {
  return value.split(',').map(v => v.trim()).filter(Boolean);
}

export function createProxmoxAdapter(env = {}, fetchImpl = fetch) {
  const baseUrl = String(env.IZCLOUD_PROXMOX_URL || '').replace(/\/+$/, '');
  const tokenId = env.IZCLOUD_PROXMOX_TOKEN_ID || '';
  const tokenSecret = env.IZCLOUD_PROXMOX_TOKEN_SECRET || '';
  const allowedNodes = parseAllowedNodes(env.IZCLOUD_ALLOWED_NODES || '');
  const enabled = env.IZCLOUD_MUTATIONS_ENABLED === 'true';
  const approvalToken = env.IZCLOUD_OWNER_APPROVAL_TOKEN || '';

  function headers() {
    required(tokenId, 'PROXMOX_TOKEN_ID');
    required(tokenSecret, 'PROXMOX_TOKEN_SECRET');
    return {
      Authorization: `PVEAPIToken=${tokenId}=${tokenSecret}`,
      Accept: 'application/json',
      'Content-Type': 'application/json'
    };
  }

  function url(path) {
    required(baseUrl, 'PROXMOX_URL');
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'https:') throw new Error('PROXMOX_HTTPS_REQUIRED');
    return new URL(path.replace(/^\/+/, ''), baseUrl + '/').toString();
  }

  async function request(path, { method = 'GET', body, idempotencyKey } = {}) {
    const response = await fetchImpl(url(path), {
      method,
      headers: {
        ...headers(),
        ...(body instanceof URLSearchParams ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
      },
      ...(body ? { body: body instanceof URLSearchParams ? body.toString() : JSON.stringify(body) } : {})
    });
    const raw = await response.text();
    let parsed;
    try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = { raw }; }
    if (!response.ok) {
      const error = new Error(`PROXMOX_API_ERROR_${response.status}`);
      error.status = response.status;
      error.providerResponse = parsed;
      throw error;
    }
    return parsed?.data ?? parsed;
  }

  function authorizeMutation({ approvalToken: suppliedToken, idempotencyKey, target }) {
    assertMutationApproval({
      enabled,
      configuredToken: approvalToken,
      suppliedToken,
      idempotencyKey,
      allowedTarget: allowedNodes,
      target
    });
  }

  return Object.freeze({
    provider: 'proxmox-ve',
    capabilities: Object.freeze(['compute.list', 'compute.get', 'compute.task.get', 'compute.create', 'compute.configure', 'compute.start', 'compute.stop']),
    async listNodes() {
      return request('/api2/json/nodes');
    },
    async listInstances(node) {
      if (!allowedNodes.includes(node)) throw new Error('TARGET_NOT_ALLOWLISTED');
      return request(`/api2/json/nodes/${encodeURIComponent(node)}/qemu`);
    },
    async getInstance(node, vmid) {
      if (!allowedNodes.includes(node)) throw new Error('TARGET_NOT_ALLOWLISTED');
      return request(`/api2/json/nodes/${encodeURIComponent(node)}/qemu/${encodeURIComponent(String(vmid))}/status/current`);
    },
    async getTaskStatus(node, upid) {
      if (!allowedNodes.includes(node)) throw new Error('TARGET_NOT_ALLOWLISTED');
      return request(`/api2/json/nodes/${encodeURIComponent(node)}/tasks/${encodeURIComponent(String(upid))}/status`);
    },
    async createInstance({ node, templateVmid, vmid, spec, approvalToken: suppliedToken, idempotencyKey }) {
      authorizeMutation({ approvalToken: suppliedToken, idempotencyKey, target: node });
      if (!Number.isInteger(Number(vmid)) || Number(vmid) < 100 || !Number.isInteger(Number(templateVmid)) || Number(templateVmid) < 100) throw new Error('INVALID_PROVIDER_RESOURCE_ID');
      if (!spec || !Number.isInteger(spec.vcpu) || !Number.isInteger(spec.memory_mib) || !Number.isInteger(spec.disk_gib)) throw new Error('VALIDATED_INSTANCE_SPEC_REQUIRED');
      // The catalog/scheduler must resolve the approved image to a verified Proxmox template.
      // Disk sizing is template/catalog policy and must be validated before this adapter is called.
      const form = new URLSearchParams({
        newid: String(vmid),
        name: String(spec.name),
        full: '1',
        target: node
      });
      const cloned = await request(`/api2/json/nodes/${encodeURIComponent(node)}/qemu/${encodeURIComponent(String(templateVmid))}/clone`, {
        method: 'POST',
        body: form,
        idempotencyKey
      });
      return { task: cloned, provider_resource_id: String(vmid), configuration_pending: true, requested: { vcpu: spec.vcpu, memory_mib: spec.memory_mib, disk_gib: spec.disk_gib, disk_policy: 'approved-template-catalog' } };
    },
    async configureInstance({ node, vmid, spec, approvalToken: suppliedToken, idempotencyKey }) {
      authorizeMutation({ approvalToken: suppliedToken, idempotencyKey, target: node });
      if (!Number.isInteger(Number(vmid)) || Number(vmid) < 100) throw new Error('INVALID_PROVIDER_RESOURCE_ID');
      if (!spec || !Number.isInteger(spec.vcpu) || !Number.isInteger(spec.memory_mib)) throw new Error('VALIDATED_INSTANCE_SPEC_REQUIRED');
      const config = new URLSearchParams({ cores: String(spec.vcpu), memory: String(spec.memory_mib), agent: '1', onboot: '0' });
      return request(`/api2/json/nodes/${encodeURIComponent(node)}/qemu/${encodeURIComponent(String(vmid))}/config`, { method: 'PUT', body: config, idempotencyKey });
    },
    async startInstance({ node, vmid, approvalToken: suppliedToken, idempotencyKey }) {
      authorizeMutation({ approvalToken: suppliedToken, idempotencyKey, target: node });
      return request(`/api2/json/nodes/${encodeURIComponent(node)}/qemu/${encodeURIComponent(String(vmid))}/status/start`, { method: 'POST', idempotencyKey });
    },
    async stopInstance({ node, vmid, approvalToken: suppliedToken, idempotencyKey }) {
      authorizeMutation({ approvalToken: suppliedToken, idempotencyKey, target: node });
      return request(`/api2/json/nodes/${encodeURIComponent(node)}/qemu/${encodeURIComponent(String(vmid))}/status/shutdown`, { method: 'POST', idempotencyKey });
    }
  });
}
