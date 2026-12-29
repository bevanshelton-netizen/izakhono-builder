const STORAGE_KEY = 'izakhono-one:conversations:v1';
const MAX_HISTORY = 30;

const sidebar = document.querySelector('#sidebar');
const mobileScrim = document.querySelector('#mobile-scrim');
const welcome = document.querySelector('#welcome');
const conversation = document.querySelector('#conversation');
const messagesElement = document.querySelector('#messages');
const chatList = document.querySelector('#chat-list');
const form = document.querySelector('#chat-form');
const input = document.querySelector('#message-input');
const sendButton = document.querySelector('#send-button');
const statusElement = document.querySelector('#ai-status');
const pillarView = document.querySelector('#pillar-view');
const composerArea = document.querySelector('#composer-area');
const topbarSubtitle = document.querySelector('#topbar-subtitle');
const pillarTitle = document.querySelector('#pillar-title');
const pillarDescription = document.querySelector('#pillar-description');
const pillarStatus = document.querySelector('#pillar-status');
const pillarSummary = document.querySelector('#pillar-summary');
const pillarCards = document.querySelector('#pillar-cards');
const pillarSearchArea = document.querySelector('#pillar-search-area');
const pillarActions = document.querySelector('#pillar-actions');
const pillarFootnote = document.querySelector('#pillar-footnote');

const state = {
  conversations: loadConversations(),
  activeId: null,
  messages: [],
  busy: false,
  pillarMode: false,
  pillarSlug: null
};

const PILLAR_INFO = {
  search: {
    title: 'IZAKHONO SEARCH',
    summary: 'Service-directory search is available inside IZAKHONO ONE. Full African-first web, local, business, product and content discovery remains gated until its approved providers, indexing and source permissions pass production tests.',
    next: 'Verify the search provider, source registry, freshness controls and safe result delivery.'
  },
  connecta: {
    title: 'CONNECTA',
    summary: 'The CONNECTA contract covers profiles, feeds, communities and messaging. The runtime still requires its production adapter; social publishing, messaging and community writes are not enabled from this workspace.',
    next: 'Complete identity, profile, feed, messaging, moderation and recovery tests before enabling community actions.'
  },
  ai: {
    title: 'ONE AI',
    summary: 'Device Mode is available for compatible WebGPU browsers. The sovereign server model runtime is not yet connected, so the main chat reports offline and does not silently fall back to an external AI provider.',
    next: 'Provision and independently verify the IZAKHONO-owned inference runtime, model health, privacy boundaries and recovery.'
  },
  cloud: {
    title: 'ONE CLOUD',
    summary: 'The ONE CLOUD contract covers files, documents and workspace collaboration. Its production runtime and permission-safe file operations are not yet verified; this view does not create, change or delete files.',
    next: 'Verify private storage, document operations, sharing permissions, versioning, backups and recovery.'
  },
  commerce: {
    title: 'ONE COMMERCE',
    summary: 'The ONE COMMERCE contract covers catalogues, orders and payments. No payment is initiated here. The customer journey, iKhokha payment confirmation, fulfilment and automatic digital delivery still require end-to-end verification.',
    next: 'Verify product catalogue, order lifecycle, iKhokha-only payment confirmation, refunds and delivery receipts.'
  },
  nav: {
    title: 'IZAKHONO NAV',
    summary: 'The NAV contract covers navigation, safety, fleet and offline capabilities. Live route guidance, emergency response and fleet actions remain disabled until location, routing, safety and offline behaviour are independently tested.',
    next: 'Verify map data, routing accuracy, safety escalation, fleet permissions and offline recovery.'
  },
  fortress: {
    title: 'FORTRESS',
    summary: 'The owner Command Centre is available. The full FORTRESS engine is still in foundation mode, and persistent security audit is not yet verified. Sensitive infrastructure and payment actions remain separately gated.',
    next: 'Complete persistent audit, identity policy, threat detection, approval records and recovery tests.'
  }
};

function makeId() {
  return globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : 'chat-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
}

function loadConversations() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((item) =>
      item && typeof item.id === 'string' && Array.isArray(item.messages)
    ).slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

