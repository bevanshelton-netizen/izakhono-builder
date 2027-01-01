import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { PAGE_REGISTRY, validateRevenueEvent, summarizeRevenueEvents, getPublicProofs } from "./revenue.mjs";
import { signIkhokhaRequest, verifyIkhokhaCallback } from "./ikhokha.mjs";
import { createGrowthStore } from "./storage.mjs";

const __dirname=path.dirname(fileURLToPath(import.meta.url));
const PORT=Number(process.env.PORT||8096);
const DATA_DIR=process.env.GROWTH_DATA_DIR||path.join(__dirname,".data");
const LEADS_FILE=path.join(DATA_DIR,"leads.json");
const REVENUE_FILE=path.join(DATA_DIR,"revenue-events.json");
const IK_ORDERS_FILE=path.join(DATA_DIR,"ikhokha-orders.json");
const IK_APPID=process.env.IK_APPID||"";
const IK_APPSECRET=process.env.IK_APPSECRET||"";
const IK_ENTITY_ID=process.env.IK_ENTITY_ID||"";
const IK_MODE=process.env.IK_MODE||"";
const PUBLIC_BASE_URL=(process.env.GROWTH_PUBLIC_BASE_URL||"").replace(/\/$/,"");
const IK_API_URL="https://api.ikhokha.com/public-api/v1/api/payment";
const IK_CALLBACK_PATH="/api/payments/ikhokha/callback";
const IK_CALLBACK_URL=PUBLIC_BASE_URL+IK_CALLBACK_PATH;
const ADMIN_TOKEN=process.env.GROWTH_ADMIN_TOKEN||"";
const CRM_URL=(process.env.CRM_URL||"").replace(/\/$/,"");
const CRM_TOKEN=process.env.CRM_INGEST_TOKEN||"";
const CRM_RETRY_DELAYS_MS=[60_000,300_000,900_000,3_600_000,21_600_000,86_400_000];
const CRM_MAX_ATTEMPTS=8;
const ENTITY_ID=process.env.GROWTH_ENTITY_ID||"izakhono-africa";
const campaigns=JSON.parse(await fs.readFile(path.join(__dirname,"campaigns","wave1.json"),"utf8"));
await fs.mkdir(DATA_DIR,{recursive:true});
const rate=new Map();

