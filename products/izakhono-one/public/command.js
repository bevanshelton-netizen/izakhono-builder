const $ = (selector) => document.querySelector(selector);
let pendingJobIdempotencyKey = null;
let pendingJobFingerprint = null;
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
const pillarNames = {
  search: ["IZAKHONO SEARCH", "African-first discovery and search", "⌕"],
  connecta: ["CONNECTA", "Community, messaging and connections", "◉"],
  ai: ["ONE AI", "Personal and business intelligence", "✦"],
  cloud: ["ONE CLOUD", "Files and collaborative workspace", "☁"],
  commerce: ["ONE COMMERCE", "Storefronts, payments and commerce", "◇"],
  nav: ["IZAKHONO NAV", "Mobility, navigation and safety", "⌖"],
  fortress: ["FORTRESS", "Identity, policy and security controls", "◆"]
};

function setPill(element, label, state = "unknown") {
  element.textContent = label;
  element.className = "status-pill " + state;
}
function displayState(state) {
  if (state === "verified" || state === "executable" || state === "healthy") return "ready";
  if (state === "failed" || state === "unhealthy" || state === "offline") return "failed";
  return "pending";
}
async function edgeRequest(body) {
  const config = window.IZAKHONO_SUPABASE_CONFIG || {};
  const sessionKey = "izakhono-one:owner-session:v1";
  let session = null;
  try { session = JSON.parse(sessionStorage.getItem(sessionKey) || "null"); } catch {}
  if (!config.url || !config.publishableKey || !session?.access_token) throw new Error("A verified owner session and Supabase configuration are required.");
  let root = String(config.url || "");
  while (root.endsWith("/")) root = root.slice(0, -1);
  const response = await fetch(root + "/functions/v1/izakhono-one-api", {
    method:"POST",
    headers:{apikey:config.publishableKey,authorization:"Bearer "+session.access_token,"content-type":"application/json",accept:"application/json"},
    body:JSON.stringify(body),cache:"no-store"
  });
  const data = await response.json().catch(()=>({}));
  if(!response.ok||!data.ok) throw new Error(data.error||data.reason||"Owner API returned "+response.status);
  return data;
}
async function getJson() { return edgeRequest({action:"command_overview"}); }
async function nodeControl(path,method="GET",payload={}) { return edgeRequest({action:"node_control",path,method,payload}); }