function titleFor(messages) {
  const first = messages.find((item) => item.role === 'user');
  if (!first) return 'New chat';
  const title = first.content.replace(/\s+/g, ' ').trim();
  return title.length > 38 ? title.slice(0, 38) + '…' : title;
}

function saveConversation() {
  if (!state.activeId || !state.messages.length) return;
  const now = new Date().toISOString();
  const existing = state.conversations.find((item) => item.id === state.activeId);
  const conversationData = {
    id: state.activeId,
    title: titleFor(state.messages),
    messages: state.messages.slice(-MAX_HISTORY),
    updatedAt: now
  };
  if (existing) Object.assign(existing, conversationData);
  else state.conversations.unshift(conversationData);
  state.conversations.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  state.conversations = state.conversations.slice(0, MAX_HISTORY);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.conversations));
  } catch {
    // The current conversation remains usable if device storage is unavailable.
  }
  renderHistory();
}

function renderHistory() {
  chatList.replaceChildren();
  if (!state.conversations.length) {
    const empty = document.createElement('p');
    empty.className = 'history-empty';
    empty.textContent = 'Your recent chats will appear here.';
    chatList.append(empty);
    return;
  }
  for (const item of state.conversations) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'history-item' + (item.id === state.activeId ? ' active' : '');
    button.textContent = item.title || 'New chat';
    button.title = item.title || 'New chat';
    button.addEventListener('click', () => openConversation(item.id));
    chatList.append(button);
  }
}

function renderMessages() {
  messagesElement.replaceChildren();
  for (const message of state.messages) {
    const article = document.createElement('article');
    article.className = 'message message-' + message.role;
    const avatar = document.createElement('div');
    avatar.className = 'message-avatar' + (message.role === 'assistant' ? ' assistant-avatar' : '');
    avatar.textContent = message.role === 'assistant' ? '✦' : 'Y';
    const contentWrap = document.createElement('div');
    contentWrap.className = 'message-wrap';
    const author = document.createElement('div');
    author.className = 'message-author';
    author.textContent = message.role === 'assistant' ? 'IZAKHONO ONE' : 'You';
    const content = document.createElement('div');
    content.className = 'message-content';
    content.textContent = message.content;
    contentWrap.append(author, content);
    article.append(avatar, contentWrap);
    messagesElement.append(article);
  }
  if (state.busy) {
    const typing = document.createElement('div');
    typing.className = 'typing-indicator';
    typing.innerHTML = '<span></span><span></span><span></span><em>IZAKHONO ONE is thinking…</em>';
    messagesElement.append(typing);
  }
  messagesElement.scrollTop = messagesElement.scrollHeight;
}

function syncView() {
  if (state.pillarMode) {
    welcome.hidden = true;
    conversation.hidden = true;
    pillarView.hidden = false;
    composerArea.hidden = true;
    renderHistory();
    return;
  }
  pillarView.hidden = true;
  composerArea.hidden = false;
  const hasMessages = state.messages.length > 0;
  welcome.hidden = hasMessages;
  conversation.hidden = !hasMessages;
  renderMessages();
  renderHistory();
}

function closeSidebar() {
  sidebar.classList.remove('open');
  mobileScrim.hidden = true;
  document.querySelector('#menu-toggle').setAttribute('aria-expanded', 'false');
}

function newChat() {
  if (state.busy) return;
  state.pillarMode = false;
  state.pillarSlug = null;
  window.history.replaceState({}, '', '/');
  if (topbarSubtitle) topbarSubtitle.textContent = 'Your AI assistant';
  document.querySelectorAll('[data-pillar]').forEach((link) => link.removeAttribute('aria-current'));
  state.activeId = makeId();
  state.messages = [];
  input.value = '';
  input.focus();
  closeSidebar();
  syncView();
  updateSendButton();
}

function openConversation(id) {
  if (state.busy) return;
  state.pillarMode = false;
  state.pillarSlug = null;
  window.history.replaceState({}, '', '/');
  if (topbarSubtitle) topbarSubtitle.textContent = 'Your AI assistant';
  document.querySelectorAll('[data-pillar]').forEach((link) => link.removeAttribute('aria-current'));
  const selected = state.conversations.find((item) => item.id === id);
  if (!selected) return;
  state.activeId = selected.id;
  state.messages = selected.messages.map((item) => ({ role: item.role, content: item.content }));
  input.value = '';
  closeSidebar();
  syncView();
  updateSendButton();
}

