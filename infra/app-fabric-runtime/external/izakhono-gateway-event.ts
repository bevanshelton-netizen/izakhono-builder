const SUPABASE_URL=Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SECRET_KEYS=(()=>{try{return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}')}catch{return {}}})();
const SERVICE=SUPABASE_SECRET_KEYS.default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const OWNED_FABRIC_URL='https://fabric.izakhonoafrica.co.za/api/fabric/intake';const BRIDGE_ORIGIN='https://bridge.izakhonoafrica.co.za';
const allowedPlatforms=new Set(['gateway','social-command','webstart','kora','faisready','matric-rewrite','command-center','containers','chancellor','allegro','yenzanow']);
const allowedEvents=new Set(['gateway_view','platform_open','platform_share','revenue_cta']);
const fabricPlatforms:Record<string,{entity_id:string;events:Record<string,string>;origins?:string[];vercelPrefixes?:string[]}>={
  "izakhono-clothing":{entity_id:"izakhono-africa",events:{"lead.created":"New enquiry","quote.requested":"New enquiry"},origins:["https://izakhonoafrica.co.za","https://www.izakhonoafrica.co.za","https://izakhono-online.com","https://www.izakhono-online.com"]},
  "kora":{entity_id:"izakhono-africa",events:{"lead.created":"New"},origins:["https://kora-network.vercel.app"],vercelPrefixes:["kora-network"]},
  "kora-cinema":{entity_id:"izakhono-africa",events:{"lead.created":"New"}},
  "kora-gospel-tv":{entity_id:"izakhono-africa",events:{"lead.created":"New"}},
  "kora-kids":{entity_id:"izakhono-africa",events:{"lead.created":"New"}},
  "allegro-vibez":{entity_id:"izakhono-africa",events:{"lead.created":"New"},origins:["https://allegro-vibez.vercel.app"],vercelPrefixes:["allegro-vibez"]},
  "allegro-radio":{entity_id:"izakhono-africa",events:{"lead.created":"New"},origins:["https://allegro-vibez.vercel.app"]},
  "edu-build":{entity_id:"edu-build-shelton",events:{"lead.created":"Enquiry"},origins:["https://edubuildshelton.org.za","https://www.edubuildshelton.org.za"]},
  "ecd360":{entity_id:"edu-build-shelton",events:{"lead.created":"Enquiry"},origins:["https://edubuildshelton.org.za","https://www.edubuildshelton.org.za"]},
  "faisready":{entity_id:"izakhono-africa",events:{"lead.created":"Lead","checkout.started":"Checkout started"},origins:["https://faisready.co.za","https://www.faisready.co.za","https://faisready-revenue.vercel.app"],vercelPrefixes:["faisready-revenue","faisready-site"]},
  "doxa-sure":{entity_id:"izakhono-africa",events:{"lead.created":"New"},origins:["https://doxahosting.co.za","https://www.doxahosting.co.za","https://bevanshelton-netizen.github.io"]},
  "auto-ai":{entity_id:"izakhono-africa",events:{"lead.created":"Lead","checkout.started":"Quote requested"},origins:["https://auto-ai.vercel.app","https://auto-ai-eosin.vercel.app"],vercelPrefixes:["auto","auto-ai"]},
  "learner-driver-sa":{entity_id:"izakhono-africa",events:{"lead.created":"Lead"},origins:["https://learner-driver-sa-bevan2.vercel.app"],vercelPrefixes:["learner-driver-sa"]},
  "worknow":{entity_id:"izakhono-africa",events:{"lead.created":"Prospect"},origins:["https://worknow-sa.vercel.app"],vercelPrefixes:["worknow","worknow-sa"]},
  "memory-mania":{entity_id:"izakhono-africa",events:{"lead.created":"Lead"}},
  "music-school":{entity_id:"izakhono-africa",events:{"lead.created":"Enquiry"}},
  "recording-studio":{entity_id:"izakhono-africa",events:{"lead.created":"Enquiry"}},
  "supercool":{entity_id:"izakhono-africa",events:{"lead.created":"Lead"}},
  "zeely-style":{entity_id:"izakhono-africa",events:{"lead.created":"Lead"}},
  "the-chancellor":{entity_id:"izakhono-africa",events:{"lead.created":"Lead"},origins:["https://the-chancellor.vercel.app","https://the-chancellor-1eiq.vercel.app"],vercelPrefixes:["the-chancellor"]},
  "fortress":{entity_id:"izakhono-africa",events:{"lead.created":"Target account"}},
  "izakhono-code":{entity_id:"izakhono-africa",events:{"lead.created":"Lead"}},
  "izakhono-work":{entity_id:"izakhono-africa",events:{"lead.created":"Lead"}},
  "izakhono-cloud":{entity_id:"izakhono-africa",events:{"lead.created":"Lead"}},
  "izakhono-send":{entity_id:"izakhono-africa",events:{"lead.created":"Lead"}}
};
const exactFabricOrigins=new Set(Object.values(fabricPlatforms).flatMap(p=>p.origins||[]));
function clean(v:unknown,max=500){return String(v??'').trim().slice(0,max)}
function refHost(value:string){try{return value?new URL(value).hostname.slice(0,180):""}catch{return ""}}
function firstPartyOrigin(origin:string){
  try{
    const host=new URL(origin).hostname.toLowerCase();
    return host==="izakhonoafrica.co.za"||host.endsWith(".izakhonoafrica.co.za")||
      host==="edubuildshelton.org.za"||host.endsWith(".edubuildshelton.org.za");
  }catch{return false}
}
function platformOriginAllowed(origin:string,platformId?:string){
  if(firstPartyOrigin(origin)) return true;
  if(exactFabricOrigins.has(origin)) return true;
  try{
    const host=new URL(origin).hostname.toLowerCase();
    if(!host.endsWith("-bevan2.vercel.app")) return false;
    if(!platformId){
      return Object.values(fabricPlatforms).some(cfg=>(cfg.vercelPrefixes||[]).some(prefix=>host.startsWith(prefix.toLowerCase()+"-")));
    }
    const cfg=fabricPlatforms[platformId];
    return (cfg?.vercelPrefixes||[]).some(prefix=>host.startsWith(prefix.toLowerCase()+"-"));
  }catch{return false}
}
function sha(v:unknown){return crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(v))).then(x=>Array.from(new Uint8Array(x)).map(b=>b.toString(16).padStart(2,'0')).join(''))}
const faisreadyOrigins=new Set(['https://faisready.co.za','https://faisready-revenue.vercel.app','https://faisready-revenue-bevan2.vercel.app','https://faisready-site.vercel.app','https://faisready-site-bevan2.vercel.app']);
function cors(origin:string|null){let o='https://yfawrenhudjomhnglfhq.supabase.co';if(origin&&(origin.endsWith('.supabase.co')||platformOriginAllowed(origin)))o=origin;return {'content-type':'application/json','access-control-allow-origin':o,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type, authorization','vary':'Origin','cache-control':'no-store','x-content-type-options':'nosniff'}}
function callbackCors(){return {'content-type':'application/json','access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type, authorization','cache-control':'no-store','x-content-type-options':'nosniff'}}
function sh(extra:Record<string,string>={}){return{apikey:SERVICE,...(SERVICE.startsWith('sb_secret_')?{}:{authorization:'Bearer '+SERVICE}),'content-type':'application/json',...extra}}
async function db(path:string,init:RequestInit={}){const r=await fetch(SUPABASE_URL+'/rest/v1/'+path,{...init,headers:{...sh(),...(init.headers||{})}});const t=await r.text();if(!r.ok){if(r.status===401){let jwtIat:number|null=null;if(!SERVICE.startsWith('sb_secret_')){try{jwtIat=Number(JSON.parse(atob(SERVICE.split('.')[1])).iat)||null}catch{}}console.error('SUPABASE_REST_AUTH_DIAGNOSTIC',{key_mode:SERVICE.startsWith('sb_secret_')?'secret':'legacy_jwt',has_default_secret_key:!!SUPABASE_SECRET_KEYS.default,secret_key_names:Object.keys(SUPABASE_SECRET_KEYS),jwt_iat:jwtIat,runtime_now:Math.floor(Date.now()/1000),response:t.slice(0,160)})}throw Error('DB '+r.status+' '+t.slice(0,240))}return t?JSON.parse(t):null}
async function journal(tx:any,type:string,provider:string|null,payload:any){const h=await sha({tx,type,provider,payload});await db('fortress_engine_events',{method:'POST',headers:{prefer:'return=minimal'},body:JSON.stringify({transaction_id:tx,event_type:type,provider_id:provider,payload,event_hash:h})});return h}
async function fortressRoute(body:any){const idempotency=clean(body.idempotency_key||body.id||crypto.randomUUID(),180);const existing=await db('fortress_transactions?idempotency_key=eq.'+encodeURIComponent(idempotency)+'&select=*');if(existing?.[0])return {...existing[0],duplicate:true,engine:'FORTRESS-CORE-1'};const country=clean(body.country||'ZA',8).toUpperCase();const currency=clean(body.currency||'ZAR',8).toUpperCase();const amount=Number(body.amount||0);if(!Number.isFinite(amount)||amount<0)throw Error('Invalid amount');const providers=await db('fortress_payment_providers?country_codes=cs.'+encodeURIComponent('{'+country+'}')+'&select=id,provider_key,status,priority');const health=await db('fortress_provider_health?select=*');const hm=new Map<string,any>((health||[]).map((x:any)=>[String(x.provider_id),x] as [string,any]));const ranked=(providers||[]).filter((p:any)=>p.status==='connected'||p.status==='planned').map((p:any)=>{const h=hm.get(p.provider_key)||{};const open=h.circuit_state==='OPEN';const score=(Number(p.priority)||100)+(open?10000:0)+(Number(h.consecutive_failures)||0)*50;return{p,score,h}}).sort((a:any,b:any)=>a.score-b.score);if(!ranked.length)throw Error('NO_RAIL_CONFIGURED:'+country);const primary=ranked[0];const backups=ranked.slice(1).map((x:any)=>x.p.provider_key);const state=primary.p.status==='connected'?'ROUTED':'AWAITING_PROVIDER_CREDENTIALS';const txHash=await sha({idempotency,country,currency,amount,primary:primary.p.provider_key,backups,at:new Date().toISOString()});const tx=await db('fortress_transactions',{method:'POST',headers:{prefer:'return=representation'},body:JSON.stringify({idempotency_key:idempotency,country,currency,amount,state,selected_provider:primary.p.provider_key,backup_providers:backups,transaction_hash:txHash})});const row=tx?.[0];await journal(row?.id||null,'route.selected',primary.p.provider_key,{country,currency,amount,state,backups});if(state!=='ROUTED')await db('fortress_replay_queue',{method:'POST',headers:{prefer:'return=minimal'},body:JSON.stringify({transaction_id:row.id,payload:body,reason:'provider_credentials_required'})});return {...row,engine:'FORTRESS-CORE-1',decision:primary.p.provider_key,backup_chain:backups,execution:'adapter-ready-not-live'}}
async function fortressHealth(){const providers=await db('fortress_payment_providers?select=provider_key,status,country_codes,priority&order=priority.asc');const health=await db('fortress_provider_health?select=*');return{ok:true,engine:'FORTRESS-CORE-1',providers,health,architecture:['router','idempotency','ledger','event-journal','replay-queue','provider-health','backup-chain']}}
async function fortressReplay(id:string){const tx=await db('fortress_transactions?id=eq.'+encodeURIComponent(id)+'&select=*');if(!tx?.[0])return null;const q=await db('fortress_replay_queue?transaction_id=eq.'+encodeURIComponent(id)+'&select=*');return{transaction:tx[0],replay_queue:q,engine:'FORTRESS-CORE-1'}}
async function forwardOwned(e:any){
  const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),4500);
  try{
    const r=await fetch(OWNED_FABRIC_URL,{
      method:"POST",headers:{"content-type":"application/json","origin":BRIDGE_ORIGIN},
      body:JSON.stringify({platform_id:e.platform_id,event_type:e.event_type,subject_ref:e.subject_ref,contact:e.contact,opportunity:e.opportunity,note:e.note}),
      signal:controller.signal
    });
    return {ok:[200,201,202].includes(r.status),status:r.status};
  }catch(error){return {ok:false,status:null,error:String((error as Error)?.message||error)}}
  finally{clearTimeout(timer)}
}