function renderNodeOperations(fleet,queue) {
  const nodeList=$("#node-list"),jobList=$("#job-list"),select=$("#job-node-select");
  nodeList.replaceChildren();jobList.replaceChildren();select.replaceChildren();
  const nodesAvailable=!!fleet?.available,queueAvailable=!!queue?.available;
  const nodes=Array.isArray(fleet?.nodes)?fleet.nodes:[];
  if(!nodesAvailable){const p=document.createElement("p");p.className="ops-empty";p.textContent="Node registry unavailable. Confirm the node-control database migration and backend access.";nodeList.append(p);}
  else if(!nodes.length){const p=document.createElement("p");p.className="ops-empty";p.textContent="No software nodes are registered yet. Register an authorised node, install its one-time agent token and complete its security review.";nodeList.append(p);}
  for(const node of nodes){
    const card=document.createElement("article");card.className="ops-card";
    const title=document.createElement("strong");title.textContent=node.node_id;
    const details=document.createElement("p");
    const seen=node.last_seen_at?new Date(node.last_seen_at).toLocaleString():"No heartbeat received";
    details.textContent="State: "+(node.state||"unknown")+" · Health: "+(node.health||"unknown")+" · Security: "+(node.security_posture||"unknown")+" · Last heartbeat: "+seen;
    const attestation=node.metadata?.security_attestation;
    if(attestation?.status==="owner_attested")details.textContent+=" · Owner-attested; not independently verified";
    card.append(title,details);
    const actions=document.createElement("div");actions.className="ops-card-actions";
    if(node.security_posture!=="ready"&&!["draining","offline"].includes(node.state)){
      const attest=document.createElement("button");attest.type="button";attest.textContent="Complete security review";
      attest.addEventListener("click",async()=>{
        const confirmed=window.confirm("Confirm that this node has been checked for: non-root runtime; strong control token; dedicated node token; HTTPS-only outbound agent; loopback-only inbound binding; typed task allowlist; no shell execution; persistent data volume; bounded logs. This records an owner attestation, not independent verification.");
        if(!confirmed)return;attest.disabled=true;
        try{await nodeControl("/api/nodes/"+encodeURIComponent(node.node_id)+"/security","POST",{attestation:{non_root_runtime:true,strong_node_control_token:true,dedicated_agent_token:true,https_outbound_only:true,loopback_ingress:true,typed_task_allowlist:true,no_shell_execution:true,persistent_volume:true,bounded_logs:true}});await refresh();}
        catch(error){$("#node-register-message").textContent=String(error.message||error);attest.disabled=false;}
      });
      actions.append(attest);
    }
    const rotate=document.createElement("button");rotate.type="button";rotate.textContent="Rotate agent token";
    rotate.addEventListener("click",async()=>{
      const confirmed=window.confirm("Rotate the node's credential now? The currently installed token will stop working immediately. You must update NODE01_AGENT_TOKEN in the node's secret store.");
      if(!confirmed)return;rotate.disabled=true;
      try{
        const result=await nodeControl("/api/nodes/"+encodeURIComponent(node.node_id)+"/agent-token","POST",{});
        $("#node-token-value").value=result.node_token||"";$("#node-token-panel").hidden=!result.node_token;
        $("#node-register-message").textContent="New token issued once. Update this node's secret store before its next heartbeat.";
      }catch(error){$("#node-register-message").textContent=String(error.message||error);rotate.disabled=false;}
    });
    actions.append(rotate);
    const revoke=document.createElement("button");revoke.type="button";revoke.textContent="Revoke agent token";
    revoke.addEventListener("click",async()=>{
      const confirmed=window.confirm("Revoke this node's active agent token? It will immediately lose gateway access until a new token is issued.");
      if(!confirmed)return;revoke.disabled=true;
      try{const result=await nodeControl("/api/nodes/"+encodeURIComponent(node.node_id)+"/agent-token/revoke","POST",{});$("#node-register-message").textContent=result.revoked?"Agent token revoked. The node can no longer authenticate.":"No active agent credential was found for this node.";await refresh();}
      catch(error){$("#node-register-message").textContent=String(error.message||error);revoke.disabled=false;}
    });
    actions.append(revoke);
    if(actions.childNodes.length)card.append(actions);
    nodeList.append(card);
    const fresh=node.last_seen_at&&Date.now()-Date.parse(node.last_seen_at)<90_000;
    if(node.state==="ready"&&node.health==="healthy"&&node.security_posture==="ready"&&fresh){
      const option=document.createElement("option");option.value=node.node_id;option.textContent=node.node_id;select.append(option);
    }
  }
  if(!select.options.length){const option=document.createElement("option");option.value="";option.textContent="No healthy, security-approved nodes";select.append(option);}
  $("#job-submit-form").querySelector("button").disabled=!queueAvailable||!select.value;
  if(!queueAvailable){const p=document.createElement("p");p.className="ops-empty";p.textContent="Shared job queue is not available. Apply the reviewed NODE01 job migration before submitting work.";jobList.append(p);}
  else {
    const jobs=Array.isArray(queue?.jobs)?queue.jobs:[];
    if(!jobs.length){const p=document.createElement("p");p.className="ops-empty";p.textContent="No shared jobs have been submitted.";jobList.append(p);}
    for(const job of jobs){
      const card=document.createElement("article");card.className="ops-card";
      const title=document.createElement("strong");title.textContent=job.task+" · "+job.status;
      const details=document.createElement("p");details.textContent="Node: "+job.node_id+" · Job: "+job.id+" · Attempts: "+(job.attempts||0)+"/"+(job.max_attempts||3);
      card.append(title,details);
      const actions=document.createElement("div");actions.className="ops-card-actions";
      if(job.status==="awaiting_approval"){
        const approve=document.createElement("button");approve.type="button";approve.textContent="Approve job";
        approve.addEventListener("click",async()=>{approve.disabled=true;try{await nodeControl("/api/jobs/"+job.id+"/approve","POST",{});await refresh();}catch(e){$("#job-submit-message").textContent=String(e.message||e);approve.disabled=false;}});
        actions.append(approve);
      }
      if(["submitted","awaiting_approval","queued"].includes(job.status)){
        const cancel=document.createElement("button");cancel.type="button";cancel.textContent="Cancel";
        cancel.addEventListener("click",async()=>{cancel.disabled=true;try{await nodeControl("/api/jobs/"+job.id+"/cancel","POST",{});await refresh();}catch(e){$("#job-submit-message").textContent=String(e.message||e);cancel.disabled=false;}});
        actions.append(cancel);
      }
      if(actions.childNodes.length)card.append(actions);
      jobList.append(card);
    }
  }
}

