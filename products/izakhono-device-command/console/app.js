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
  devices.innerHTML = items.length ? items.map(d => {
    const action = d.status === 'pending_pairing'
      ? '<button class="quiet" type="button" data-pair="' + safeText(d.id) + '">Issue pairing challenge</button>'
      : d.status === 'paired_pending_activation'
        ? '<button class="quiet" type="button" data-activate="' + safeText(d.id) + '">Activate device</button>'
        : d.status === 'active'
          ? '<button class="quiet" type="button" data-revoke="' + safeText(d.id) + '">Revoke</button>'
          : '';
    return '<article class="device-row"><strong>' + safeText(d.label) + '</strong><span>' + safeText(d.model || 'Android') + ' · ' + safeText(d.managementProfile === 'corporate_managed' ? 'Corporate managed' : 'Personal') + ' · ' + safeText(d.status) + '</span>' + action + '</article>';
  }).join('') : 'No devices registered yet.';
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

devices.addEventListener('click', async event => {
  const pair = event.target.closest('[data-pair]');
  const activate = event.target.closest('[data-activate]');
  const revoke = event.target.closest('[data-revoke]');
  const button = pair || activate || revoke;
  if (!button) return;
  const id = button.dataset.pair || button.dataset.activate || button.dataset.revoke;
  const operation = pair ? 'pairing-challenge' : activate ? 'activate' : 'revoke';
  const message = pair
    ? 'Issue a short-lived one-time pairing challenge for this device?'
    : activate
      ? 'Activate this cryptographically paired device?'
      : 'Revoke this device and invalidate its enrolled credentials?';
  if (!window.confirm(message)) return;
  button.disabled = true;
  try {
    const result = pair
      ? await api('/v1/devices/pairing-challenge', { method: 'POST', body: JSON.stringify({ deviceId: id }) })
      : await api('/v1/devices/' + encodeURIComponent(id) + '/' + operation, { method: 'POST', body: '{}' });
    if (pair) {
      const details = 'Pairing challenge ID: ' + result.challengeId + '\\nOne-time challenge: ' + result.challenge + '\\nExpires: ' + result.expiresAt;
      $('pairing-challenge-status').textContent = details + '\\nEnter the ID and one-time value in the Android companion. Share privately; this challenge expires.';
      $('copy-pairing-challenge').disabled = false;
      window.__izakhonoPairingChallenge = details;
    }
    await refresh();
  } catch (error) {
    connection.textContent = error.message;
    button.disabled = false;
  }
});
$('copy-pairing-challenge')?.addEventListener('click', async () => {
  if (!window.__izakhonoPairingChallenge) return;
  try { await navigator.clipboard.writeText(window.__izakhonoPairingChallenge); $('pairing-challenge-status').textContent += '\\nCopied. Transfer only through a trusted private channel.'; }
  catch { $('pairing-challenge-status').textContent += '\\nClipboard unavailable; select and copy the displayed challenge manually.'; }
});
\n$('refresh').addEventListener('click', refresh);
if (API_BASE) refresh();

$('load-fortress-key')?.addEventListener('click', async () => {
  const button = $('load-fortress-key');
  const status = $('fortress-key-status');
  button.disabled = true;
  status.textContent = 'Retrieving the organisation public key from FORTRESS…';
  try {
    const key = await api('/v1/security/fortress/public-key');
    if (!key.keyId || !key.publicKeySpki || !key.fingerprint || key.algorithm !== 'RSA-PSS-SHA256') {
      throw new Error('FORTRESS returned an incomplete or unsupported trust record.');
    }
    $('fortress-key-id').value = key.keyId;
    $('fortress-key-spki').value = key.publicKeySpki;
    $('fortress-key-fingerprint').value = key.fingerprint;
    $('copy-fortress-key').disabled = false;
    status.textContent = 'Public key loaded. Verify the fingerprint on the Android companion before pinning.';
  } catch (error) {
    status.textContent = error.message;
    $('copy-fortress-key').disabled = true;
  } finally { button.disabled = false; }
});
$('copy-fortress-key')?.addEventListener('click', async () => {
  const payload = [
    'FORTRESS KEY ID: ' + $('fortress-key-id').value,
    'PUBLIC KEY SPKI (base64url): ' + $('fortress-key-spki').value,
    'SHA-256 FINGERPRINT (base64url): ' + $('fortress-key-fingerprint').value
  ].join('\n');
  try {
    await navigator.clipboard.writeText(payload);
    $('fortress-key-status').textContent = 'Trust details copied. Transfer them only through a trusted private channel.';
  } catch {
    $('fortress-key-status').textContent = 'Clipboard unavailable. Copy the displayed fields manually.';
  }
});