async function rest(path:string,init:RequestInit={}){return await db(path,init)}
function normalizeFabric(body:any,origin:string){
  const platformId=clean(body?.platform_id,80);
  const platform=fabricPlatforms[platformId];
  if(!platform) throw Object.assign(new Error("Platform is not enabled on the external bridge"),{status:404});
  if(!platformOriginAllowed(origin,platformId)) throw Object.assign(new Error("Origin is not approved for this platform"),{status:403});
  const eventType=clean(body?.event_type,100);
  if(eventType==="payment.confirmed") throw Object.assign(new Error("Payment confirmation is not accepted on public intake"),{status:403});
  const stage=platform.events[eventType];
  if(!stage) throw Object.assign(new Error("Event type is not approved for public bridge intake"),{status:403});
  const subjectRef=clean(body?.subject_ref||body?.external_ref||body?.event_id,180);
  if(!subjectRef) throw Object.assign(new Error("subject_ref is required"),{status:400});
  const c=body?.contact&&typeof body.contact==="object"?body.contact:{};
  const o=body?.opportunity&&typeof body.opportunity==="object"?body.opportunity:{};
  const contact={
    name:clean(c.name,200),email:clean(c.email,320).toLowerCase(),phone:clean(c.phone,80),
    company:clean(c.company,200),role:clean(c.role,120),source:clean(c.source||body?.source||"external-bridge",120)
  };
  if(!contact.name&&!contact.email&&!contact.phone&&!contact.company) throw Object.assign(new Error("Contact is required"),{status:400});
  const value=Number(o.value||0);
  const opportunity={
    title:clean(o.title||platformId+" opportunity",240),value:Number.isFinite(value)?value:0,
    currency:clean(o.currency||"ZAR",8).toUpperCase(),stage,
    source:clean(o.source||body?.source||"external-bridge",120),
    external_ref:platformId+":"+subjectRef,next_action:clean(o.next_action,500),next_action_due:clean(o.next_action_due,40)
  };
  return {
    entity_id:platform.entity_id,platform_id:platformId,event_type:eventType,subject_ref:subjectRef,stage,
    dedupe_key:[platformId,eventType,subjectRef,stage].join("|"),contact,opportunity,
    note:clean(body?.note||eventType+" accepted by external resilience bridge",1000),source_origin:origin
  };
}
async function markForwarded(key:string){
  await rest("izakhono_fabric_external_events?dedupe_key=eq."+encodeURIComponent(key),{
    method:"PATCH",headers:{prefer:"return=minimal"},body:JSON.stringify({status:"forwarded_owned"})
  });
}
async function flushQueued(){
  const rows=await rest("izakhono_fabric_external_events?status=eq.queued_external&order=received_at.asc&limit=5&select=id,entity_id,platform_id,event_type,subject_ref,stage,dedupe_key,contact,opportunity,note,source_origin");
  let forwarded=0;
  for(const row of rows||[]){
    const result=await forwardOwned(row);
    if(result.ok){await markForwarded(row.dedupe_key);forwarded++}
  }
  return {attempted:(rows||[]).length,forwarded};
}
async function handleFabric(body:any,origin:string,h:Record<string,string>){
  const e=normalizeFabric(body,origin);
  await rest("izakhono_fabric_external_events?on_conflict=dedupe_key",{
    method:"POST",headers:{prefer:"resolution=ignore-duplicates,return=minimal"},
    body:JSON.stringify({
      entity_id:e.entity_id,platform_id:e.platform_id,event_type:e.event_type,subject_ref:e.subject_ref,stage:e.stage,
      dedupe_key:e.dedupe_key,contact:e.contact,opportunity:e.opportunity,note:e.note,source_origin:e.source_origin,status:"queued_external"
    })
  });
  await rest("izakhono_fabric_external_opportunities?on_conflict=entity_id,platform_id,external_ref",{
    method:"POST",headers:{prefer:"resolution=merge-duplicates,return=minimal"},
    body:JSON.stringify({
      entity_id:e.entity_id,platform_id:e.platform_id,external_ref:e.opportunity.external_ref,title:e.opportunity.title,
      stage:e.stage,value:e.opportunity.value,currency:e.opportunity.currency,contact:e.contact,last_event_type:e.event_type,
      source_origin:e.source_origin,updated_at:new Date().toISOString()
    })
  });
  const forward=await forwardOwned(e);
  if(forward.ok) await markForwarded(e.dedupe_key);
  const backlog=await flushQueued();
  return new Response(JSON.stringify({
    ok:true,accepted:true,delivery:forward.ok?"owned-forwarded":"external-resilience",
    platform_id:e.platform_id,subject_ref:e.subject_ref,stage:e.stage,owned_forward_status:forward.status,backlog_flush:backlog
  }),{status:forward.ok?201:202,headers:h});
}
const CALLBACK_HTML=String.raw`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>IZAKHONO CALLBACK™ — Request a Call</title><meta name="description" content="Turn advertising into conversations. Request a callback from a business you are interested in."><style>:root{--bg:#050b14;--panel:#0b1626;--line:#20344c;--text:#f6fbff;--muted:#9db0c3;--cyan:#14c8d4;--gold:#d7b75a;--ok:#63e6a1}*{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,sans-serif;background:radial-gradient(circle at 10% 0,#16424c 0,#07111f 34%,#03070d 100%);color:var(--text);min-height:100vh}.wrap{max-width:1120px;margin:auto;padding:25px 18px 60px}.nav{display:flex;justify-content:space-between;align-items:center}.logo{font-weight:950;letter-spacing:-.04em}.logo span{color:var(--cyan)}.pill{font-size:11px;font-weight:900;color:#bfffea;background:#123828;border:1px solid #245d45;padding:7px 10px;border-radius:999px}.hero{display:grid;grid-template-columns:1.08fr .92fr;gap:40px;align-items:center;padding:65px 0 35px}.ey{color:#72edf3;font-size:11px;font-weight:950;letter-spacing:.16em;text-transform:uppercase}.hero h1{font-size:clamp(3rem,7vw,6rem);line-height:.9;letter-spacing:-.07em;margin:15px 0 22px}.hero h1 em{color:var(--gold);font-style:normal}.lead{font-size:17px;line-height:1.65;color:var(--muted);max-width:650px}.steps{display:flex;flex-wrap:wrap;gap:7px;margin-top:23px}.step{border:1px solid var(--line);background:#ffffff08;padding:7px 9px;border-radius:9px;color:#c8d7e4;font-size:12px}.card{background:linear-gradient(145deg,#0d1b2d,#07111e);border:1px solid #ffffff18;border-radius:22px;padding:22px;box-shadow:0 24px 70px #0007}.card h2{margin:0 0 6px}.sub{color:var(--muted);line-height:1.5;margin-top:0}.field{margin:13px 0}.field label{display:block;font-size:12px;font-weight:850;margin-bottom:6px}.field input,.field select,.field textarea{width:100%;padding:12px;border-radius:11px;border:1px solid var(--line);background:#06101c;color:#fff;font:inherit}.field textarea{min-height:75px;resize:vertical}.row{display:grid;grid-template-columns:1fr 1fr;gap:9px}.consent{display:flex;gap:9px;align-items:flex-start;color:#9fb2c4;font-size:11px;line-height:1.5}.consent input{margin-top:2px;accent-color:var(--cyan)}button{width:100%;border:0;border-radius:12px;padding:13px 15px;font:inherit;font-weight:950;cursor:pointer}.cta{margin-top:15px;background:linear-gradient(135deg,#15c9d5,#07838e);color:#fff}.cta:disabled{opacity:.55;cursor:not-allowed}.success{display:none;text-align:center;padding:25px 0}.success .icon{font-size:46px}.success strong{display:block;font-size:22px;margin:7px}.success p{color:var(--muted);line-height:1.6}.id{font-family:ui-monospace,monospace;color:#bfffea;font-size:12px}.note{font-size:10px;color:#71869a;margin-top:11px;line-height:1.5}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:11px;margin-top:20px}.tile{border:1px solid var(--line);background:#ffffff07;border-radius:15px;padding:15px}.tile b{display:block;margin-bottom:5px}.tile span{color:var(--muted);font-size:12px;line-height:1.45}.foot{margin-top:35px;padding-top:18px;border-top:1px solid #ffffff12;color:#687e91;font-size:11px;line-height:1.6}@media(max-width:850px){.hero{grid-template-columns:1fr;padding-top:45px}.grid{grid-template-columns:1fr 1fr}}@media(max-width:560px){.pill{display:none}.hero h1{font-size:3.5rem}.grid,.row{grid-template-columns:1fr}.card{padding:18px}}</style></head><body><div class="wrap"><header class="nav"><div class="logo">IZAKHONO <span>CALLBACK™</span></div><div class="pill">REQUESTED CALLBACKS • CONSENT-FIRST</div></header><section class="hero"><div><div class="ey">Turn advertising into conversations.</div><h1>Your advert gets the lead.<br><em>We get the conversation.</em></h1><p class="lead">Request a callback from a business you are interested in. IZAKHONO captures your request, records your permission and places the enquiry into the business callback queue.</p><div class="steps"><span class="step">01 Request</span><span class="step">02 Consent</span><span class="step">03 Queue</span><span class="step">04 Qualify</span><span class="step">05 Book</span></div></div><div class="card"><div id="formView"><h2>📞 Request a Call</h2><p class="sub">Tell us what you need. A business representative can contact you about this enquiry.</p><form id="f"><div class="field"><label>Industry</label><select id="industry"><option value="education">Education</option><option>Home Services</option><option>Construction</option><option>Plumbing</option><option>Electrical</option><option>Solar & Energy</option><option>Security</option><option>Automotive</option><option>Healthcare</option><option>Dental</option><option>Real Estate</option><option>Legal</option><option>Financial Services</option><option>Manufacturing</option><option>Furniture</option><option>Apparel</option><option>Logistics</option><option>Hospitality</option><option>Beauty</option><option>Fitness</option><option>Agriculture</option><option>Engineering</option><option>IT & Technology</option><option>Professional Services</option></select></div><div class="field"><label>Your name</label><input id="name" required maxlength="120" autocomplete="name" placeholder="e.g. Thandi Mokoena"></div><div class="row"><div class="field"><label>Mobile number</label><input id="phone" required maxlength="30" inputmode="tel" autocomplete="tel" placeholder="082 123 4567"></div><div class="field"><label>Email (optional)</label><input id="email" type="email" maxlength="180" autocomplete="email" placeholder="you@example.com"></div></div><div class="field"><label>What are you interested in?</label><textarea id="interest" required maxlength="200" placeholder="Tell us briefly what you need..."></textarea></div><div class="row"><div class="field"><label>Location / campus</label><input id="campus" maxlength="120" placeholder="e.g. Durban"></div><div class="field"><label>Preferred callback time</label><select id="time"><option>As soon as possible</option><option>Morning</option><option>Afternoon</option><option>Evening</option></select></div></div><label class="consent"><input id="consent" type="checkbox" required><span>Yes, I am requesting a telephone callback about this enquiry. I understand my details will be used to handle this requested callback and related follow-up.</span></label><button class="cta" id="btn">📞 REQUEST A CALL</button><div class="note">Requested callbacks only. This flow is not an unrestricted cold-calling system.</div></form></div><div id="success" class="success"><div class="icon">✓</div><strong>Callback requested.</strong><p>Your request has been recorded and is ready for the business callback queue.</p><div class="id" id="rid"></div><p>Keep this reference for your records.</p><button class="cta" type="button" onclick="location.reload()">Request another callback</button></div></div></section><section><h2>Built for every industry.</h2><div class="grid"><div class="tile"><b>🎓 Education</b><span>Course enquiries, campus selection and admissions appointments.</span></div><div class="tile"><b>☀️ Solar & Energy</b><span>Home/business qualification and consultation booking.</span></div><div class="tile"><b>🔐 Security</b><span>Installation, armed response and monitoring enquiries.</span></div><div class="tile"><b>🏠 Real Estate</b><span>Buy, sell or rent enquiries with appointment routing.</span></div><div class="tile"><b>🚗 Automotive</b><span>Service, repair, parts and vehicle enquiries.</span></div><div class="tile"><b>🛠️ Home Services</b><span>Plumbing, electrical, construction and repair requests.</span></div></div></section><footer class="foot">IZAKHONO CALLBACK™ · Consent-first callback infrastructure · Part of IZAKHONO Agent Flow. Telephone carrier connectivity and AI voice execution remain separate infrastructure gates and are not represented as active until independently verified.</footer></div><script>const ep=location.pathname;const q=new URLSearchParams(location.search);const tenant=q.get('tenant')||'edu-build';const source=q.get('source')||q.get('utm_source')||'advert';const campaign=q.get('campaign')||q.get('utm_campaign')||'';function phone(v){return v.replace(/[^0-9+]/g,'').replace(/^00/,'+')}document.getElementById('f').onsubmit=async e=>{e.preventDefault();const b=document.getElementById('btn');b.disabled=true;b.textContent='Registering callback…';const payload={action:'callback_request',tenant_slug:tenant,full_name:document.getElementById('name').value.trim(),phone:phone(document.getElementById('phone').value),email:document.getElementById('email').value.trim()||null,interest:document.getElementById('interest').value.trim(),campus:document.getElementById('campus').value.trim()||null,preferred_time:document.getElementById('time').value,source,campaign,consent_call:true,consent_text:'Yes, I am requesting a telephone callback about this enquiry. I understand my details will be used to handle this requested callback and related follow-up.',metadata:{industry:document.getElementById('industry').value,referrer:document.referrer,utm_source:q.get('utm_source')||'',utm_medium:q.get('utm_medium')||'',utm_campaign:q.get('utm_campaign')||''}};try{const r=await fetch(ep,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Unable to register callback');document.getElementById('formView').style.display='none';document.getElementById('success').style.display='block';document.getElementById('rid').textContent='Reference: '+d.request_id}catch(x){alert(x.message);b.disabled=false;b.textContent='📞 REQUEST A CALL'}};</script></body></html>`;