const now=()=>new Date().toISOString();
const clean=(v,n=500)=>String(v??"").trim().replace(/[\u0000-\u001f\u007f]/g," ").slice(0,n);
const uid=p=>p+"_"+crypto.randomBytes(8).toString("hex");
const esc=v=>String(v??"").replace(/[&<>"']/g,s=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[s]));
function json(res,status,data){res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer"});res.end(JSON.stringify(data))}
async function readBody(req){let s="";for await(const c of req){s+=c;if(Buffer.byteLength(s)>262144)throw Object.assign(new Error("payload too large"),{status:413})}if(!s)return{};try{return JSON.parse(s)}catch{throw Object.assign(new Error("invalid json"),{status:400})}}
const storage = await createGrowthStore({
  mode: process.env.GROWTH_STORAGE || "json",
  databaseUrl: process.env.DATABASE_URL || "",
  dataDir: DATA_DIR,
  entityId: process.env.GROWTH_ENTITY_ID || "izakhono-africa"
});
await storage.initialize();
const readLeads=()=>storage.readLeads();
const writeLeads=x=>storage.writeLeads(x);
const readRevenueEvents=()=>storage.readRevenueEvents();
const writeRevenueEvents=x=>storage.writeRevenueEvents(x);
const readIkOrders=()=>storage.readIkOrders();
const writeIkOrders=x=>storage.writeIkOrders(x);

function isAdmin(req){const raw=req.headers.authorization||"";return Boolean(ADMIN_TOKEN)&&raw===("Bearer "+ADMIN_TOKEN)}
function getCampaign(slug){return campaigns.campaigns.find(x=>x.slug===slug)}
const PUBLIC_READY_MODES=new Set(["DIRECT_OUTREACH_READY","VERIFIED_PUBLIC_CTA","VERIFIED_FREE_ACQUISITION_ONLY"]);
function isPublicReadyCampaign(c){return Boolean(c&&PUBLIC_READY_MODES.has(c.mode))}
function launchPack(c){
  if(!c)return null;
  const destination=clean(c.destination_url,500);
  const proof=(c.evidence&&typeof c.evidence==="object")?c.evidence:{};
  const base={
    schema:"izakhono.live.launch.pack.v1",
    source:"IZAKHONO CREATE",
    distributor:"IZAKHONO ADS",
    campaign:c.slug,
    product:c.product,
    display_name:c.display_name,
    audience:c.audience,
    offer:c.offer,
    cta:c.cta,
    destination_url:destination||null,
    mode:c.mode,
    priority:c.priority||2,
    verified_public_destination:isPublicReadyCampaign(c)&&Boolean(destination),
    evidence:proof,
    spend_status:"NOT_AUTHORISED",
    paid_media:false,
    approval_required_for_paid_media:true,
    guardrails:Array.isArray(c.guardrails)?c.guardrails:[],
    privacy:{behavioural_tracking:false,advertising_ids:false,tracking_cookies:false}
  };
  const hook1=c.display_name+": "+c.offer;
  const hook2="For "+c.audience+": "+c.cta+".";
  const hook3="One clear next step: "+c.cta+".";
  return{
    ...base,
    creative:{
      hooks:[hook1,hook2,hook3],
      whatsapp:hook1+" "+(destination?destination:""),
      linkedin:hook2+" "+c.offer+" "+(destination?destination:""),
      organic_social:hook1+" "+hook3+" "+(destination?destination:""),
      email:{subject:c.display_name+" — "+c.cta,body:c.offer+"\n\n"+c.cta+(destination?"\n"+destination:"")},
      short_video:{seconds:20,script:["Problem: speak directly to "+c.audience+".","Offer: "+c.offer,"CTA: "+c.cta+(destination?" — "+destination:"")]}
    },
    distribution:{
      owned_cross_promotion:(c.channels||[]).includes("portfolio-cross-promotion")||(c.channels||[]).some(x=>["KORA","Allegro","WORKNOW"].includes(x)),
      warm_email:(c.channels||[]).includes("warm-email"),
      whatsapp:(c.channels||[]).includes("WhatsApp"),
      organic_social:(c.channels||[]).includes("organic-social"),
      partner_outreach:(c.channels||[]).some(x=>String(x).includes("partner")),
      paid_media:false
    },
    generated_at:now()
  };
}
function rateOk(req){const key=clean((req.headers["x-forwarded-for"]||req.socket.remoteAddress||"").split(",")[0],80)||"unknown",t=Date.now(),windowMs=3600000;const xs=(rate.get(key)||[]).filter(x=>t-x<windowMs);if(xs.length>=10){rate.set(key,xs);return false}xs.push(t);rate.set(key,xs);return true}
function pack(input){const product=clean(input.product,120),audience=clean(input.audience,240),offer=clean(input.offer,500),cta=clean(input.cta||"Learn more",120);return{schema:"izakhono.marketing.package.v1",source:"IZAKHONO CREATE",generated_by:"IZAKHONO Growth Engine",campaign_name:product+" — Growth campaign",product,audience,offer,cta,channels:["WhatsApp","email","LinkedIn","organic social","portfolio cross-promotion"],spend_status:"NOT_AUTHORISED",compliance_status:"REQUIRES_PRODUCT_GATE",creative:{variants:[{channel:"WhatsApp",copy:product+": "+offer+" "+cta+"."},{channel:"Email",subject:product+" — "+cta,copy:"For "+audience+": "+offer+" Reply to discuss the next step."},{channel:"LinkedIn",copy:offer+" Built for "+audience+". "+cta+"."},{channel:"Short video",copy:"Problem. Offer. Proof. "+offer+" "+cta+"."}]},privacy:{behavioural_tracking:false,advertising_ids:false,tracking_cookies:false},created_at:now()}}

const DIAGNOSTIC_OPTIONS={
  revenue_band:new Set(["starting_under_50k","50k_250k","250k_1m","1m_plus","prefer_not"]),
  goal:new Set(["customers","website_commerce","marketing","automation_ai","staffing","finance_admin","hosting_email","security_trust"]),
  urgency:new Set(["now_30_days","1_3_months","exploring"]),
  sales_process:new Set(["none","manual","repeatable","automated"]),
  digital_foundation:new Set(["no_site","basic_site","active_site","integrated_stack"]),
  buying_mode:new Set(["self_serve","guided","enterprise"])
};
const PRODUCT_MAP={
  customers:["izakhono-growth-engine","izakhono-ads","izakhono-crm"],
  website_commerce:["izakhono-host","izakhono-builder","izakhono-growth-engine"],
  marketing:["izakhono-growth-engine","izakhono-ads","izakhono-crm"],
  automation_ai:["izakhono-flow","izakhono-flowiq","izakhono-business-ai"],
  staffing:["izakhono-crm","izakhono-flow","izakhono-growth-engine"],
  finance_admin:["izakhono-finance-core","izakhono-flow","izakhono-crm"],
  hosting_email:["izakhono-host","izakhono-builder","izakhono-crm"],
  security_trust:["izakhono-fortress","izakhono-host","izakhono-crm"]
};
const FOCUS={
  customers:"customer acquisition and conversion",
  website_commerce:"website and digital conversion",
  marketing:"marketing execution and demand generation",
  automation_ai:"workflow automation and practical AI",
  staffing:"people pipeline and operating workflow",
  finance_admin:"finance, administration and workflow control",
  hosting_email:"professional hosting, email and digital foundation",
  security_trust:"security, fraud prevention and customer trust"
};
function pick(v,key,fallback){const x=clean(v,80);return DIAGNOSTIC_OPTIONS[key].has(x)?x:fallback}
function growthDiagnostic(input={}){
  const revenue_band=pick(input.revenue_band,"revenue_band","prefer_not");
  const goal=pick(input.goal,"goal","customers");
  const urgency=pick(input.urgency,"urgency","exploring");
  const sales_process=pick(input.sales_process,"sales_process","manual");
  const digital_foundation=pick(input.digital_foundation,"digital_foundation","basic_site");
  const buying_mode=pick(input.buying_mode,"buying_mode","guided");
  const laneByRevenue={starting_under_50k:"FOUNDATION", "50k_250k":"GROWTH", "250k_1m":"SCALE", "1m_plus":"ENTERPRISE", prefer_not:"GROWTH"};
  const baseScore={starting_under_50k:20,"50k_250k":40,"250k_1m":60,"1m_plus":80,prefer_not:35}[revenue_band];
  let score=baseScore+(urgency==="now_30_days"?10:urgency==="1_3_months"?5:0)+(sales_process==="none"||sales_process==="manual"?5:0)+(digital_foundation==="no_site"||digital_foundation==="basic_site"?5:0)+(buying_mode==="enterprise"?5:0);
  score=Math.min(100,score);
  let lane=laneByRevenue[revenue_band];
  if(buying_mode==="enterprise"&&lane!=="FOUNDATION")lane="ENTERPRISE";
  const focus=FOCUS[goal];
  const actionByLane={
    FOUNDATION:["Establish the minimum professional digital foundation.","Launch one measurable lead path with a clear offer and call to action.","Capture every enquiry in CRM and follow up consistently."],
    GROWTH:["Tighten the offer and conversion journey around one priority audience.","Run a multi-channel campaign with owned lead capture and CRM handoff.","Automate follow-up and measure enquiry-to-revenue conversion."],
    SCALE:["Connect campaign, CRM and operating workflows so growth does not depend on manual handoffs.","Use automation and AI where it removes repeat work or improves response speed.","Track pipeline, conversion and revenue outcomes as one operating system."],
    ENTERPRISE:["Design a governed enterprise pilot around a measurable commercial or operational outcome.","Integrate CRM, automation, infrastructure and security controls through owned-first interfaces.","Scale only after the pilot produces verified results and operational evidence."]
  };
  return{
    schema:"izakhono.growth.diagnostic.v1",
    lane,
    lead_score:score,
    focus,
    summary:`Your highest-value next move is to strengthen ${focus} through a ${lane.toLowerCase()} execution path.`,
    answers:{revenue_band,goal,urgency,sales_process,digital_foundation,buying_mode},
    actions:actionByLane[lane],
    recommended_products:PRODUCT_MAP[goal],
    next_steps:["start_now","request_whatsapp","book_strategy","get_proposal"],
    privacy:{behavioural_tracking:false,advertising_ids:false,tracking_cookies:false},
    generated_at:now()
  };
}

async function pushCRM(lead){
  if(!CRM_URL||!CRM_TOKEN)return{ok:false,reason:"CRM adapter not configured"};
  const profile=lead.growth_profile;const tags=["growth-engine",lead.campaign,profile?.lane&&("lane-"+profile.lane.toLowerCase()),profile?.focus&&("focus-"+profile.focus.replace(/[^a-z0-9]+/gi,"-").toLowerCase())].filter(Boolean);const payload={contact:{name:lead.name,email:lead.email,phone:lead.phone,company:lead.company,source:"IZAKHONO Growth Engine",tags},deal:{external_ref:lead.id,title:(lead.company||lead.name||"Lead")+" — "+lead.campaign,source:"IZAKHONO Growth Engine",next_action:lead.intent?("Growth diagnostic next step: "+lead.intent):"Respond to qualified Growth Engine enquiry"},note:lead.message||"Growth Engine enquiry"};
  try{
    const r=await fetch(CRM_URL+"/api/intake",{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+CRM_TOKEN,"X-Entity-ID":ENTITY_ID,"X-Platform-ID":lead.product||"izakhono-growth-engine"},body:JSON.stringify(payload),signal:AbortSignal.timeout(5000)});
    return{ok:r.ok,status:r.status,result:await r.json().catch(()=>({}))};
  }catch{return{ok:false,reason:"CRM adapter temporarily unavailable"}}
}
async function attemptCRMDelivery(leads,lead){
  lead.crm_attempts=(Number(lead.crm_attempts)||0)+1;
  lead.crm_last_attempt_at=now();
  const result=await pushCRM(lead);
  if(result.ok){lead.crm_status="pushed";lead.crm_pushed_at=now();delete lead.crm_next_retry_at;delete lead.crm_last_error;}
  else{lead.crm_status=lead.crm_attempts>=CRM_MAX_ATTEMPTS?"dead_letter":"queued";if(lead.crm_status==="queued"){const delay=CRM_RETRY_DELAYS_MS[Math.min(lead.crm_attempts-1,CRM_RETRY_DELAYS_MS.length-1)];lead.crm_next_retry_at=new Date(Date.now()+delay).toISOString();}else{delete lead.crm_next_retry_at;lead.crm_dead_lettered_at=now();}lead.crm_last_error=result.reason||("CRM returned HTTP "+(result.status||"unknown"));}
  await writeLeads(leads);
  return result;
}
function landing(c){
  const gated=!isPublicReadyCampaign(c);
  const liveDestination=isPublicReadyCampaign(c)&&clean(c.destination_url,500)?clean(c.destination_url,500):"";
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(c.display_name)}</title><style>body{font-family:Arial,sans-serif;background:#071421;color:#eef6fb;margin:0}main{max-width:860px;margin:auto;padding:60px 22px}.ey{color:#f0c45c;font-weight:800;letter-spacing:.14em}.card{background:#0e263b;border:1px solid #24516a;border-radius:20px;padding:28px}h1{font-size:clamp(2.4rem,8vw,5rem);line-height:.95}.cta{background:#f0c45c;color:#14202a;padding:12px 16px;border:0;border-radius:9px;font-weight:800}input,textarea{width:100%;box-sizing:border-box;margin:6px 0 14px;padding:12px;border-radius:8px;border:1px solid #31586e;background:#071522;color:white}.note{color:#adc2d0;font-size:.85rem}.warn{padding:10px;border-radius:9px;background:#392d16;color:#ffe8a9}</style></head><body><main><p class="ey">IZAKHONO AFRICA</p><h1>${esc(c.display_name)}</h1><p>${esc(c.offer)}</p>${gated?'<p class="warn">Broad campaign distribution is held until the destination/customer journey passes verification. Direct enquiries are still accepted.</p>':""}${liveDestination?'<p><a class="cta" href="'+esc(liveDestination)+'" rel="noreferrer">OPEN LIVE PRODUCT →</a></p>':""}<div class="card"><h2>${esc(c.cta)}</h2><form id="lead"><input type="hidden" name="campaign" value="${esc(c.slug)}"><label>Name<input name="name" required></label><label>Company<input name="company"></label><label>Email<input name="email" type="email"></label><label>Phone<input name="phone"></label><label>What do you need?<textarea name="message"></textarea></label><label style="display:none">Website<input name="website" tabindex="-1" autocomplete="off"></label><label><input style="width:auto" type="checkbox" name="consent" required> I agree to be contacted about this enquiry.</label><button class="cta">Send enquiry</button><p id="status" class="note"></p></form></div><p class="note">No tracking cookies or advertising IDs. Your enquiry is used to respond to this request.</p><script>document.getElementById("lead").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target),p=Object.fromEntries(f.entries());p.consent=f.get("consent")==="on";const r=await fetch("/api/public/lead",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(p)});const j=await r.json();document.getElementById("status").textContent=r.ok?"Thank you. Your enquiry has been received.":(j.error||"Unable to submit.");if(r.ok)e.target.reset()})</script></main></body></html>`;
}
async function staticFile(url,res){const rel=url.pathname==="/"?"index.html":url.pathname.replace(/^\/+/,"");const normalized=rel.endsWith("/")?rel+"index.html":rel;const root=path.resolve(__dirname,"public"),full=path.resolve(root,normalized);const relative=path.relative(root,full);if(!relative||relative.startsWith(".."+path.sep)||relative===".."||path.isAbsolute(relative))return false;try{const data=await fs.readFile(full),ext=path.extname(full),type=ext===".html"?"text/html; charset=utf-8":ext===".css"?"text/css; charset=utf-8":ext===".js"?"text/javascript; charset=utf-8":"application/octet-stream";res.writeHead(200,{"content-type":type,"cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","content-security-policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'"});res.end(data);return true}catch(e){if(e.code==="ENOENT")return false;throw e}}
export async function handler(req,res){
  try{
    const url=new URL(req.url,`http://${req.headers.host||"localhost"}`);
    if(req.method==="GET"&&url.pathname==="/health")return json(res,200,{ok:true,service:"izakhono-growth-engine",version:"0.3.0",owned_first:true,storage:storage.mode,crm_adapter:Boolean(CRM_URL&&CRM_TOKEN),public_live_verified:false});

    if(req.method==="GET"&&url.pathname==="/api/revenue/dashboard"){if(!isAdmin(req))return json(res,401,{error:"unauthorized"});const events=await readRevenueEvents();return json(res,200,{pages:PAGE_REGISTRY,summary:summarizeRevenueEvents(events),event_count:events.length,ikhokha_configured:Boolean(IK_APPID&&IK_APPSECRET&&IK_ENTITY_ID&&IK_MODE&&PUBLIC_BASE_URL),verification_note:"Provider-confirmed entries are created only from a verified iKhokha callback."})}
    if(req.method==="GET"&&url.pathname==="/api/revenue/events"){if(!isAdmin(req))return json(res,401,{error:"unauthorized"});return json(res,200,{items:await readRevenueEvents()})}
    if(req.method==="POST"&&url.pathname==="/api/revenue/events"){if(!isAdmin(req))return json(res,401,{error:"unauthorized"});const input=await readBody(req),validated=validateRevenueEvent(input);if(!validated.ok)return json(res,400,{error:validated.error});if(!PAGE_REGISTRY.some(p=>p.slug===validated.event.property))return json(res,400,{error:"unknown portfolio property"});const events=await readRevenueEvents();if(events.some(e=>e.property===validated.event.property&&e.type===validated.event.type&&e.payment_reference===validated.event.payment_reference))return json(res,409,{error:"this payment reference has already been recorded for this property and event type"});const event={...validated.event,id:uid("rev"),recorded_at:now()};events.push(event);await writeRevenueEvents(events);await storage.recordAuditEvent({actor_type:"owner",action:"revenue.manual_recorded",resource_type:"revenue_event",resource_id:event.id,details:{property:event.property,type:event.type,amount_minor:event.amount_minor,currency:event.currency,verification_status:event.verification_status}});return json(res,201,{ok:true,event:{id:event.id,property:event.property,type:event.type,amount_minor:event.amount_minor,currency:event.currency,verification_status:event.verification_status}})}
    if(req.method==="POST"&&url.pathname==="/api/checkout/ikhokha"){if(!isAdmin(req))return json(res,401,{error:"unauthorized"});if(!IK_APPID||!IK_APPSECRET||!IK_ENTITY_ID||!IK_MODE||!PUBLIC_BASE_URL)return json(res,503,{error:"iKhokha credentials, mode and public base URL must be configured"});const x=await readBody(req),property=clean(x.property,64),offer=clean(x.offer,100),amount=Number(x.amount);if(!PAGE_REGISTRY.some(p=>p.slug===property))return json(res,400,{error:"unknown portfolio property"});if(!offer||!Number.isFinite(amount)||amount<=0||amount>10000000)return json(res,400,{error:"valid offer and amount are required"});const orderId=uid("ik"),externalTransactionID=orderId,amountMinor=Math.round(amount*100),body={entityID:IK_ENTITY_ID,externalEntityID:property,amount:amountMinor,currency:"ZAR",requesterUrl:PUBLIC_BASE_URL,description:offer.slice(0,120),paymentReference:orderId,mode:IK_MODE,externalTransactionID,urls:{callbackUrl:IK_CALLBACK_URL,successPageUrl:PUBLIC_BASE_URL+"/payment/success",failurePageUrl:PUBLIC_BASE_URL+"/payment/failure",cancelUrl:PUBLIC_BASE_URL+"/payment/cancel"}};const requestBody=JSON.stringify(body),path="/public-api/v1/api/payment",signature=signIkhokhaRequest(path,requestBody,IK_APPSECRET);const response=await fetch(IK_API_URL,{method:"POST",headers:{"content-type":"application/json","accept":"application/json","IK-APPID":IK_APPID.trim(),"IK-SIGN":signature},body:requestBody});const result=await response.json().catch(()=>({}));let paymentUrl;try{paymentUrl=new URL(result.paylinkUrl)}catch{}if(!response.ok||result.responseCode!=="00"||!paymentUrl||paymentUrl.protocol!=="https:"||paymentUrl.hostname!=="securepay.ikhokha.red"||!result.paylinkID)return json(res,502,{error:"iKhokha did not return a verified payment link",provider_response_code:clean(result.responseCode,40)});const orders=await readIkOrders();orders.push({id:orderId,property,offer,amount_minor:amountMinor,currency:"ZAR",external_transaction_id:externalTransactionID,paylink_id:result.paylinkID,paylink_url:result.paylinkUrl,status:"pending",created_at:now()});await writeIkOrders(orders);await storage.recordAuditEvent({actor_type:"owner",action:"payment_link.created",resource_type:"payment_order",resource_id:orderId,details:{property,amount_minor:amountMinor,currency:"ZAR",provider:"iKhokha"}});return json(res,201,{ok:true,order_id:orderId,payment_url:result.paylinkUrl,status:"pending"})}
    if(req.method==="POST"&&url.pathname===IK_CALLBACK_PATH){
      if(!IK_APPID||!IK_APPSECRET||!IK_CALLBACK_URL)return json(res,503,{error:"iKhokha callback is not configured"});
      const body=await readBody(req);delete body.text;
      const receivedApp=req.headers["ik-appid"]||"",receivedSign=req.headers["ik-sign"]||"";
      if(receivedApp!==IK_APPID||!verifyIkhokhaCallback(new URL(IK_CALLBACK_URL).pathname,body,receivedSign,IK_APPSECRET))return json(res,403,{error:"invalid iKhokha callback signature"});
      const tx=clean(body.externalTransactionID,120),paylink=clean(body.paylinkID,120),timestamp=now();
      if(body.status!=="SUCCESS"||body.responseCode!=="00"){
        const failed=await storage.markPaymentFailed({externalTransactionId:tx,paylinkId:paylink,status:clean(body.status,30),updatedAt:timestamp});
        if(!failed.found)return json(res,404,{error:"payment order not found"});
        return json(res,200,{ok:true,status:failed.status});
      }
      const settled=await storage.recordVerifiedPayment({externalTransactionId:tx,paylinkId:paylink,eventId:uid("rev"),recordedAt:timestamp});
      if(!settled.found)return json(res,404,{error:"payment order not found"});
      return json(res,200,{ok:true,status:"paid",duplicate:settled.duplicate});
    }
    if(req.method==="GET"&&url.pathname==="/api/public/proof"){const property=clean(url.searchParams.get("property"),64);return json(res,200,{items:getPublicProofs(await readRevenueEvents(),property)})}
    if(req.method==="GET"&&url.pathname==="/api/campaigns")return json(res,200,campaigns);
    const launchPackMatch=url.pathname.match(/^\/api\/campaigns\/([^/]+)\/launch-pack$/);
    if(req.method==="GET"&&launchPackMatch){const campaign=getCampaign(decodeURIComponent(launchPackMatch[1]));if(!campaign)return json(res,404,{error:"campaign not found"});return json(res,200,launchPack(campaign))}
    if(req.method==="POST"&&url.pathname==="/api/public/growth-diagnostic"){if(!rateOk(req))return json(res,429,{error:"too many requests"});const x=await readBody(req);return json(res,200,growthDiagnostic(x))}
    if(req.method==="GET"&&url.pathname==="/api/dashboard"){const leads=await readLeads();return json(res,200,{campaigns:campaigns.campaigns.length,direct_outreach_ready:campaigns.campaigns.filter(x=>x.mode==="DIRECT_OUTREACH_READY").length,leads:leads.length,diagnostic_leads:leads.filter(x=>x.campaign==="growth-diagnostic").length,crm_pushed:leads.filter(x=>x.crm_status==="pushed").length})}
    if(req.method==="POST"&&url.pathname==="/api/campaigns/generate"){const x=await readBody(req);if(!clean(x.product)||!clean(x.audience)||!clean(x.offer))return json(res,400,{error:"product, audience and offer are required"});return json(res,201,pack(x))}
    
    if(req.method==="POST"&&url.pathname==="/api/public/growth-diagnostic/lead"){if(!rateOk(req))return json(res,429,{error:"too many requests"});const x=await readBody(req);if(clean(x.website))return json(res,202,{ok:true});const email=clean(x.email,200),phone=clean(x.phone,80);if(!x.consent)return json(res,400,{error:"contact consent is required"});if(!email&&!phone)return json(res,400,{error:"email or phone is required"});const profile=growthDiagnostic(x.answers||{}),allowedIntent=new Set(["start_now","request_whatsapp","book_strategy","get_proposal"]),intent=allowedIntent.has(clean(x.intent,80))?clean(x.intent,80):"get_proposal";const lead={id:uid("lead"),campaign:"growth-diagnostic",product:"izakhono-growth-engine",name:clean(x.name,160),company:clean(x.company,180),email,phone,message:clean(x.message,900)||(`Growth diagnostic: ${profile.lane} / ${profile.focus}. Requested next step: ${intent}.`),consent:true,intent,growth_profile:{lane:profile.lane,lead_score:profile.lead_score,focus:profile.focus,answers:profile.answers,recommended_products:profile.recommended_products},created_at:now(),crm_status:"queued"};const leads=await readLeads();leads.push(lead);await writeLeads(leads);await storage.recordAuditEvent({actor_type:"public",action:"lead.created",resource_type:"lead",resource_id:lead.id,details:{campaign:lead.campaign,product:lead.product}});if(CRM_URL&&CRM_TOKEN)await attemptCRMDelivery(leads,lead);return json(res,201,{ok:true,id:lead.id,crm_status:lead.crm_status,crm_next_retry_at:lead.crm_next_retry_at||null,profile})}
    if(req.method==="POST"&&url.pathname==="/api/public/lead"){if(!rateOk(req))return json(res,429,{error:"too many requests"});const x=await readBody(req);if(clean(x.website))return json(res,202,{ok:true});const campaign=getCampaign(clean(x.campaign,120)),email=clean(x.email,200),phone=clean(x.phone,80);if(!x.consent)return json(res,400,{error:"contact consent is required"});if(!email&&!phone)return json(res,400,{error:"email or phone is required"});const lead={id:uid("lead"),campaign:campaign?.slug||clean(x.campaign,120),product:campaign?.product||"izakhono-growth-engine",name:clean(x.name,160),company:clean(x.company,180),email,phone,message:clean(x.message,1500),consent:true,created_at:now(),crm_status:"queued"};const leads=await readLeads();leads.push(lead);await writeLeads(leads);await storage.recordAuditEvent({actor_type:"public",action:"lead.created",resource_type:"lead",resource_id:lead.id,details:{campaign:lead.campaign,product:lead.product}});if(CRM_URL&&CRM_TOKEN)await attemptCRMDelivery(leads,lead);return json(res,201,{ok:true,id:lead.id,crm_status:lead.crm_status,crm_next_retry_at:lead.crm_next_retry_at||null})}
    if(req.method==="GET"&&url.pathname==="/api/leads"){if(!isAdmin(req))return json(res,401,{error:"unauthorized"});return json(res,200,{items:await readLeads()})}
    if(req.method==="POST"&&url.pathname==="/api/leads/retry-crm"){
      if(!isAdmin(req))return json(res,401,{error:"unauthorized"});
      if(!CRM_URL||!CRM_TOKEN)return json(res,503,{error:"CRM adapter not configured"});
      const body=await readBody(req),limit=Math.max(1,Math.min(25,Number(body.limit)||20)),leads=await readLeads(),current=Date.now();
      const due=leads.filter(x=>x.crm_status!=="pushed"&&(Number(x.crm_attempts)||0)<CRM_MAX_ATTEMPTS&&(!x.crm_next_retry_at||Date.parse(x.crm_next_retry_at)<=current)).slice(0,limit);
      const results=[];
      for(const lead of due){const result=await attemptCRMDelivery(leads,lead);results.push({id:lead.id,ok:result.ok,status:lead.crm_status,next_retry_at:lead.crm_next_retry_at||null});}
      return json(res,200,{ok:true,processed:results.length,pushed:results.filter(x=>x.ok).length,queued:results.filter(x=>!x.ok).length,remaining_due:leads.filter(x=>x.crm_status!=="pushed"&&(Number(x.crm_attempts)||0)<CRM_MAX_ATTEMPTS&&(!x.crm_next_retry_at||Date.parse(x.crm_next_retry_at)<=Date.now())).length,results});
    }
    const m=url.pathname.match(/^\/api\/leads\/([^/]+)\/push-crm$/);if(req.method==="POST"&&m){if(!isAdmin(req))return json(res,401,{error:"unauthorized"});const leads=await readLeads(),lead=leads.find(x=>x.id===m[1]);if(!lead)return json(res,404,{error:"lead not found"});if(!CRM_URL||!CRM_TOKEN)return json(res,503,{error:"CRM adapter not configured"});const crm=await attemptCRMDelivery(leads,lead);return json(res,crm.ok?200:503,{ok:crm.ok,crm,crm_status:lead.crm_status,crm_next_retry_at:lead.crm_next_retry_at||null})}
    if(req.method==="GET"&&["/payment/success","/payment/failure","/payment/cancel"].includes(url.pathname)){
      const status=url.pathname.split("/").pop();
      const message=status==="success"?"Payment return received. Your order is only confirmed after iKhokha verifies the payment.":status==="failure"?"The payment attempt was not successful. No order has been marked paid.":"The payment was cancelled. No order has been marked paid.";
      res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"});
      return res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>IZAKHONO payment status</title></head><body><main><h1>IZAKHONO payment</h1><p>${esc(message)}</p></main></body></html>`);
    }
    if(req.method==="GET"&&url.pathname.startsWith("/l/")){const c=getCampaign(decodeURIComponent(url.pathname.slice(3)));if(!c)return json(res,404,{error:"campaign not found"});res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","content-security-policy":"default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'"});return res.end(landing(c))}
    if(req.method==="GET"&&!url.pathname.startsWith("/api/")&&await staticFile(url,res))return;
    return json(res,404,{error:"not found"});
  }catch(e){return json(res,e.status||500,{error:e.status?e.message:"internal error"})}
}
if(process.env.NODE_ENV!=="test")http.createServer(handler).listen(PORT,"0.0.0.0",()=>console.log(JSON.stringify({service:"izakhono-growth-engine",port:PORT,started_at:now()})));