function updateSendButton() {
  sendButton.disabled = state.busy || !input.value.trim();
  sendButton.querySelector('span:first-child').textContent = state.busy ? 'Working…' : 'Send';
}

function resizeInput() {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 180) + 'px';
  updateSendButton();
}

function setAIStatus(status, detail) {
  const label = status === 'connected' ? 'ONE AI connected' : 'AI not connected';
  statusElement.className = 'ai-status ' + (status === 'connected' ? 'connected' : 'disconnected');
  statusElement.querySelector('span:last-child').textContent = label;
  statusElement.title = detail || label;
}


function requestedPillar() {
  const querySlug = new URLSearchParams(window.location.search).get('service');
  if (PILLAR_INFO[querySlug]) return querySlug;
  const pathSlug = window.location.pathname.replace(/\/+$/, '').split('/').pop();
  return PILLAR_INFO[pathSlug] ? pathSlug : null;
}

function makePillarCard(title, value, detail) {
  const card = document.createElement('article');
  card.className = 'pillar-card';
  const heading = document.createElement('h2');
  heading.textContent = title;
  const valueElement = document.createElement('div');
  valueElement.className = 'pillar-value';
  valueElement.textContent = value;
  const description = document.createElement('p');
  description.textContent = detail;
  card.append(heading, valueElement, description);
  return card;
}

function addPillarAction(label, href, external = false) {
  const link = document.createElement('a');
  link.className = 'pillar-action';
  link.href = href;
  link.textContent = label;
  if (external) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  pillarActions.append(link);
}

function safeServiceUrl(value) {
  const url = String(value || '').trim();
  if (url.startsWith('/')) return url;
  if (/^https:\/\/[a-z0-9.-]+/i.test(url)) return url;
  return null;
}

async function renderSearchDirectory() {
  pillarSearchArea.hidden = false;
  const heading = document.createElement('h2');
  heading.textContent = 'Search the IZAKHONO service directory';
  const intro = document.createElement('p');
  intro.textContent = 'Find available products, workspaces and registered capabilities. This searches the IZAKHONO directory; it is not a claim that the full public web-search engine is live.';
  const formElement = document.createElement('form');
  formElement.className = 'pillar-search-form';
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.placeholder = 'Search services, products or capabilities…';
  searchInput.autocomplete = 'off';
  searchInput.maxLength = 120;
  const button = document.createElement('button');
  button.type = 'submit';
  button.textContent = 'Search';
  const results = document.createElement('div');
  results.className = 'pillar-search-results';
  formElement.append(searchInput, button);
  pillarSearchArea.append(heading, intro, formElement, results);
  formElement.addEventListener('submit', async (event) => {
    event.preventDefault();
    const query = searchInput.value.trim();
    if (!query) {
      results.replaceChildren();
      const empty = document.createElement('p');
      empty.textContent = 'Enter a service or capability to search.';
      results.append(empty);
      return;
    }
    button.disabled = true;
    button.textContent = 'Searching…';
    results.replaceChildren();
    try {
      const response = await fetch('/api/search?q=' + encodeURIComponent(query), { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.results)) throw new Error('Service directory is unavailable.');
      if (!data.results.length) {
        const empty = document.createElement('p');
        empty.textContent = 'No matching services were found.';
        results.append(empty);
      }
      for (const service of data.results) {
        const item = document.createElement('article');
        item.className = 'pillar-search-result';
        const name = document.createElement('strong');
        name.textContent = service.name || service.slug || 'IZAKHONO service';
        const description = document.createElement('p');
        description.textContent = service.description || 'Registered IZAKHONO capability.';
        const meta = document.createElement('small');
        meta.textContent = (service.category || 'Service') + ' · ' + (service.status || 'not verified');
        item.append(name, description, meta);
        const href = safeServiceUrl(service.publicUrl);
        if (href) {
          const link = document.createElement('a');
          link.href = href;
          link.textContent = href.startsWith('https://') ? 'Open service' : 'Open workspace';
          if (href.startsWith('https://')) {
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
          }
          item.append(link);
        }
        results.append(item);
      }
    } catch (error) {
      const failure = document.createElement('p');
      failure.textContent = error.message || 'Service directory search failed.';
      results.append(failure);
    } finally {
      button.disabled = false;
      button.textContent = 'Search';
    }
  });
}

