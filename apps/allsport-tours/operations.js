const navLinks=[...document.querySelectorAll(".side-nav a[href^='#']")];
if("IntersectionObserver" in window&&navLinks.length){
  const sections=navLinks.map(link=>document.querySelector(link.getAttribute("href"))).filter(Boolean);
  const observer=new IntersectionObserver(entries=>{
    entries.forEach(entry=>{
      if(entry.isIntersecting)navLinks.forEach(link=>link.classList.toggle("active",link.getAttribute("href")==="#"+entry.target.id));
    });
  },{rootMargin:"-20% 0px -68% 0px",threshold:0});
  sections.forEach(section=>observer.observe(section));
}
const workspaceStatus=document.querySelector("#workspace-status");
const metricNodes=[...document.querySelectorAll("[data-metric]")];
function setWorkspaceStatus(value){
  if(workspaceStatus&&workspaceStatus.lastChild)workspaceStatus.lastChild.textContent=" "+value;
}
function readCookie(name){
  for(const part of document.cookie.split(";")){
    const [key,...value]=part.trim().split("=");
    if(key===name){try{return decodeURIComponent(value.join("="))}catch{return ""}}
  }
  return "";
}
async function apiRequest(path,{method="GET",body}={}){
  const headers={accept:"application/json"};
  if(body!==undefined){
    headers["content-type"]="application/json";
    const csrf=readCookie("__Host-izakhono_csrf");
    if(csrf)headers["x-csrf-token"]=csrf;
  }
  const response=await fetch(path,{method,credentials:"same-origin",headers,body:body===undefined?undefined:JSON.stringify(body)});
  const payload=await response.json().catch(()=>({ok:false,error:"INVALID_RESPONSE"}));
  if(!response.ok)throw Object.assign(new Error(payload.error||"REQUEST_FAILED"),{status:response.status,code:payload.error||"REQUEST_FAILED"});
  return payload;
}
function setFormFeedback(form,message,isError=false){
  const node=form.querySelector(".action-feedback");
  if(node){node.textContent=message;node.classList.toggle("error",isError);}
}
function showForm(id,visible){
  const form=document.getElementById(id);
  if(form)form.hidden=!visible;
}
function fillSelect(select,items,labelFor,emptyLabel){
  if(!select)return;
  const current=select.value;
  select.replaceChildren();
  const placeholder=document.createElement("option");
  placeholder.value="";placeholder.textContent=emptyLabel;select.appendChild(placeholder);
  items.forEach(item=>{
    const option=document.createElement("option");
    option.value=item.id;option.textContent=labelFor(item);select.appendChild(option);
  });
  if(items.some(item=>item.id===current))select.value=current;
}
async function loadOperationalOverview(){
  if(!metricNodes.length)return;
  try{
    const payload=await apiRequest("/api/v1/ops/overview");
    if(payload?.ok!==true||!payload.metrics)throw new Error("invalid_overview");
    metricNodes.forEach(node=>{
      const value=payload.metrics[node.dataset.metric];
      node.textContent=Number.isInteger(value)?value.toLocaleString():"—";
    });
    setWorkspaceStatus("FORTRESS VERIFIED · LIVE DATA");
  }catch(error){
    const states={401:"FORTRESS SESSION REQUIRED",403:"ALLSPORT ACCESS NOT GRANTED",503:"SECURE SERVICES NOT READY"};
    setWorkspaceStatus(states[error.status]||"LIVE DATA UNAVAILABLE");
  }
}
async function loadApprovalQueue(){
  const panel=document.querySelector("#approval-panel");
  if(!panel)return;
  try{
    const payload=await apiRequest("/api/v1/ops/approvals");
    if(payload?.ok!==true||!Array.isArray(payload.items))return;
    if(payload.items.length===0){panel.replaceChildren();panel.appendChild(document.createTextNode("No approvals are currently waiting for review."));return;}
    panel.replaceChildren();
    const heading=document.createElement("div");
    heading.className="approval-list-heading";
    heading.textContent=payload.items.length+" items require review";
    panel.appendChild(heading);
    payload.items.forEach(item=>{
      const row=document.createElement("article");row.className="approval-item";
      const main=document.createElement("div");
      const title=document.createElement("strong");title.textContent=String(item.entity_label||"Review item");
      const detail=document.createElement("p");detail.textContent=String(item.item_type||"").replaceAll("_"," ")+" · "+String(item.scope||"")+" · "+String(item.state||"");
      main.append(title,detail);
      const kind=document.createElement("span");kind.className="lock-label";kind.textContent=String(item.item_type||"REVIEW").replaceAll("_"," ");
      row.append(main,kind);panel.appendChild(row);
    });
  }catch{}
}
async function refreshSupplierOptions(){
  const data=await apiRequest("/api/v1/ops/suppliers");
  const suppliers=data.items||[];
  fillSelect(document.querySelector('#supplier-transition-form [name="supplier_id"]'),suppliers,x=>x.legal_name+" · "+x.lifecycle_state,"Choose supplier");
  fillSelect(document.querySelector('#supplier-approval-form [name="supplier_id"]'),suppliers.filter(x=>x.lifecycle_state==="VERIFIED"),x=>x.legal_name,"Choose verified supplier");
  fillSelect(document.querySelector('#supplier-portal-grant-form [name="supplier_id"]'),suppliers.filter(x=>x.lifecycle_state==="ACTIVE"),x=>x.legal_name,"Choose active supplier");
}
async function refreshPackageOptions(){
  const data=await apiRequest("/api/v1/ops/packages");
  const packages=data.items||[];
  fillSelect(document.querySelector('#package-gate-form [name="package_id"]'),packages.filter(x=>x.publication_state!=="BOOKABLE"),x=>(x.package_code||"Package")+" · "+(x.public_name||x.internal_name||"Untitled")+" · "+x.publication_state,"Choose non-bookable package");
  fillSelect(document.querySelector('#package-release-form [name="package_id"]'),packages.filter(x=>x.publication_state==="READY_FOR_APPROVAL"),x=>(x.package_code||"Package")+" · "+(x.public_name||x.internal_name||"Untitled"),"No packages ready for release");
  fillSelect(document.querySelector('#package-withdraw-form [name="package_id"]'),packages.filter(x=>x.publication_state==="BOOKABLE"),x=>(x.package_code||"Package")+" · "+(x.public_name||x.internal_name||"Untitled"),"No bookable packages");
}


