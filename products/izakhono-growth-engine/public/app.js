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
  const options=data.pages.map(p=>'<option value="'+esc(p.slug)+'">'+esc(p.name)+'</option>').join("");
  $("revenueProperty").innerHTML=options;$("manualRevenueProperty").innerHTML=options;
  $("revenueSummary").innerHTML=data.summary.map(r=>'<article class="campaign"><h3>'+esc(r.property)+'</h3><p>Sales: '+r.sales+' · Refunds: '+r.refunds+'</p><strong>'+esc(r.currency)+' '+(r.net_minor/100).toFixed(2)+' net</strong><p class="note">Confirmed: '+r.confirmed+' · Awaiting confirmation: '+r.awaiting_confirmation+'</p><p class="note">Pending value (excluded from net): '+esc(r.currency)+' '+(r.pending_minor/100).toFixed(2)+'</p></article>').join("")||'<p>No revenue entries recorded yet.</p>';
  $("revenueProviderStatus").textContent=data.ikhokha_configured?"iKhokha credentials detected. Checkout requests will use the configured mode.":"iKhokha is not connected yet. Add merchant credentials and callback URL configuration in the private runtime secret store.";
}
$("revenueAuth").addEventListener("submit",async e=>{
  e.preventDefault();revenueToken=$("revenueToken").value;
  try{const data=await revenueJSON("/api/revenue/dashboard");renderRevenue(data);$("revenuePanel").hidden=false;$("revenueStatus").textContent="Revenue view opened."}
  catch(err){$("revenueStatus").textContent=err.message;revenueToken=""}
});
$("ikhokhaCheckout").addEventListener("submit",async e=>{
  e.preventDefault();const fd=new FormData(e.currentTarget),payload=Object.fromEntries(fd.entries());payload.amount=Number(payload.amount);
  try{const out=await revenueJSON("/api/checkout/ikhokha",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});$("checkoutStatus").innerHTML='Payment link created: <a href="'+esc(out.payment_url)+'" target="_blank" rel="noopener noreferrer">Open iKhokha checkout</a>'; }
  catch(err){$("checkoutStatus").textContent=err.message}
});
$("revenueEntry").addEventListener("submit",async e=>{
  e.preventDefault();const fd=new FormData(e.currentTarget),payload=Object.fromEntries(fd.entries());payload.amount=Number(payload.amount);payload.payment_confirmed=fd.get("payment_confirmed")==="on";payload.public_consent=fd.get("public_consent")==="on";
  try{await revenueJSON("/api/revenue/events",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});const data=await revenueJSON("/api/revenue/dashboard");renderRevenue(data);e.currentTarget.reset();$("revenueStatus").textContent="Entry saved. Manual confirmation is operator-attested, not a provider callback."}
  catch(err){$("revenueStatus").textContent=err.message}
});