async function renderPillarRoute() {
  const slug = requestedPillar();
  if (!slug) return;
  state.pillarMode = true;
  state.pillarSlug = slug;
  if (topbarSubtitle) topbarSubtitle.textContent = 'Pillar workspace';
  document.querySelectorAll('[data-pillar]').forEach((link) => {
    if (link.dataset.pillar === slug) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  pillarTitle.textContent = PILLAR_INFO[slug].title;
  pillarDescription.textContent = 'Loading service contract…';
  pillarStatus.textContent = 'Checking runtime…';
  pillarSummary.textContent = PILLAR_INFO[slug].summary;
  pillarCards.replaceChildren();
  pillarActions.replaceChildren();
  pillarSearchArea.replaceChildren();
  pillarSearchArea.hidden = true;
  pillarFootnote.textContent = '';
  syncView();
  closeSidebar();
  try {
    const [pillarResponse, runtimeResponse] = await Promise.all([
      fetch('/api/pillars', { cache: 'no-store' }),
      fetch('/api/runtime', { cache: 'no-store' })
    ]);
    const [pillarData, runtimeData] = await Promise.all([pillarResponse.json(), runtimeResponse.json()]);
    if (!pillarResponse.ok || !Array.isArray(pillarData.pillars)) throw new Error('Pillar contract service is unavailable.');
    const pillar = pillarData.pillars.find((item) => item.service === slug);
    if (!pillar) throw new Error('Pillar contract was not found.');
    const runtime = Array.isArray(runtimeData.runtime)
      ? runtimeData.runtime.find((item) => item.service_slug === slug)
      : null;
    const runtimeState = runtime?.state || pillar.status || 'unknown';
    const runtimeHealth = runtime?.health || 'unknown';
    pillarDescription.textContent = pillar.description || 'IZAKHONO ONE service workspace.';
    pillarStatus.textContent = runtimeState.toUpperCase() + ' · ' + runtimeHealth.toUpperCase();
    pillarStatus.className = 'pillar-status';
    pillarCards.append(
      makePillarCard('Runtime state', runtimeState, 'Health: ' + runtimeHealth + ' · Version: ' + (runtime?.version || 'not reported')),
      makePillarCard('Execution gate', pillar.execution || 'not reported', 'Read-only contract: ' + (pillar.readOnly ? 'yes' : 'no') + '. Production actions remain gated until the adapter and its security tests are verified.'),
      makePillarCard('Registered capabilities', (pillar.capabilities || []).length + ' capabilities', (pillar.capabilities || []).join(' · ') || 'No capabilities registered.'),
      makePillarCard('Next completion gate', 'Verification required', PILLAR_INFO[slug].next)
    );
    if (slug === 'search') await renderSearchDirectory();
    if (slug === 'ai') {
      try {
        const response = await fetch('/api/chat/health', { cache: 'no-store' });
        const health = await response.json();
        pillarCards.append(makePillarCard('Sovereign server AI', health.status || 'offline', health.publicMessage || health.message || 'The approved owned model runtime is not connected. Device Mode is available as the local fallback.'));
      } catch {
        pillarCards.append(makePillarCard('Sovereign server AI', 'offline', 'The server AI health endpoint could not be reached. Device Mode remains available.'));
      }
      addPillarAction('Open ONE AI · Device Mode', 'https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one-device-ai', true);
    }
    if (slug === 'fortress') {
      try {
        const response = await fetch('/api/fortress', { cache: 'no-store' });
        const fortress = await response.json();
        pillarCards.append(makePillarCard('Security audit', fortress.audit?.persistent ? 'Persistent audit enabled' : 'Persistent audit not verified', 'Mode: ' + (fortress.mode || 'unknown') + ' · Side effects: ' + (fortress.sideEffects === false ? 'disabled' : 'not verified')));
      } catch {
        pillarCards.append(makePillarCard('Security audit', 'Status unavailable', 'Open the owner Command Centre for the latest control-plane overview.'));
      }
    }
    addPillarAction('Open Owner Command Centre', './command.html');
    const source = runtimeData.source || 'unknown';
    const access = runtimeData.persistence?.access || 'not connected';
    pillarFootnote.textContent = 'Runtime source: ' + source + ' · Access: ' + access + '. Foundation or unknown states are not production approvals.';
  } catch (error) {
    pillarStatus.textContent = 'STATUS UNAVAILABLE';
    pillarSummary.textContent = error.message || 'The pillar status could not be loaded.';
    pillarCards.append(makePillarCard('Status', 'Not verified', 'The platform will not enable actions when its service contract or runtime status cannot be read.'));
    addPillarAction('Open Owner Command Centre', './command.html');
  }
}

async function checkAIStatus() {
  try {
    const response = await fetch('/api/chat/health', { cache: 'no-store' });
    const data = await response.json();
    setAIStatus(data.status, data.status === 'connected'
      ? 'Connected to the approved IZAKHONO local AI runtime.'
      : data.status === 'model_missing'
        ? 'The approved local model is not installed yet.'
        : 'The approved AI runtime is not reachable. No external provider fallback is used.');
  } catch {
    setAIStatus('offline', 'The ONE AI status service could not be reached.');
  }
}

function modelContext() {
  let total = 0;
  const selected = [];
  for (let index = state.messages.length - 1; index >= 0 && selected.length < 20; index -= 1) {
    const item = state.messages[index];
    if (total + item.content.length > 30000) break;
    selected.unshift(item);
    total += item.content.length;
  }
  return selected;
}

async function sendMessage(text) {
  const content = String(text || '').trim();
  if (!content || state.busy) return;
  if (!state.activeId) state.activeId = makeId();
  state.messages.push({ role: 'user', content });
  input.value = '';
  resizeInput();
  state.busy = true;
  syncView();
  updateSendButton();
  saveConversation();

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: modelContext() }),
      cache: 'no-store'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok || typeof data.message !== 'string') {
      const explanation = data.message || (response.status === 503
        ? 'ONE AI is not connected to its approved model runtime yet. Your message has not been sent to another provider.'
        : 'I could not complete that request. Please try again.');
      state.messages.push({ role: 'assistant', content: explanation });
    } else {
      state.messages.push({ role: 'assistant', content: data.message });
      setAIStatus('connected', 'Connected to the approved IZAKHONO local AI runtime.');
    }
  } catch {
    state.messages.push({
      role: 'assistant',
      content: 'I could not reach ONE AI. Please check the connection and try again. Your message has not been sent to another provider.'
    });
  } finally {
    state.busy = false;
    syncView();
    updateSendButton();
    saveConversation();
    input.focus();
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  sendMessage(input.value);
});