async function refreshApprovalOptions(){
  const data=await apiRequest("/api/v1/ops/approvals");
  const items=data.items||[];
  fillSelect(document.querySelector('#supplier-evidence-review-form [name="evidence_id"]'),items.filter(x=>x.item_type==="SUPPLIER_EVIDENCE"),x=>x.entity_label+" · "+x.scope+" · "+x.item_id,"No pending supplier evidence");
  fillSelect(document.querySelector('#ticket-rights-review-form [name="ticket_right_id"]'),items.filter(x=>x.item_type==="TICKET_RIGHTS"),x=>x.entity_label+" · "+x.scope+" · "+x.item_id,"No pending ticket-rights records");
}
async function refreshSupplierPortalAccess(){
  const data=await apiRequest("/api/v1/ops/supplier-portal-access");
  fillSelect(document.querySelector('#supplier-portal-revoke-form [name="access_id"]'),data.items||[],x=>x.legal_name+" · "+x.email_normalized+" · "+x.access_state,"Choose access record");
}
async function loadSecureWorkbench(){
  const status=document.querySelector("#action-access-status");
  try{
    const me=await apiRequest("/api/v1/me");
    const roles=me.principal?.roles||[];
    const owner=roles.includes("OWNER"),admin=roles.includes("OPERATIONS_ADMIN");
    const supplierReviewer=roles.includes("SUPPLIER_REVIEWER"),finance=roles.includes("FINANCE");
    showForm("supplier-create-form",owner||admin);
    showForm("supplier-transition-form",owner||admin||supplierReviewer);
    showForm("supplier-evidence-review-form",owner||supplierReviewer);
    showForm("ticket-rights-review-form",owner||supplierReviewer);
    showForm("supplier-approval-form",owner);
    showForm("package-gate-form",owner||admin||supplierReviewer||finance);
    showForm("package-release-form",owner);
    showForm("package-withdraw-form",owner);
    showForm("supplier-portal-grant-form",owner);
    showForm("supplier-portal-revoke-form",owner);
    if(status)status.textContent="FORTRESS VERIFIED · "+roles.join(" / ");
    if(owner||admin||supplierReviewer){
      try{await refreshSupplierOptions()}catch(error){if(status)status.textContent="SUPPLIER DATA UNAVAILABLE · "+error.code}
    }
    if(owner){try{await refreshSupplierPortalAccess()}catch(error){if(status)status.textContent="SUPPLIER ACCESS DATA UNAVAILABLE · "+error.code}}
    if(owner||supplierReviewer){try{await refreshApprovalOptions()}catch(error){if(status)status.textContent="APPROVAL QUEUE UNAVAILABLE · "+error.code}}
    if(owner||admin||supplierReviewer||finance||roles.includes("TRAVEL_CONSULTANT")){
      try{await refreshPackageOptions()}catch(error){if(status)status.textContent="PACKAGE DATA UNAVAILABLE · "+error.code}
    }
  }catch(error){
    if(status)status.textContent=error.status===401?"FORTRESS SESSION REQUIRED":error.status===403?"ALLSPORT STAFF ROLE REQUIRED":"SECURE WORKSPACE UNAVAILABLE";
    ["supplier-create-form","supplier-transition-form","supplier-approval-form","supplier-evidence-review-form","ticket-rights-review-form","package-gate-form","package-release-form","package-withdraw-form","supplier-portal-grant-form","supplier-portal-revoke-form"].forEach(id=>showForm(id,false));
  }
}
function bindActionForm(id,pathFor,bodyFor,onSuccess){
  const form=document.getElementById(id);
  if(!form)return;
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    const button=form.querySelector('button[type="submit"]');
    if(button)button.disabled=true;
    setFormFeedback(form,"Submitting securely…");
    try{
      const data=Object.fromEntries(new FormData(form).entries());
      await apiRequest(pathFor(data),{method:"POST",body:bodyFor(data)});
      form.reset();setFormFeedback(form,"Saved. The operation has been recorded.");
      try{await onSuccess?.()}catch{}
    }catch(error){
      const messages={401:"Your FORTRESS session has expired. Sign in again.",403:"Your current role is not authorised for this action.",409:"The database safeguards rejected this transition. Check the evidence and lifecycle state.",422:"A referenced country or evidence record could not be verified."};
      setFormFeedback(form,messages[error.status]||"The operation was not completed ("+error.code+").",true);
    }finally{if(button)button.disabled=false;}
  });
}
bindActionForm("supplier-create-form",()=>"/api/v1/ops/suppliers",data=>({
  legal_name:data.legal_name,supplier_type:data.supplier_type,country_code:data.country_code,website_url:data.website_url
}),async()=>{await refreshSupplierOptions();await loadApprovalQueue();});
bindActionForm("supplier-transition-form",data=>"/api/v1/ops/suppliers/"+encodeURIComponent(data.supplier_id)+"/transition",data=>({next_state:data.next_state,reason:data.reason}),async()=>{
  await refreshSupplierOptions();await loadApprovalQueue();await loadOperationalOverview();
});
bindActionForm("supplier-approval-form",data=>"/api/v1/ops/suppliers/"+encodeURIComponent(data.supplier_id)+"/approvals",data=>({
  evidence_id:data.evidence_id,service_scope:data.service_scope,territory_country_code:data.territory_country_code,
  valid_from:data.valid_from,valid_until:data.valid_until,restrictions:data.restrictions
}),async()=>{await refreshSupplierOptions();await loadApprovalQueue();});
bindActionForm("package-gate-form",data=>"/api/v1/ops/packages/"+encodeURIComponent(data.package_id)+"/gates/"+encodeURIComponent(data.gate_key),data=>({
  gate_state:data.gate_state,evidence_reference:data.evidence_reference,rationale:data.rationale
}),async()=>{await refreshPackageOptions();await loadApprovalQueue();});
bindActionForm("package-release-form",data=>"/api/v1/ops/packages/"+encodeURIComponent(data.package_id)+"/release",data=>({
  evidence_reference:data.evidence_reference
}),async()=>{await refreshPackageOptions();await loadOperationalOverview();await loadApprovalQueue();});
bindActionForm("package-withdraw-form",data=>"/api/v1/ops/packages/"+encodeURIComponent(data.package_id)+"/withdraw",data=>({
  reason:data.reason
}),async()=>{await refreshPackageOptions();await loadOperationalOverview();await loadApprovalQueue();});

loadOperationalOverview();
loadApprovalQueue();
loadSecureWorkbench();

bindActionForm("supplier-portal-grant-form",data=>"/api/v1/ops/suppliers/"+encodeURIComponent(data.supplier_id)+"/portal-access",data=>({
  principal_id:data.principal_id,access_role:data.access_role,valid_until:data.valid_until
}),async()=>{await refreshSupplierOptions();await refreshSupplierPortalAccess();});
bindActionForm("supplier-portal-revoke-form",data=>"/api/v1/ops/supplier-portal-access/"+encodeURIComponent(data.access_id)+"/revoke",data=>({
  reason:data.reason
}),async()=>{});

bindActionForm("supplier-evidence-review-form",data=>"/api/v1/ops/supplier-evidence/"+encodeURIComponent(data.evidence_id)+"/review",data=>({
  decision:data.decision,review_notes:data.review_notes
}),async()=>{await refreshApprovalOptions();await loadApprovalQueue();});
bindActionForm("ticket-rights-review-form",data=>"/api/v1/ops/ticket-rights/"+encodeURIComponent(data.ticket_right_id)+"/review",data=>({
  decision:data.decision
}),async()=>{await refreshApprovalOptions();await loadApprovalQueue();});
