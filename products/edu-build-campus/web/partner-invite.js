const API_ROOT = '/api/edu-build/v1';
const statusNode = document.querySelector('#partner-invite-status');
const acceptButton = document.querySelector('#partner-invite-accept');
const portalLink = document.querySelector('#partner-portal-link');
const fragment = new URLSearchParams(location.hash.slice(1));
const tenantId = fragment.get('tenant');
const token = fragment.get('token');

// Invitation credentials must not remain in browser history or the visible URL.
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

if (!tenantId || !token) {
  statusNode.textContent = 'This invitation link is incomplete. Ask the partner administrator to issue a new invitation.';
} else {
  statusNode.textContent = 'Invitation link loaded. Sign in to your verified IZAKHONO identity, then accept below.';
  acceptButton.disabled = false;
}

acceptButton.addEventListener('click', async () => {
  if (!tenantId || !token) return;
  acceptButton.disabled = true;
  statusNode.textContent = 'Verifying your IZAKHONO identity and claiming the invitation…';
  try {
    const response = await fetch(API_ROOT + '/partner/invitations/claim', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ tenant_id: tenantId, token }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'The invitation could not be claimed.');
    statusNode.textContent = result.claim?.awaitingInstitutionalActivation
      ? 'Invitation claimed. Your EDU-BUILD partner membership is awaiting institutional activation. You will receive access after approval.'
      : 'Your partner membership is already active.';
    portalLink.hidden = result.claim?.membershipStatus !== 'active';
  } catch (error) {
    statusNode.textContent = error.message || 'Invitation claim failed. Please sign in and try again.';
    acceptButton.disabled = false;
  }
});
