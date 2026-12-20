const $=id=>document.getElementById(id);
async function getJSON(url,opts){const r=await fetch(url,opts);const j=await r.json();if(!r.ok)throw new Error(j.error||"Request failed");return j}
function esc(v){return String(v??"").replace(/[&<>"']/g,s=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[s]))}
async function load(){
  const [d,c]=await Promise.all([getJSON("/api/dashboard"),getJSON("/api/campaigns")]);
  $("campaignCount").textContent=d.campaigns;
  $("readyCount").textContent=d.direct_outreach_ready;
  $("leadCount").textContent=d.leads;
  $("crmCount").textContent=d.crm_pushed;
  $("campaigns").innerHTML=c.campaigns.map(x=>`<article class="campaign">
    <span class="pill">${esc(x.mode)}</span>
    <h3>${esc(x.display_name)}</h3>
    <p><strong>Audience:</strong> ${esc(x.audience)}</p>
    <p>${esc(x.offer)}</p>
    <p><strong>CTA:</strong> ${esc(x.cta)}</p>
    <div class="channels">${(x.channels||[]).map(esc).join(" • ")}</div>
    <p><a href="${x.slug==="growth-diagnostic"?"/growth-check/":"/l/"+encodeURIComponent(x.slug)}">${x.slug==="growth-diagnostic"?"Open Growth Check →":"Open campaign page →"}</a>${x.slug==="growth-diagnostic"?"":' · <a href="/api/campaigns/'+encodeURIComponent(x.slug)+'/launch-pack">Launch pack →</a>'}</p>
  </article>`).join("");
}
$("refresh").addEventListener("click",()=>load().catch(e=>alert(e.message)));
$("generator").addEventListener("submit",async e=>{
  e.preventDefault();
  const fd=new FormData(e.currentTarget);
  const payload=Object.fromEntries(fd.entries());
  const out=await getJSON("/api/campaigns/generate",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
  $("generated").textContent=JSON.stringify(out,null,2);
});
load().catch(e=>{$("campaigns").textContent=e.message});

let revenueToken="";
async function revenueJSON(url,opts={}){return getJSON(url,{...opts,headers:{...(opts.headers||{}),authorization:"Bearer "+revenueToken}})}
function renderRevenue(data){
  $("pageRegistry").innerHTML=data.pages.map(p=>'<article class="campaign"><span class="pill">'+esc(p.lane)+'</span><h3>'+esc(p.name)+'</h3><p>'+esc(p.monetization.join(" · "))+'</p>'+(p.ownership_note?'<p class="note">'+esc(p.ownership_note)+'</p>':"")+'</article>').join("");
  $("revenueProperty").innerHTML=data.pages.map(p=>'<option value="'+esc(p.slug)+'">'+esc(p.name)+'</option>').join("");
  $("revenueSummary").innerHTML=data.summary.map(r=>'<article class="campaign"><h3>'+esc(r.property)+'</h3><p>Sales: '+r.sales+' · Refunds: '+r.refunds+'</p><strong>'+esc(r.currency)+' '+(r.net_minor/100).toFixed(2)+' net</strong><p class="note">Confirmed: '+r.confirmed+' · Awaiting confirmation: '+r.awaiting_confirmation+'</p></article>').join("")||'<p>No revenue entries have been recorded yet.</p>';
}
$("revenueAuth").addEventListener("submit",async e=>{
  e.preventDefault();revenueToken=$("revenueToken").value;
  try{const data=await revenueJSON("/api/revenue/dashboard");renderRevenue(data);$("revenuePanel").hidden=false;$("revenueStatus").textContent="Revenue view opened. Owner-confirmed entries are not payment-provider settlement verification."}
  catch(err){$("revenueStatus").textContent=err.message;revenueToken=""}
});
$("revenueEntry").addEventListener("submit",async e=>{
  e.preventDefault();const fd=new FormData(e.currentTarget),payload=Object.fromEntries(fd.entries());
  payload.amount=Number(payload.amount);payload.payment_confirmed=fd.get("payment_confirmed")==="on";payload.public_consent=fd.get("public_consent")==="on";
  try{await revenueJSON("/api/revenue/events",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});const data=await revenueJSON("/api/revenue/dashboard");renderRevenue(data);e.currentTarget.reset();$("revenueStatus").textContent="Revenue entry saved. Reconcile the reference against the payment provider."}
  catch(err){$("revenueStatus").textContent=err.message}
});
