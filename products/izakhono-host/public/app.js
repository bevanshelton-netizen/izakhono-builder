const $ = (selector) => document.querySelector(selector);
const state = { secret: sessionStorage.getItem('iz_host_secret') || '', connected: false };
const esc = (value) => String(value ?? '—');
function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined && text !== null) element.textContent = String(text);
  if (className) element.className = className;
  return element;
}
function cell(row, value, className) { row.append(node('td', value, className)); }
function statusLabel(value) {
  const raw = String(value || 'unknown').toLowerCase();
  const label = raw.replaceAll('_',' ');
  const cls = ['verified','active','paid','ready'].includes(raw) ? 'good' : ['failed','suspended','expired'].includes(raw) ? 'bad' : 'pending';
  return node('span', label, 'statusTag ' + cls);
}
function setStatus(label, ready=false) {
  const pill = $('#status');
  pill.textContent = label;
  pill.dataset.state = ready ? 'ready' : 'locked';
  $('#runtimeState').textContent = ready ? 'Control plane connected · owner authenticated' : 'Waiting for owner connection';
}
function headers() { return { 'x-host-admin-secret': state.secret }; }
async function api(path, options={}) {
  const response = await fetch(path, { ...options, headers: { 'content-type':'application/json', ...headers(), ...(options.headers || {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed (' + response.status + ')');
  return data;
}
function renderMetrics(metrics={}) {
  const labels = [['customers','Customers'],['domains','Domains'],['sites','Websites'],['active_jobs','Active jobs'],['unpaid_invoices','Unpaid invoices']];
  const host = $('#metrics'); host.replaceChildren();
  for (const [key,label] of labels) {
    const card = node('div', undefined, 'metric');
    card.append(node('b', Number(metrics[key] || 0)), node('span', label));
    host.append(card);
  }
}
function renderDomains(domains=[]) {
  const body = $('#domains'); body.replaceChildren();
  if (!domains.length) { const row=node('tr'); cell(row,'No domains have been onboarded yet.','empty'); const td=row.firstChild; td.colSpan=6; body.append(row); return; }
  for (const domain of domains) {
    const row=node('tr');
    cell(row,domain.domain,'domainName');
    cell(row,domain.customer_name);
    const registrar=node('td'); registrar.append(node('div',domain.registrar || 'Not assigned'), statusLabel(domain.registrar_status)); row.append(registrar);
    const dns=node('td'); dns.append(node('div',domain.dns_provider || 'Not assigned'), statusLabel(domain.dns_status)); row.append(dns);
    const site=node('td'); site.append(node('div',domain.site_status || 'Not provisioned'), statusLabel(domain.ssl_status || 'pending')); row.append(site);
    const renewal=node('td'); renewal.append(node('div',domain.expires_at ? new Date(domain.expires_at).toLocaleDateString() : 'Expiry not recorded'), node('small',domain.auto_renew ? 'Auto-renew on' : 'Auto-renew off')); row.append(renewal);
    body.append(row);
  }
}
function renderZones(zones=[]) {
  const body=$('#zones'); body.replaceChildren();
  if(!zones.length){const row=node('tr');cell(row,'No zones have been created in the IZAKHONO DNS control plane.','empty');row.firstChild.colSpan=6;body.append(row);return;}
  for(const zone of zones){
    const row=node('tr');cell(row,zone.zone_name,'domainName');const state=node('td');state.append(statusLabel(zone.status));row.append(state);
    cell(row,zone.serial);cell(row,zone.primary_nameserver);cell(row,zone.secondary_nameserver);
    cell(row,Number(zone.enabled_records||0)+' / '+Number(zone.record_count||0)+' enabled');body.append(row);
  }
}
function renderCustomer(latest={}) {
  const host=$('#customer'); host.replaceChildren();
  const values=[
    ['Customer',latest.customer?.legal_name],['Domain',latest.domain?.domain],['Registrar',latest.domain?.registrar],
    ['Registrar status',latest.domain?.registrar_status],['DNS provider',latest.domain?.dns_provider],
    ['DNS status',latest.domain?.dns_status],['Website status',latest.site?.status],['SSL status',latest.site?.ssl_status]
  ];
  const table=node('table'); const tbody=node('tbody');
  for(const [label,value] of values){const row=node('tr');cell(row,label);cell(row,esc(value));tbody.append(row);}
  table.append(tbody);host.append(table);
}
function renderJobs(items=[]) {
  const host=$('#jobs'); host.replaceChildren();
  if(!items.length){host.append(node('p','No provisioning jobs.','muted'));return;}
  for(const item of items){
    const card=node('article',undefined,'job');
    card.append(node('strong',item.job_type),node('span',(item.provider || 'provider pending')+' · '+(item.status || 'unknown')),node('small',item.target_id || 'No target'));
    const run=node('button','Run / verify','smallButton');run.type='button';run.disabled=['verified','paused'].includes(item.status);
    run.addEventListener('click',()=>runJob(item));card.append(run);host.append(card);
  }
}
async function loadDashboard() {
  const [dashboard, domainData, jobData, dnsData] = await Promise.all([api('/api/dashboard'),api('/api/domains'),api('/api/jobs'),api('/api/dns/zones')]);
  renderMetrics(dashboard.metrics);renderCustomer(dashboard.latest);renderDomains(domainData.domains);renderJobs(jobData.jobs);renderZones(dnsData.zones);
  setStatus('ENGINE CONNECTED',true);
}
async function connect() {
  const supplied=$('#adminSecret').value.trim();
  if(supplied) state.secret=supplied;
  if(!state.secret){setStatus('ACCESS KEY REQUIRED');return;}
  try { await loadDashboard();sessionStorage.setItem('iz_host_secret',state.secret);state.connected=true;$('#adminSecret').value='';$('#adminSecret').placeholder='Owner session connected'; }
  catch(error){state.connected=false;sessionStorage.removeItem('iz_host_secret');state.secret='';setStatus('AUTHENTICATION FAILED');$('#formMsg').textContent=error.message;}
}
async function runJob(item) {
  const id=item.id;
  const operation=String(item.job_type||'infrastructure').replaceAll('_',' ');
  const target=String(item.target_id||'unspecified target');
  const provider=String(item.provider||'provider not assigned');
  const warning=['dns_apply','site_provision','domain_register','mailbox_provision'].includes(item.job_type)
    ? '\\n\\nThis may change provider or hosting infrastructure. Confirm the target and authorisation before continuing.'
    : '\\n\\nReview the job details before continuing.';
  if(!window.confirm('Run '+operation+'?\\nProvider: '+provider+'\\nTarget: '+target+warning)) return;
  $('#formMsg').textContent='Running job…';
  try { const result=await api('/api/jobs/'+encodeURIComponent(id)+'/run',{method:'POST'});$('#formMsg').textContent='Job '+id+': '+result.status;await loadDashboard(); }
  catch(error){$('#formMsg').textContent=error.message;}
}
$('#connect').addEventListener('click',connect);
$('#adminSecret').addEventListener('keydown',event=>{if(event.key==='Enter')connect();});
$('#refresh').addEventListener('click',()=>loadDashboard().catch(error=>setStatus('REFRESH FAILED')));
$('#onboard').addEventListener('submit',async event=>{
  event.preventDefault();$('#formMsg').textContent='Creating internal records…';
  const payload=Object.fromEntries(new FormData(event.currentTarget));
  try{
    const result=await api('/api/onboard',{method:'POST',body:JSON.stringify(payload)});
    $('#formMsg').textContent='Internal onboarding created. Invoice '+result.invoice_number+' · setup R'+result.amount_zar+' · monthly R'+result.monthly_zar+'. No domain purchase or public DNS change has occurred.';
    event.currentTarget.reset();await loadDashboard();
  }catch(error){$('#formMsg').textContent=error.message;}
});
setStatus(state.secret ? 'SESSION FOUND · CONNECT' : 'AUTH REQUIRED');
if(state.secret){$('#adminSecret').placeholder='Owner access key saved for this session';}