async function callbackRequest(body:any){const tenant_slug=clean(body.tenant_slug||'edu-build',80).toLowerCase();const full_name=clean(body.full_name,120);const phone=clean(body.phone,30).replace(/[^0-9+]/g,'').replace(/^00/,'+');const email=clean(body.email,180).toLowerCase()||null;const interest=clean(body.interest,160);const campus=clean(body.campus,120)||null;const preferred_time=clean(body.preferred_time,80)||null;const source=clean(body.source||'advert',80);const campaign=clean(body.campaign,160)||null;const consent_text=clean(body.consent_text,600);if(full_name.length<2)return{ok:false,error:'Please provide your name.'};if(!/^\+?[0-9]{9,20}$/.test(phone))return{ok:false,error:'Please provide a valid mobile number.'};if(!interest)return{ok:false,error:'Please tell us what you are interested in.'};if(body.consent_call!==true||consent_text.length<20)return{ok:false,error:'Please confirm that you want a callback.'};if(email&&!/^\S+@\S+\.\S+$/.test(email))return{ok:false,error:'Please provide a valid email address.'};const cutoff=new Date(Date.now()-10*60*1000).toISOString();const duplicate=await db('izakhono_callback_requests?tenant_slug=eq.'+encodeURIComponent(tenant_slug)+'&phone=eq.'+encodeURIComponent(phone)+'&do_not_call=eq.false&created_at=gte.'+encodeURIComponent(cutoff)+'&select=id,status,created_at&order=created_at.desc&limit=1');if(duplicate?.[0])return{ok:true,request_id:duplicate[0].id,status:duplicate[0].status,duplicate:true};const rows=await db('izakhono_callback_requests',{method:'POST',headers:{prefer:'return=representation'},body:JSON.stringify({tenant_slug,full_name,phone,email,interest,campus,preferred_time,source,campaign,consent_call:true,consent_text,consent_at:new Date().toISOString(),status:'requested',metadata:body.metadata&&typeof body.metadata==='object'?body.metadata:{}})});const row=rows?.[0];if(!row)throw Error('Callback request was not created');return{ok:true,request_id:row.id,status:row.status,created_at:row.created_at,duplicate:false}}