function renderPillars(runtimeRows, contractRows) {
  const grid = $("#pillar-grid");
  grid.replaceChildren();
  const runtime = new Map(runtimeRows.map((row) => [row.service_slug, row]));
  const contracts = new Map(contractRows.map((row) => [row.service_slug, row]));
  for (const [slug, [name, description, icon]] of Object.entries(pillarNames)) {
    const current = runtime.get(slug) || {};
    const contract = contracts.get(slug);
    const state = String(current.state || "unknown").toLowerCase();
    const health = String(current.health || "unknown").toLowerCase();
    const card = document.createElement("article");
    card.className = "pillar-card";
    const head = document.createElement("div");
    head.className = "pillar-card-head";
    const mark = document.createElement("span");
    mark.className = "pillar-icon";
    mark.textContent = icon;
    const title = document.createElement("h3");
    title.textContent = name;
    head.append(mark, title);
    const copy = document.createElement("p");
    copy.textContent = contract ? description : description + " · contract not returned";
    const meta = document.createElement("div");
    meta.className = "pillar-meta";
    const pill = document.createElement("span");
    setPill(pill, state.toUpperCase(), displayState(state));
    const healthText = document.createElement("span");
    healthText.className = "pillar-health";
    healthText.textContent = "Health: " + health;
    meta.append(pill, healthText);
    card.append(head, copy, meta);
    grid.append(card);
  }
}
async function refresh() {
  $("#refresh-command").disabled = true;
  $("#command-message").textContent = "Checking available endpoints…";
  try {
    const overview = await getJson();
    const { health, contracts, runtime, builder, flow, fortress } = overview;
    renderNodeOperations(overview.node_fleet,overview.job_queue);
    $("#core-status").textContent = health.status === "ok" ? "REACHABLE" : "UNHEALTHY";
    $("#core-detail").textContent = health.status === "ok" ? "ONE health endpoint responded" : "Health response needs review";
    $("#pillar-count").textContent = String(contracts.contracts?.length ?? 0);
    const executable = (runtime.runtime || []).filter((item) =>
      ["verified", "executable"].includes(String(item.state).toLowerCase()) &&
      String(item.health).toLowerCase() === "healthy"
    ).length;
    $("#executable-count").textContent = String(executable);
    $("#last-check").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    renderPillars(runtime.runtime || [], contracts.contracts || []);
    $("#builder-state").textContent = builder.internalHealthConfigured
      ? "Internal route is configured; upstream health still requires an independent check."
      : "Native Builder bridge exists; no internal health route is configured.";
    setPill($("#builder-badge"), builder.internalHealthConfigured ? "ROUTE CONFIGURED" : "FOUNDATION", builder.internalHealthConfigured ? "pending" : "unknown");
    $("#flow-state").textContent = flow.internalHealthConfigured
      ? "Internal route is configured; upstream health still requires an independent check."
      : "FLOW bridge exists; no internal health route is configured.";
    setPill($("#flow-badge"), flow.internalHealthConfigured ? "ROUTE CONFIGURED" : "FOUNDATION", flow.internalHealthConfigured ? "pending" : "unknown");
    const auditPersistent = fortress.audit?.persistent === true;
    $("#fortress-state").textContent = "Policy mode: " + String(fortress.mode || "unknown") + ". Persistent audit: " + (auditPersistent ? "enabled" : "not verified") + ".";
    setPill($("#fortress-badge"), auditPersistent ? "AUDIT PERSISTENT" : "PREPARE ONLY", auditPersistent ? "ready" : "pending");
    $("#command-message").textContent = executable + " of " + (runtime.runtime || []).length + " pillars meet the reported executable + healthy condition.";
  } catch (error) {
    $("#core-status").textContent = "UNAVAILABLE";
    $("#core-detail").textContent = "One or more status endpoints could not be read";
    $("#command-message").textContent = "Status refresh incomplete. " + String(error.message || error);
    $("#pillar-grid").replaceChildren();
    const message = document.createElement("p");
    message.className = "command-error";
    message.textContent = "The overview could not verify all platform endpoints. No service has been marked ready.";
    $("#pillar-grid").append(message);
  } finally {
    $("#refresh-command").disabled = false;
  }
}