input.addEventListener('input', resizeInput);
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    if (!sendButton.disabled) form.requestSubmit();
  }
});

document.querySelectorAll('[data-prompt]').forEach((button) => {
  button.addEventListener('click', () => {
    if (state.pillarMode) newChat();
    input.value = button.dataset.prompt || '';
    resizeInput();
    input.focus();
    closeSidebar();
  });
});

document.querySelector('#new-chat').addEventListener('click', newChat);
document.querySelector('#new-chat-top').addEventListener('click', newChat);
document.querySelector('#return-to-assistant').addEventListener('click', newChat);
document.querySelector('#clear-history').addEventListener('click', () => {
  if (!state.conversations.length || !window.confirm('Clear chat history saved on this device?')) return;
  state.conversations = [];
  state.activeId = null;
  state.messages = [];
  try { localStorage.removeItem(STORAGE_KEY); } catch {}
  syncView();
  updateSendButton();
});
document.querySelector('#menu-toggle').addEventListener('click', () => {
  sidebar.classList.add('open');
  mobileScrim.hidden = false;
  document.querySelector('#menu-toggle').setAttribute('aria-expanded', 'true');
});
document.querySelector('#sidebar-close').addEventListener('click', closeSidebar);
mobileScrim.addEventListener('click', closeSidebar);

renderHistory();
syncView();
updateSendButton();
checkAIStatus();
renderPillarRoute();
