const $ = id => document.getElementById(id);
const API_BASE = document.querySelector('meta[name="device-command-api"]')?.content || '';
const connection = $('connection');
const devices = $('devices');
const approvals = $('approvals');
const safeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path) {
  if (!API_BASE) throw new Error('The IZAKHONO control-plane endpoint has not been configured for this deployment.');
  const response = await fetch(new URL(path, API_BASE), { credentials: 'include', headers: { accept: 'application/json' } });
  if (response.status === 401) throw new Error('Sign-in required. Connect the FORTRESS identity service.');
  if (!response.ok) throw new Error('The control plane returned an error (' + response.status + ').');
  return response.json();
}
async function refresh() {
  connection.textContent = 'Connecting to the IZAKHONO control plane…';
  try {
    const [deviceData, proposalData] = await Promise.all([api('/v1/devices'), api('/v1/proposals?state=pending_approval')]);
    const items = Array.isArray(deviceData.devices) ? deviceData.devices : [];
    const queue = Array.isArray(proposalData.proposals) ? proposalData.proposals : [];
    $('device-count').textContent = String(items.length);
    $('online-count').textContent = String(items.filter(d => d.status === 'active').length);
    $('approval-count').textContent = String(queue.length);
    devices.innerHTML = items.length ? items.map(d => '<article class="device-row"><strong>' + safeText(d.label) + '</strong><span>' + safeText(d.model || 'Android') + ' · ' + safeText(d.status) + '</span></article>').join('') : 'No devices registered yet.';
    approvals.innerHTML = queue.length ? queue.map(p => '<article class="device-row"><strong>' + safeText(p.actionType) + '</strong><span>' + safeText(p.reason) + ' · ' + safeText(p.state) + '</span><button class="quiet" type="button" data-approve="' + safeText(p.id) + '">Approve</button></article>').join('') : 'No actions are awaiting approval.';
    connection.textContent = 'Connected to the IZAKHONO control plane.';
  } catch (error) {
    connection.textContent = error.message;
    devices.textContent = 'Device inventory is unavailable until the authenticated control plane is configured.';
    approvals.textContent = 'Approval queue is unavailable until the authenticated control plane is configured.';
  }
}
approvals.addEventListener('click', async event => {
  const button = event.target.closest('[data-approve]');
  if (!button || !API_BASE) return;
  if (!window.confirm('Approve this proposed device action? Android may still require a separate confirmation on the device.')) return;
  button.disabled = true;
  try {
    const response = await fetch(new URL('/v1/proposals/' + encodeURIComponent(button.dataset.approve) + '/approve', API_BASE), {
      method: 'POST', credentials: 'include', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: '{}'
    });
    if (!response.ok) throw new Error(response.status === 401 ? 'Sign-in required.' : 'Approval could not be recorded.');
    await refresh();
  } catch (error) {
    connection.textContent = error.message;
    button.disabled = false;
  }
});
$('refresh').addEventListener('click', refresh);
if (API_BASE) refresh();
