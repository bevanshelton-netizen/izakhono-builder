/* IZAKHONO CONNECT contact privacy controls.
 * Loaded after app.js so the authenticated database client and session state are available.
 */
(() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  let injected = false;

  function addStyles() {
    if (document.getElementById('connect-privacy-styles')) return;
    const style = document.createElement('style');
    style.id = 'connect-privacy-styles';
    style.textContent = `
      .cp-tools{padding:0 18px 14px;border-bottom:1px solid #18314b}
      .cp-tools-head{display:flex;align-items:center;justify-content:space-between;margin:3px 0 10px}
      .cp-tools-head strong{font-size:10px;letter-spacing:.14em;color:#f6c542}
      .cp-toggle{display:flex;align-items:center;gap:8px;color:#b9c9d8;font-size:11px;line-height:1.35}
      .cp-toggle input{accent-color:#f6c542;width:16px;height:16px}
      .cp-actions{display:flex;gap:7px;margin-top:10px}
      .cp-actions button,.cp-toolbar button,.cp-request button{border:1px solid #29445f;background:#0b2034;color:#dce9f5;border-radius:8px;padding:7px 9px;font-size:11px}
      .cp-actions button:first-child{color:#f6c542}
      .cp-list{margin-top:9px;max-height:230px;overflow:auto}
      .cp-row{border-top:1px solid #1a3047;padding:9px 0;display:grid;gap:6px}
      .cp-row strong{font-size:12px}
      .cp-row small,.cp-muted{color:#91a4ba;font-size:10px}
      .cp-row-actions{display:flex;gap:6px;flex-wrap:wrap}
      .cp-row button[data-action="accept"]{background:#124334;border-color:#267557;color:#c5ffe6}
      .cp-row button[data-action="block"]{color:#ffb5b5}
      .cp-toolbar{display:flex;gap:7px;margin-left:auto;margin-right:12px}
      .cp-toolbar button{font-size:10px}
      .cp-empty{padding:12px 0;color:#91a4ba;font-size:11px}
      @media(max-width:760px){.cp-tools{padding-left:16px;padding-right:16px}.cp-toolbar{margin-right:4px}.cp-toolbar button{padding:6px}}
    `;
    document.head.appendChild(style);
  }

  async function refreshRequests() {
    const list = document.getElementById('cp-list');
    if (!list || !window.db && typeof db === 'undefined') return;
    list.innerHTML = '<div class="cp-muted">Loading…</div>';
    const { data, error } = await db.rpc('connect_list_contact_requests');
    if (error) {
      list.innerHTML = '<div class="cp-muted">Requests are temporarily unavailable.</div>';
      return;
    }
    if (!data?.length) {
      list.innerHTML = '<div class="cp-empty">No pending contact requests.</div>';
      return;
    }
    list.innerHTML = data.map(item => {
      const incoming = item.direction === 'incoming';
      return `<div class="cp-row">
        <strong>${esc(item.display_name || 'CONNECT user')}</strong>
        <small>${incoming ? 'Wants to connect' : 'Request sent'} · ${new Date(item.created_at).toLocaleString()}</small>
        ${incoming ? `<div class="cp-row-actions">
          <button data-action="accept" data-id="${esc(item.request_id)}">Accept</button>
          <button data-action="decline" data-id="${esc(item.request_id)}">Decline</button>
          <button data-action="block" data-user="${esc(item.contact_user_id)}">Block</button>
          <button data-action="report" data-user="${esc(item.contact_user_id)}">Report</button>
        </div>` : ''}
      </div>`;
    }).join('');
  }

  async function refreshBlocked() {
    const list = document.getElementById('cp-list');
    if (!list) return;
    list.innerHTML = '<div class="cp-muted">Loading…</div>';
    const { data, error } = await db.rpc('connect_list_blocked_users');
    if (error) {
      list.innerHTML = '<div class="cp-muted">Blocked users are temporarily unavailable.</div>';
      return;
    }
    if (!data?.length) {
      list.innerHTML = '<div class="cp-empty">You have not blocked anyone.</div>';
      return;
    }
    list.innerHTML = data.map(item => `<div class="cp-row">
      <strong>${esc(item.display_name || 'CONNECT user')}</strong>
      <small>Blocked ${new Date(item.created_at).toLocaleString()}</small>
      <div class="cp-row-actions"><button data-action="unblock" data-user="${esc(item.blocked_user_id)}">Unblock</button></div>
    </div>`).join('');
  }

  async function reportUser(targetId) {
    const reason = prompt('Report reason (spam, harassment, impersonation, threats, or other):');
    if (!reason) return;
    const details = prompt('Additional details (optional, maximum 1,000 characters):') || '';
    const { error } = await db.rpc('connect_report_user', {
      p_target_user_id: targetId, p_reason: reason.trim(), p_details: details
    });
    if (error) alert('Report could not be submitted: ' + error.message);
    else alert('Report submitted. Thank you for helping keep CONNECT safe.');
  }

  async function blockUser(targetId) {
    if (!confirm('Block this person? They will no longer be able to contact you, and direct-chat history will be hidden for both accounts.')) return;
    const { error } = await db.rpc('connect_block_user', { p_target_user_id: targetId });
    if (error) { alert('Block failed: ' + error.message); return; }
    if (typeof activeConversation !== 'undefined' && activeConversation?.otherUserId === targetId) {
      activeConversation = null;
      const messages = document.getElementById('messages');
      if (messages) messages.innerHTML = '<div class="empty"><strong>Contact blocked</strong><span>This direct conversation is no longer available.</span></div>';
      const composer = document.getElementById('composer');
      composer?.querySelectorAll('input,button').forEach(el => el.disabled = true);
      document.getElementById('chat-title').textContent = 'IZAKHONO CONNECT';
      document.getElementById('chat-sub').textContent = 'Select a conversation';
      document.getElementById('voicecall').disabled = true;
      document.getElementById('videocall').disabled = true;
    }
    if (typeof loadConversations === 'function') await loadConversations();
    await refreshRequests();
    alert('This person has been blocked.');
  }

  async function handleListAction(event) {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'accept' || action === 'decline') {
      const { data, error } = await db.rpc('connect_respond_contact_request', {
        p_request_id: button.dataset.id, p_decision: action
      });
      if (error) { alert('Request could not be updated: ' + error.message); return; }
      await refreshRequests();
      if (action === 'accept' && data && typeof loadConversations === 'function') {
        await loadConversations();
        if (typeof openConversation === 'function') await openConversation(data);
      }
      return;
    }
    if (action === 'block') return blockUser(button.dataset.user);
    if (action === 'report') return reportUser(button.dataset.user);
    if (action === 'unblock') {
      const { error } = await db.rpc('connect_unblock_user', { p_target_user_id: button.dataset.user });
      if (error) alert('Unblock failed: ' + error.message);
      else await refreshBlocked();
    }
  }

  async function requestContact() {
    const email = prompt('Enter the email address of the person you want to contact');
    if (!email) return;
    const { data, error } = await db.rpc('connect_request_contact_by_email', { p_email: email.trim() });
    if (error) { alert('Contact request could not be submitted: ' + error.message); return; }
    if (data === 'already_connected') {
      alert('You are already connected. Open the existing conversation from your chat list.');
    } else {
      alert('If that account has enabled email discovery, a contact request has been sent. The response does not reveal whether an account exists.');
      await refreshRequests();
    }
  }

  function inject() {
    const shell = document.querySelector('.shell');
    if (!shell || injected) return;
    const meCard = shell.querySelector('.sidebar .me');
    const search = shell.querySelector('.sidebar .search');
    if (!meCard || !search) return;
    injected = true;
    addStyles();

    const tools = document.createElement('section');
    tools.className = 'cp-tools';
    tools.innerHTML = `
      <div class="cp-tools-head"><strong>CONTACT PRIVACY</strong><span class="cp-muted">Your choice</span></div>
      <label class="cp-toggle"><input id="cp-discoverable" type="checkbox"> Allow people to find me by email</label>
      <div class="cp-actions">
        <button id="cp-requests" type="button">Contact requests</button>
        <button id="cp-blocked" type="button">Blocked users</button>
      </div>
      <div id="cp-list" class="cp-list" hidden></div>`;
    meCard.insertAdjacentElement('afterend', tools);

    const toggle = tools.querySelector('#cp-discoverable');
    db.from('connect_profiles').select('discoverable_by_email').eq('id', user.id).maybeSingle()
      .then(({ data, error }) => {
        if (!error && data) toggle.checked = data.discoverable_by_email === true;
      });
    toggle.addEventListener('change', async () => {
      toggle.disabled = true;
      const { data, error } = await db.rpc('connect_set_email_discoverability', { p_enabled: toggle.checked });
      toggle.disabled = false;
      if (error) {
        toggle.checked = !toggle.checked;
        alert('Privacy setting could not be saved: ' + error.message);
      } else toggle.checked = data === true;
    });

    const list = tools.querySelector('#cp-list');
    tools.querySelector('#cp-requests').onclick = async () => {
      list.hidden = false;
      await refreshRequests();
    };
    tools.querySelector('#cp-blocked').onclick = async () => {
      list.hidden = false;
      await refreshBlocked();
    };
    list.addEventListener('click', handleListAction);

    const newChatButton = shell.querySelector('#newchat');
    if (newChatButton) newChatButton.onclick = requestContact;
    window.newChat = requestContact;

    const callActions = shell.querySelector('.call-actions');
    if (callActions && !shell.querySelector('.cp-toolbar')) {
      const toolbar = document.createElement('div');
      toolbar.className = 'cp-toolbar';
      toolbar.innerHTML = '<button id="cp-block-current" type="button" hidden>Block</button><button id="cp-report-current" type="button" hidden>Report</button>';
      callActions.insertAdjacentElement('beforebegin', toolbar);
      toolbar.querySelector('#cp-block-current').onclick = () => {
        if (typeof activeConversation !== 'undefined' && activeConversation?.otherUserId) blockUser(activeConversation.otherUserId);
      };
      toolbar.querySelector('#cp-report-current').onclick = () => {
        if (typeof activeConversation !== 'undefined' && activeConversation?.otherUserId) reportUser(activeConversation.otherUserId);
      };
    }
    const refreshToolbar = () => {
      const hasDirect = typeof activeConversation !== 'undefined' && !!activeConversation?.otherUserId;
      const block = shell.querySelector('#cp-block-current');
      const report = shell.querySelector('#cp-report-current');
      if (block) block.hidden = !hasDirect;
      if (report) report.hidden = !hasDirect;
    };
    const observer = new MutationObserver(refreshToolbar);
    const title = shell.querySelector('#chat-title');
    if (title) observer.observe(title, { childList: true, characterData: true, subtree: true });
    refreshToolbar();
  }

  const observer = new MutationObserver(inject);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  inject();
})();