$("#node-register-form").addEventListener("submit",async event=>{
 event.preventDefault();
 const button=event.currentTarget.querySelector("button");button.disabled=true;
 $("#node-register-message").textContent="Registering node and issuing its one-time credential…";
 $("#node-token-panel").hidden=true;$("#node-token-value").value="";
 try{
  const payload={node_id:$("#register-node-id").value.trim(),environment:$("#register-node-environment").value,runtime_version:$("#register-node-version").value.trim(),capabilities:["node.inspect","workspace.create","jobs.durable","jobs.remote"]};
  const result=await nodeControl("/api/nodes/register","POST",payload);
  $("#node-register-message").textContent="Node registered. Its security posture remains pending until an authorised review is completed.";
  if(result.node_token){$("#node-token-value").value=result.node_token;$("#node-token-panel").hidden=false;}
  await refresh();
 }catch(error){$("#node-register-message").textContent=String(error.message||error);}
 finally{button.disabled=false;}
});
$("#copy-node-token").addEventListener("click",async()=>{
 const token=$("#node-token-value").value;if(!token)return;
 try{await navigator.clipboard.writeText(token);$("#node-register-message").textContent="One-time token copied. Store it in the node's secret manager now.";}
 catch{$("#node-register-message").textContent="Copy was blocked by the browser. Select the token field and copy it manually.";}
});
$("#job-task-select").addEventListener("change",()=>{
 const workspace=$("#job-task-select").value==="workspace.create";
 $("#job-workspace-label").hidden=!workspace;$("#job-workspace-name").hidden=!workspace;$("#job-workspace-name").required=workspace;
});
$("#job-submit-form").addEventListener("submit",async event=>{
 event.preventDefault();const button=event.currentTarget.querySelector("button");button.disabled=true;
 $("#job-submit-message").textContent="Submitting typed job to the shared queue…";
 try{
  const task=$("#job-task-select").value;
  const payload={node_id:$("#job-node-select").value,task,input:task==="workspace.create"?{name:$("#job-workspace-name").value.trim()}: {}};
  const fingerprint=JSON.stringify(payload);
  if(fingerprint!==pendingJobFingerprint){pendingJobFingerprint=fingerprint;pendingJobIdempotencyKey=crypto.randomUUID();}
  payload.idempotency_key=pendingJobIdempotencyKey;
  const result=await nodeControl("/api/jobs","POST",payload);
  $("#job-submit-message").textContent=result.duplicate?"Existing idempotent job returned.":"Job "+result.job.id+" submitted as "+result.job.status+".";
  await refresh();
  pendingJobIdempotencyKey=null;pendingJobFingerprint=null;
 }catch(error){$("#job-submit-message").textContent=String(error.message||error);}
 finally{button.disabled=false;}
});
$("#refresh-command").addEventListener("click", refresh);
window.refreshCommandCentre = refresh;
window.addEventListener("one-owner-authenticated", refresh);
