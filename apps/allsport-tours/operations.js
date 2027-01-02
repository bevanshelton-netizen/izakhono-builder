const navLinks=[...document.querySelectorAll(".side-nav a[href^='#']")];
if("IntersectionObserver" in window&&navLinks.length){
  const sections=navLinks.map(link=>document.querySelector(link.getAttribute("href"))).filter(Boolean);
  const observer=new IntersectionObserver(entries=>{
    entries.forEach(entry=>{
      if(entry.isIntersecting){
        navLinks.forEach(link=>link.classList.toggle("active",link.getAttribute("href")==="#"+entry.target.id));
      }
    });
  },{rootMargin:"-20% 0px -68% 0px",threshold:0});
  sections.forEach(section=>observer.observe(section));
}

const workspaceStatus=document.querySelector("#workspace-status");
const metricNodes=[...document.querySelectorAll("[data-metric]")];
async function loadOperationalOverview(){
  if(!metricNodes.length)return;
  try{
    const response=await fetch("/api/v1/ops/overview",{method:"GET",credentials:"same-origin",headers:{accept:"application/json"}});
    if(!response.ok){
      const states={401:"FORTRESS SESSION REQUIRED",403:"ALLSPORT ACCESS NOT GRANTED",503:"SECURE SERVICES NOT READY"};
      if(workspaceStatus)workspaceStatus.lastChild.textContent=" "+(states[response.status]||"LIVE DATA UNAVAILABLE");
      return;
    }
    const payload=await response.json();
    if(payload?.ok!==true||!payload.metrics)throw new Error("invalid_overview");
    metricNodes.forEach(node=>{
      const value=payload.metrics[node.dataset.metric];
      node.textContent=Number.isInteger(value)?value.toLocaleString(): "—";
    });
    if(workspaceStatus)workspaceStatus.lastChild.textContent=" FORTRESS VERIFIED · LIVE DATA";
  }catch{
    if(workspaceStatus)workspaceStatus.lastChild.textContent=" SECURE CONNECTION UNAVAILABLE";
  }
}
loadOperationalOverview();
