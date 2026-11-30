const $ = s => document.querySelector(s);
const fmt = v => String(v ?? "—");
let data;
let adminToken = "";

async function api(path, options = {}) {
  if (!adminToken) {
    adminToken = window.prompt("Enter the IZAKHONO Containers operator token");
    if (!adminToken) throw new Error("Operator authentication is required.");
  }
  const headers = { ...(options.headers || {}), "x-iz-admin-token": adminToken };
  const response = await fetch(path, { ...options, headers });
  if (response.status === 401) {
    adminToken = "";
    throw new Error("Operator token rejected. Reload the page to sign in again.");
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed");
  return result;
}
const esc = value => String(value ?? "—").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[c]);

async function load(){
  data = await api("/api/dashboard");
  render();
}
function render(){
  const s=data.stats;
  $("#stats").innerHTML = [
    ["Repositories",s.repositories],
    ["Running deployments",s.activeDeployments],
    ["Healthy nodes",s.healthyNodes],
    ["Critical vulnerabilities",s.criticalVulnerabilities]
  ].map(([a,b])=>`<div class="stat"><span>${a}</span><strong>${b}</strong></div>`).join("");

  $("#images").innerHTML=data.images.map(x=>`<div class="row"><div><b>${esc(x.name)}</b><div class="meta">:${esc(x.tag)} · ${esc(x.updated)}</div></div><div class="meta">${esc(x.size)}</div><span class="badge">${esc(x.scan)}</span></div>`).join("");
  $("#builds").innerHTML=data.builds.slice(0,5).map(x=>`<div class="row"><div><b>${esc(x.project)}</b><div class="meta">${esc(x.id)} · ${esc(x.commit)}</div></div><div class="meta">${esc(x.duration)}</div><span class="badge ${x.status==="failed"?"warn":""}">${esc(x.status)}</span></div>`).join("");
  $("#nodes").innerHTML=data.nodes.map(x=>`<div class="node"><div><b>${esc(x.name)}</b><div class="meta">${esc(x.region)} · ${esc(x.workloads)} workloads</div></div><div><span class="meta">CPU ${esc(x.cpu)}%</span><div class="meter"><i style="width:${Number(x.cpu) || 0}%"></i></div></div><div><span class="meta">Memory ${esc(x.memory)}%</span><div class="meter"><i style="width:${Number(x.memory) || 0}%"></i></div></div></div>`).join("");
  $("#nodeSelect").innerHTML=data.nodes.map(x=>`<option>${esc(x.name)}</option>`).join("");
}
document.querySelectorAll(".nav").forEach(b=>b.addEventListener("click",()=>{
  document.querySelectorAll(".nav").forEach(x=>x.classList.remove("active"));
  b.classList.add("active");
  const titles={overview:"Container Command Centre",registry:"Private Image Registry",builds:"IZAKHONO Build Cloud",deployments:"Application Deployments",nodes:"IZAKHONO Node Fabric",security:"Supply Chain Security",teams:"Teams & Access"};
  $("#viewTitle").textContent=titles[b.dataset.view]||"Container Command Centre";
}));
document.querySelectorAll("[data-jump]").forEach(b=>b.addEventListener("click",()=>document.querySelector(`[data-view="${b.dataset.jump}"]`).click()));
$("#copyLogin").addEventListener("click",async()=>{
  const cmd="docker login registry.izakhono.africa";
  try{await navigator.clipboard.writeText(cmd); $("#copyLogin").textContent="Copied"; setTimeout(()=>$("#copyLogin").textContent="Copy login command",1500)}catch{}
});
$("#newBuild").addEventListener("click",()=>$("#buildDialog").showModal());
$("#buildForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const body=Object.fromEntries(new FormData(e.target));
  const r=await api("/api/builds",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  $("#buildResult").textContent=r.message+" · "+r.build.id;
  await load();
});
$("#deployForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const body=Object.fromEntries(new FormData(e.target));
  const r=await api("/api/deployments",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  $("#deployResult").textContent=`${r.message}: ${r.deployment.app} → ${r.deployment.node}`;
  await load();
});
load().catch(err=>{document.body.insertAdjacentHTML("beforeend",`<pre>${fmt(err.message)}</pre>`)});
