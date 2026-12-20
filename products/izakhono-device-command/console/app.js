const $ = id => document.getElementById(id);
const API_BASE = document.querySelector('meta[name="device-command-api"]')?.content || '';
const connection = $('connection');
const devices = $('devices');
const approvals = $('approvals');
const safeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path, options = {}) {
  if (!API_BASE) throw new Error('The IZAKHONO control-plane endpoint has not been configured for this deployment.');
  const response = await fetch(new URL(path, API_BASE), {
    credentials: 'include',
    headers: { accept: 'application/json', ...(options.body ? { 'content-type': 'application/json' } : {}), ...options.headers },
    ...options
  });
  if (response.status === 401) throw new Error('Sign-in required. Connect the FORTRESS identity service.');
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || 'The control plane returned an error (' + response.status + ').');
  return data;
}
function renderDevices(items) {
  $('device-count').textContent = String(items.length);
  $('online-count').textContent = String(items.filter(d => d.status === 'active').length);
  devices.innerHTML = items.length ? items.map(d => '<article class="device-row"><strong>' + safeText(d.label) + '</strong><span>' + safeText(d.model || 'Android') + ' · ' + safeText(d.managementProfile === 'corporate_managed' ? 'Corporate managed' : 'Personal') + ' · ' + safeText(d.status) + '</span></article>').join('') : 'No devices registered yet.';
}
function renderApprovals(queue) {
  $('approval-count').textContent = String(queue.filter(p => p.state === 'pending_approval').length);
  approvals.innerHTML = queue.length ? queue.map(p => {
    const action = p.state === 'pending_approval'
      ? '<button class="quiet" type="button" data-approve="' + safeText(p.id) + '">Approve</button>'
      : p.state === 'approved'
        ? '<button class="quiet" type="button" data-dispatch="' + safeText(p.id) + '">Dispatch to device</button>'
        : '';
    return '<article class="device-row"><strong>' + safeText(p.actionType) + '</strong><span>' + safeText(p.reason) + ' · ' + safeText(p.state) + '</span>' + action + '</article>';
  }).join('') : 'No actions are awaiting approval.';
}
async function refresh() {
  connection.textContent = 'Connecting to the IZAKHONO control plane…';
  try {
    const [deviceData, proposalData] = await Promise.all([
      api('/v1/devices'),
      api('/v1/proposals?state=pending_approval').then(async pending => {
        const approved = await api('/v1/proposals?state=approved');
        return { proposals: [...(pending.proposals || []), ...(approved.proposals || [])] };
      })
    ]);
    renderDevices(Array.isArray(deviceData.devices) ? deviceData.devices : []);
    renderApprovals(Array.isArray(proposalData.proposals) ? proposalData.proposals : []);
    connection.textContent = 'Connected to the IZAKHONO control plane.';
  } catch (error) {
    connection.textContent = error.message;
    devices.textContent = 'Device inventory is unavailable until the authenticated control plane is configured.';
    approvals.textContent = 'Approval queue is unavailable until the authenticated control plane is configured.';
  }
}
$('register-device').addEventListener('click', async () => {
  const label = $('device-label').value.trim();
  const managementProfile = $('management-profile').value;
  if (!label) { connection.textContent = 'Enter a device name before registering.'; return; }
  const button = $('register-device');
  button.disabled = true;
  try {
    await api('/v1/devices', { method: 'POST', body: JSON.stringify({ label, managementProfile }) });
    $('device-label').value = '';
    connection.textContent = 'Device registration created. Pairing must still be completed and owner-activated.';
    await refresh();
  } catch (error) { connection.textContent = error.message; }
  finally { button.disabled = false; }
});
approvals.addEventListener('click', async event => {
  const approve = event.target.closest('[data-approve]');
  const dispatch = event.target.closest('[data-dispatch]');
  const button = approve || dispatch;
  if (!button || !API_BASE) return;
  const operation = approve ? 'approve' : 'dispatch';
  const message = approve
    ? 'Approve this proposed action? The device will not execute until you separately dispatch it.'
    : 'Dispatch this owner-approved command to the enrolled device? Android may still require a separate on-device confirmation.';
  if (!window.confirm(message)) return;
  button.disabled = true;
  try {
    await api('/v1/proposals/' + encodeURIComponent(button.dataset[approve ? 'approve' : 'dispatch']) + '/' + operation, { method: 'POST', body: '{}' });
    await refresh();
  } catch (error) {
    connection.textContent = error.message;
    button.disabled = false;
  }
});
$('refresh').addEventListener('click', refresh);
if (API_BASE) refresh();
