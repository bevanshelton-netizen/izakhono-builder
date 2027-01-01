(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  let accessToken = '';
  let connected = false;
  const api = async (path, options = {}) => {
    if (!accessToken) throw new Error('Connect with an authorised IZAKHONO AUTH token first.');
    const response = await fetch(path, {
      ...options,
      headers: { 'Accept':'application/json', ...(options.body ? {'Content-Type':'application/json'} : {}), 'Authorization':'Bearer ' + accessToken, ...(options.headers || {}) },
      credentials: 'same-origin',
      cache: 'no-store'
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || payload.error || 'Request failed (' + response.status + ').');
    return payload;
  };
  const safe = (value) => String(value ?? '');
  const cell = (value, secondary = '') => '<td><span></span></td>';
  const setRows = (selector, rows, columns, empty) => {
    const body = $(selector);
    body.replaceChildren();
    if (!rows.length) {
      const tr = document.createElement('tr'), td = document.createElement('td');
      td.colSpan = columns; td.className = 'empty'; td.textContent = empty; tr.append(td); body.append(tr); return;
    }
    for (const row of rows) {
      const tr = document.createElement('tr');
      for (const value of row) {
        const td = document.createElement('td');
        if (value && typeof value === 'object' && value.badge) {
          const span = document.createElement('span'); span.className = 'pill ' + (value.badge === 'PROSPECT' ? 'prospect' : ''); span.textContent = value.text; td.append(span);
        } else {
          td.textContent = safe(value);
        }
        tr.append(td);
      }
      body.append(tr);
    }
  };
  const date = (value) => value ? new Date(value).toLocaleDateString() : '—';
  const money = (minor, currency) => {
    const amount = Number(minor);
    if (!Number.isSafeInteger(amount) || !currency) return '—';
    try { return new Intl.NumberFormat(undefined,{style:'currency',currency}).format(amount/100); } catch { return currency + ' ' + (amount/100).toFixed(2); }
  };
  async function refresh() {
    $('#workspace-message').textContent = 'Refreshing authorised records…';
    const results = await Promise.allSettled([
      api('/api/admin/owner-summary'), api('/api/admin/enquiries'), api('/api/admin/suppliers'), api('/api/admin/bookings')
    ]);
    const [summaryResult, enquiryResult, supplierResult, bookingResult] = results;
    const s = summaryResult.status === 'fulfilled' ? (summaryResult.value.summary || {}) : {};
    $('#metric-suppliers').textContent = s.suppliers ?? '—';
    $('#metric-packages').textContent = s.packages ?? '—';
    $('#metric-bookings').textContent = s.bookings ?? '—';
    $('#metric-confirmed').textContent = s.confirmed_bookings ?? '—';
    if (enquiryResult.status === 'fulfilled') {
      const es = enquiryResult.value.enquiries || [];
      $('#enquiry-count').textContent = es.length;
      setRows('#enquiries-body', es.map(x => [x.name + ' · ' + x.email, x.sport, [x.destination,x.tier].filter(Boolean).join(' · ') || 'Not specified', date(x.created_at)]), 4, 'No enquiries recorded.');
    } else {
      $('#enquiry-count').textContent = '—';
      setRows('#enquiries-body', [], 4, 'This account does not have enquiry access, or the enquiry service is unavailable.');
    }
    if (supplierResult.status === 'fulfilled') {
      const ss = supplierResult.value.suppliers || [];
      $('#supplier-count').textContent = ss.length;
      setRows('#suppliers-body', ss.map(x => [x.trading_name || x.legal_name, x.category, x.country_code || '—', {badge:true,text:x.status}, date(x.created_at)]), 5, 'No suppliers recorded.');
    } else {
      $('#supplier-count').textContent = '—';
      setRows('#suppliers-body', [], 5, 'This account does not have supplier access, or the supplier service is unavailable.');
    }
    if (bookingResult.status === 'fulfilled') {
      const bs = bookingResult.value.bookings || [];
      $('#booking-count').textContent = bs.length;
      setRows('#bookings-body', bs.map(x => [x.customer_name, x.package_name, safe(x.party_size), money(Number(x.total_minor),x.currency), {badge:true,text:x.status}]), 5, 'No booking records.');
    } else {
      $('#booking-count').textContent = '—';
      setRows('#bookings-body', [], 5, 'This account does not have booking access, or the booking service is unavailable.');
    }
    const failures = results.filter(x => x.status === 'rejected').length;
    $('#workspace-message').textContent = failures
      ? 'Some panels are unavailable for this role or service. The API enforces permissions independently for every request.'
      : 'Records refreshed. All data is returned by the authorised tenant-scoped API.';
  }
  function disconnect(message = 'Disconnected. The access token has been cleared from page memory.') {
    accessToken = ''; connected = false;
    $('#workspace').hidden = true; $('#disconnect').disabled = true; $('#connection-state').textContent = 'NOT CONNECTED';
    $('#auth-message').textContent = message;
    $('#access-token').value = '';
  }
  $('#connect-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const candidate = $('#access-token').value.trim();
    if (!candidate) return;
    accessToken = candidate; $('#access-token').value = '';
    $('#auth-message').textContent = 'Verifying identity and tenant access…';
    try {
      await api('/api/health');
      await Promise.any([api('/api/admin/enquiries'),api('/api/admin/suppliers'),api('/api/admin/bookings'),api('/api/admin/owner-summary')]);
      connected = true; $('#workspace').hidden = false; $('#disconnect').disabled = false;
      $('#connection-state').textContent = 'CONNECTED'; $('#auth-message').textContent = 'Authenticated. Token remains in memory only; disconnect or close this page to clear it.';
      await refresh();
    } catch (error) { disconnect(error.message); }
  });
  $('#disconnect').addEventListener('click', () => disconnect());
  $('#refresh').addEventListener('click', refresh);
  document.querySelectorAll('.tab').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('active', tab === button));
    ['enquiries','suppliers','bookings'].forEach(name => $('#panel-' + name).hidden = name !== button.dataset.panel);
  }));
  $('#supplier-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = Object.fromEntries(form.entries());
    if (!payload.country_code) delete payload.country_code;
    try {
      const result = await api('/api/admin/suppliers', {method:'POST',body:JSON.stringify(payload)});
      $('#workspace-message').textContent = 'Supplier prospect created: ' + result.supplier.id + '. Status: PROSPECT; verification and approval remain separate.';
      event.currentTarget.reset(); await refresh();
    } catch (error) { $('#workspace-message').textContent = error.message; }
  });
  window.addEventListener('pagehide', () => { accessToken = ''; });
})();