Deno.serve(async(req)=>{const u=new URL(req.url);const isCallback=u.searchParams.get('callback')==='1'||u.searchParams.get('app')==='callback';if(isCallback){const h=callbackCors();if(req.method==='OPTIONS')return new Response('ok',{headers:h});if(req.method==='GET')return new Response(CALLBACK_HTML,{headers:{...h,'content-type':'text/html; charset=utf-8'}});if(req.method!=='POST')return new Response(JSON.stringify({ok:false,error:'Method not allowed'}),{status:405,headers:h});try{const body=await req.json();const result=await callbackRequest(body);return new Response(JSON.stringify(result),{status:result.ok?(result.duplicate?200:201):400,headers:h})}catch(e){console.error('CALLBACK',e);return new Response(JSON.stringify({ok:false,error:'Unable to process callback request'}),{status:503,headers:h})}}
const origin=req.headers.get('origin');const h=cors(origin);if(req.method==='OPTIONS')return new Response('ok',{headers:h});if(req.method==='GET'){try{const registry=await db('iz_portfolio_growth_platforms?select=id&status=eq.active&launch_stage=eq.public');let bridge=false;try{const probe=await fetch(OWNED_FABRIC_URL,{method:'OPTIONS',headers:{origin:BRIDGE_ORIGIN,'access-control-request-method':'POST'},signal:AbortSignal.timeout(2500)});bridge=probe.ok;}catch{}const health={ok:true,service:'izakhono-gateway-event',fortress_engine:'FORTRESS-CORE-1',owned_orchestration:true,provider_health:true,replay_queue:true,callback_request_engine:true,fabric_bridge:bridge,mode:'hybrid-external-resilience',payment_confirmation:false,public_platform_count:Object.keys(fabricPlatforms).length,registry_public_platform_count:Array.isArray(registry)?registry.length:0};return new Response(JSON.stringify(health),{status:200,headers:h});}catch(e){console.error('GATEWAY_HEALTH_CHECK',String((e as Error)?.message||e));return new Response(JSON.stringify({ok:false,service:'izakhono-gateway-event',error:'health_check_incomplete',diagnostic:String((e as Error)?.message||e).slice(0,240),payment_confirmation:false}),{status:503,headers:h});}}if(req.method!=='POST')return new Response(JSON.stringify({error:'Method not allowed'}),{status:405,headers:h});try{const body=await req.json();if(body?.action==='fortress_health')return new Response(JSON.stringify(await fortressHealth()),{status:200,headers:h});if(body?.action==='fortress_route')return new Response(JSON.stringify(await fortressRoute(body)),{status:201,headers:h});if(body?.action==='fortress_replay')return new Response(JSON.stringify(await fortressReplay(clean(body.id,100))||{error:'transaction_not_found'}),{status:200,headers:h});
const incomingEventType=clean(body?.event_type,100);
if(incomingEventType==='payment.confirmed')return new Response(JSON.stringify({error:'payment_confirmation_not_accepted_on_public_intake'}),{status:403,headers:h});
if(body?.fabric_bridge===true||['lead.created','checkout.started','quote.requested'].includes(incomingEventType)){
  const platform=clean(body?.platform_id,80).toLowerCase();
  const ref=clean(body?.subject_ref||body?.external_ref||body?.event_id,180);
  if(!platform||!ref)return new Response(JSON.stringify({error:'platform_id_and_subject_ref_required'}),{status:400,headers:h});
  if(platform==='faisready'&&incomingEventType==='lead.created'){
    const contact=body.contact&&typeof body.contact==='object'?body.contact:{};
    const opportunity=body.opportunity&&typeof body.opportunity==='object'?body.opportunity:{};
    const bridgeBody={...body,contact:{...contact,name:contact.name||contact.contact}};
    try{normalizeFabric(bridgeBody,origin||'')}catch(error){const status=Number((error as any)?.status||400);return new Response(JSON.stringify({error:String((error as Error)?.message||'Invalid bridge request')}),{status,headers:h})}
    const full_name=clean(contact.name||contact.contact,120);
    const email=clean(contact.email,180).toLowerCase()||null;
    const mobile=clean(contact.phone,40).replace(/[^0-9+]/g,'')||null;
    const organisation=clean(contact.company,180)||null;
    const title=clean(opportunity.title,160);
    const match=title.match(/\b(RE1|RE3|RE4|RE5)\b/);
    const exam_pathway=/RE1\s*\+\s*RE5|bundle/i.test(title)?'RE1 + RE5':(match?match[1]:'GENERAL');
    const consent=body.consent_to_contact===true;
    const validEmail=!email||/^\S+@\S+\.\S+$/.test(email);
    const validPhone=!mobile||/^\+?[0-9]{9,20}$/.test(mobile);
    if(!full_name||(!email&&!mobile)||!validEmail||!validPhone||!consent)
      return new Response(JSON.stringify({error:'valid_contact_details_and_explicit_consent_required'}),{status:400,headers:h});
    const lead={source_ref:ref,full_name,email,mobile,organisation,sector:'financial_services',exam_pathway,preferred_channel:email?'email':'whatsapp',source:clean(contact.source||'faisready-web',120)||'faisready-web',campaign:clean(body.campaign||'regulatory-exams',120)||'regulatory-exams',consent_to_contact:true,consent_notice_version:'2026-12-05'};
    const inserted=await db('faisready_professional_exam_leads?on_conflict=source_ref',{method:'POST',headers:{prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(lead)});
    let saved=inserted?.[0]||null;
    if(!saved){const existing=await db('faisready_professional_exam_leads?source_ref=eq.'+encodeURIComponent(ref)+'&select=id,status&limit=1');saved=existing?.[0]||null;}
    if(!saved)throw Error('FAISReady lead persistence could not be confirmed');
    const result=await handleFabric(bridgeBody,origin||'',h);
    const payload=await result.clone().json().catch(()=>({}));
    return new Response(JSON.stringify({ok:true,lead_id:saved.id,delivery:payload.delivery||'external-resilience',owned_forward_status:payload.owned_forward_status??null}),{status:result.status,headers:h});
  }
  return await handleFabric(body,origin||'',h);
}const platform=clean(body?.platform_slug,80)||'gateway';const eventType=clean(body?.event_type,100);if(!allowedEvents.has(eventType)||!allowedPlatforms.has(platform))return new Response(JSON.stringify({error:'Invalid event'}),{status:400,headers:h});await db('izakhono_gateway_events',{method:'POST',headers:{prefer:'return=minimal'},body:JSON.stringify({event_type:eventType,platform_slug:platform,referrer_host:refHost(clean(body?.referrer,1000))||null,utm_source:clean(body?.utm_source,120)||null,utm_medium:clean(body?.utm_medium,120)||null,utm_campaign:clean(body?.utm_campaign,160)||null})});return new Response(JSON.stringify({ok:true}),{status:201,headers:h})}catch(e){const status=Number((e as any)?.status||503);console.error('FORTRESS',e);return new Response(JSON.stringify({ok:false,error:status>=500?'Unable to process request':String((e as Error)?.message||'Invalid request'),engine:'FORTRESS-CORE-1'}),{status:status>=400&&status<=599?status:503,headers:h})}});