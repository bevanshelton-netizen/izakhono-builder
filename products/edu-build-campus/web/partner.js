const API_ROOT = '/api/edu-build/v1';
let principal = null;

async function requestJson(path, options = {}) {
  const response = await fetch(API_ROOT + path, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'The partner service is unavailable.');
  return body;
}

function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined && text !== null) item.textContent = String(text);
  return item;
}

function message(text) {
  document.querySelector('#partner-message').textContent = text || '';
}

function renderDashboard(partners) {
  const root = document.querySelector('#partner-dashboard');
  root.replaceChildren();
  const totals = partners.reduce((sum, item) => ({
    active: sum.active + Number(item.active_placements || 0),
    proposed: sum.proposed + Number(item.proposed_placements || 0),
    logbooks: sum.logbooks + Number(item.pending_logbooks || 0),
    sites: sum.sites + Number(item.approved_sites || 0),
  }), { active: 0, proposed: 0, logbooks: 0, sites: 0 });
  for (const [label, amount] of [
    ['Active / approved placements', totals.active],
    ['Proposed placements', totals.proposed],
    ['Logbooks awaiting review', totals.logbooks],
    ['Approved workplace sites', totals.sites],
  ]) {
    const card = node('div', 'partner-stat');
    card.append(node('strong', '', amount), node('span', '', label));
    root.append(card);
  }
  if (!partners.length) root.append(node('p', 'partner-empty', 'No active partner organisation membership is linked to this account.'));
}

function renderPlacements(placements) {
  const root = document.querySelector('#partner-placements');
  root.replaceChildren();
  if (!placements.length) root.append(node('p', 'partner-empty', 'No placements are currently available in your authorised organisation scope.'));
  for (const item of placements) {
    const card = node('article', 'partner-card');
    card.append(
      node('h3', '', item.student_name || 'Assigned learner'),
      node('p', '', [item.placement_code, item.partner_name, item.site_name || item.workplace_site_label].filter(Boolean).join(' · ')),
      node('p', '', [item.student_number ? 'Student ' + item.student_number : '', item.starts_on ? 'From ' + item.starts_on : '', item.ends_on ? 'Until ' + item.ends_on : ''].filter(Boolean).join(' · ')),
      node('span', 'partner-status', String(item.placement_status || 'status unavailable').replaceAll('_', ' ')),
    );
    root.append(card);
  }
}

function renderSites(sites) {
  const root = document.querySelector('#partner-sites');
  root.replaceChildren();
  if (!sites.length) root.append(node('p', 'partner-empty', 'No workplace sites have been proposed or approved yet.'));
  for (const item of sites) {
    const card = node('article', 'partner-card');
    card.append(
      node('h3', '', item.site_name),
      node('p', '', [item.site_code, item.locality, item.province].filter(Boolean).join(' · ')),
      node('span', 'partner-status', String(item.site_status || 'status unavailable').replaceAll('_', ' ')),
    );
    root.append(card);
  }
}

function renderMembers(members) {
  const root = document.querySelector('#partner-members');
  root.replaceChildren();
  if (!members.length) root.append(node('p', 'partner-empty', 'No partner memberships are available.'));
  for (const item of members) {
    const card = node('article', 'partner-card');
    card.append(
      node('h3', '', item.display_name),
      node('p', '', item.email),
      node('p', '', String(item.partner_role || '').replaceAll('_', ' ')),
      node('span', 'partner-status', String(item.membership_status || '').replaceAll('_', ' ')),
    );
    if (item.partner_role !== 'partner_admin' && ['active','invited'].includes(item.membership_status)) {
      const revoke = node('button', 'course-complete-button', 'Remove team member');
      revoke.type = 'button';
      revoke.addEventListener('click', async () => {
        revoke.disabled = true;
        try {
          await requestJson('/partner/members/' + encodeURIComponent(item.id) + '/revoke', { method: 'POST' });
          message('Partner membership revoked for ' + item.email + '.');
          const refreshed = await requestJson('/partner/members');
          renderMembers(refreshed.members || []);
        } catch (error) {
          message(error.message || 'Partner membership could not be revoked.');
          revoke.disabled = false;
        }
      });
      card.append(revoke);
    }
    root.append(card);
  }
}

async function load() {
  const [identity, dashboard, placements] = await Promise.all([
    requestJson('/me'),
    requestJson('/partner/dashboard'),
    requestJson('/partner/placements'),
  ]);
  principal = identity.user;
  document.querySelector('#partner-user').textContent = principal?.displayName || principal?.id || 'Authenticated user';
  document.querySelector('#partner-role').textContent = String(principal?.role || 'PARTNER').replaceAll('_', ' ').toUpperCase();
  document.querySelector('#partner-access-status').textContent = 'Secure institutional session verified';
  renderDashboard(dashboard.partners || []);
  renderPlacements(placements.placements || []);

  const canManageSites = ['workplace_partner_admin','workplace_partner_coordinator'].includes(principal?.role);
  if (canManageSites) {
    document.querySelector('#partner-site-form').hidden = false;
    const sites = await requestJson('/partner/sites');
    renderSites(sites.sites || []);
  } else {
    document.querySelector('#partner-sites').replaceChildren(node('p', 'partner-empty', 'Site management is reserved for partner administrators and coordinators.'));
  }
  if (principal?.role === 'workplace_partner_admin') {
    document.querySelector('#partner-members-panel').hidden = false;
    const members = await requestJson('/partner/members');
    renderMembers(members.members || []);
  }
}

document.querySelector('#partner-site-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const data = new FormData(form);
    const payload = Object.fromEntries([...data.entries()].map(([key, value]) => [key, String(value).trim()]).filter(([, value]) => value));
    await requestJson('/partner/sites', { method: 'POST', body: JSON.stringify(payload) });
    form.reset();
    message('Workplace site submitted for institutional review.');
    const sites = await requestJson('/partner/sites');
    renderSites(sites.sites || []);
  } catch (error) {
    message(error.message || 'The site could not be submitted.');
  } finally {
    button.disabled = false;
  }
});

document.querySelector('#partner-invite-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const data = new FormData(form);
  const payload = Object.fromEntries(data.entries());
  button.disabled = true;
  try {
    const result = await requestJson('/partner/invitations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    message('Secure invitation sent to ' + result.invitation.invitedEmail + '. It expires ' + result.invitation.expiresAt + '.');
    form.reset();
  } catch (error) {
    message(error.message || 'The partner invitation could not be sent.');
  } finally {
    button.disabled = false;
  }
});

load().catch((error) => {
  document.querySelector('#partner-access-status').textContent = 'Partner access unavailable';
  document.querySelector('#partner-role').textContent = 'ACCESS RESTRICTED';
  message(error.message || 'A verified workplace partner account is required.');
});
