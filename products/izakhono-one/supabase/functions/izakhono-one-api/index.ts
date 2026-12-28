import { createOwnerResolver } from "./_shared/owner-auth.mjs";
import { readJsonBody, RequestBodyError } from "./_shared/request-boundary.mjs";
import { createRateLimiter, RateLimitError, RateLimitUnavailableError } from "./_shared/rate-limit.mjs";

const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type, apikey, authorization","Access-Control-Allow-Methods":"POST,GET,OPTIONS"};
const json=(x,status=200,extraHeaders={})=>new Response(JSON.stringify(x),{status,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store",...extraHeaders}});
const base=Deno.env.get("SUPABASE_URL")||"";
const secret=(()=>{try{const x=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}");if(x.default)return x.default}catch{}return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||""})();
const txt=(v,n=1200)=>String(v??"").trim().slice(0,n);
const rand=(n=24)=>{const a=new Uint8Array(n);crypto.getRandomValues(a);return[...a].map(x=>x.toString(16).padStart(2,"0")).join("")};
async function sha(v){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v));return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("")}
function serviceKeyHeaders(extra={}){const headers={apikey:secret,...extra};if(secret.startsWith("eyJ")&&secret.split(".").length===3)headers.authorization="Bearer "+secret;return headers}
async function rateHash(v){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(String(v)));return[...new Uint8Array(sig)].map(x=>x.toString(16).padStart(2,"0")).join("")}
async function db(path,method="GET",body){const headers=serviceKeyHeaders({"Content-Type":"application/json",Prefer:"return=representation"});const r=await fetch(base+"/rest/v1/"+path,{method,headers,body:body?JSON.stringify(body):undefined});const t=await r.text();let d=null;try{d=t?JSON.parse(t):null}catch{d=t}if(!r.ok)throw new Error(typeof d==="object"?(d.message||d.hint||JSON.stringify(d)):String(d));return d}
const ownerAuth=createOwnerResolver({base,secret,db});
const rateLimiter=createRateLimiter({db,hash:rateHash});
function slugify(v){return txt(v,80).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,48)||"business"}
async function centralByHash(h){const r=await db("vf_one_accounts?select=*&access_token_hash=eq."+encodeURIComponent(h)+"&limit=1");return r?.[0]||null}
async function owner(token,req,claimToken="",rateAction="one_owner_api"){const bearer=nodeBearer(req);if(bearer&&bearer.split(".").length===3)return ownerAuth.resolve(bearer,claimToken,user=>rateLimiter.consume(user.id,rateAction));if(!token)throw new Error("Owner token or verified Supabase session required.");const h=await sha(token);await rateLimiter.consume("legacy:"+h,rateAction);const a=await centralByHash(h);if(!a)throw new Error("Invalid IZAKHONO ONE token.");return{a,h,user:null}}
async function ensureModules(h,business,email,currency="ZAR"){
 const proof=await db("vf_proofforge_accounts?select=id&access_token_hash=eq."+encodeURIComponent(h)+"&limit=1");
 if(!proof?.[0])await db("vf_proofforge_accounts","POST",{public_slug:slugify(business)+"-"+rand(4),access_token_hash:h,business_name:business,owner_email:email,plan:"starter",status:"active"});
 const cash=await db("vf_cashforge_accounts?select=id&access_token_hash=eq."+encodeURIComponent(h)+"&limit=1");
 if(!cash?.[0])await db("vf_cashforge_accounts","POST",{access_token_hash:h,business_name:business,owner_email:email,currency});
 const margin=await db("vf_marginforge_accounts?select=id&access_token_hash=eq."+encodeURIComponent(h)+"&limit=1");
 if(!margin?.[0])await db("vf_marginforge_accounts","POST",{access_token_hash:h,business_name:business,owner_email:email,currency});
}
async function moduleIdentity(h){
 const [proof,cash,margin]=await Promise.all([
  db("vf_proofforge_accounts?select=business_name,owner_email&access_token_hash=eq."+encodeURIComponent(h)+"&limit=1"),
  db("vf_cashforge_accounts?select=business_name,owner_email&access_token_hash=eq."+encodeURIComponent(h)+"&limit=1"),
  db("vf_marginforge_accounts?select=business_name,owner_email&access_token_hash=eq."+encodeURIComponent(h)+"&limit=1")
 ]);
 return proof?.[0]||cash?.[0]||margin?.[0]||null;
}
async function attachPartnerReferral(a,email,code){
 code=txt(code,32).toUpperCase();if(!code)return null;
 const p=(await db("vf_partner_accounts?select=id,status&public_referral_code=eq."+encodeURIComponent(code)+"&limit=1"))?.[0];
 if(!p||["suspended","closed"].includes(p.status))return null;
 const ex=(await db("vf_partner_client_links?select=id&one_account_id=eq."+a.id+"&limit=1"))?.[0];
 if(!ex)await db("vf_partner_client_links","POST",{partner_id:p.id,one_account_id:a.id,relationship_type:"referral",status:"active"});
 let ref=(await db("vf_partner_referrals?select=id&partner_id=eq."+p.id+"&email=ilike."+encodeURIComponent(email)+"&order=created_at.desc&limit=1"))?.[0];
 if(ref)await db("vf_partner_referrals?id=eq."+ref.id,"PATCH",{status:"registered",one_account_id:a.id,updated_at:new Date().toISOString()});
 else await db("vf_partner_referrals","POST",{partner_id:p.id,business_name:a.business_name,email,status:"registered",one_account_id:a.id});
 await db("vf_partner_events","POST",{partner_id:p.id,event_type:"client_registered",detail:{one_account_id:a.id}});
 return p.id;
}

const onboardKeys=["business_profile_complete","opening_cash_complete","customers_imported","receivables_loaded","expenses_loaded","payroll_configured","insurance_review_started","first_quote_created","first_invoice_created","first_forecast_viewed"];
const onboardLabels={
 business_profile_complete:"Complete your business profile",
 opening_cash_complete:"Confirm your opening cash position",
 customers_imported:"Add your first customers or leads",
 receivables_loaded:"Load outstanding customer invoices",
 expenses_loaded:"Add recurring and current business expenses",
 payroll_configured:"Configure payroll if you employ people",
 insurance_review_started:"Review worker, asset and business protection",
 first_quote_created:"Create your first profitable quote",
 first_invoice_created:"Create or load your first invoice",
 first_forecast_viewed:"Open SUPER CFO and review the 13-week forecast"
};
async function ensureOnboarding(a){
 let row=(await db("vf_one_onboarding?select=*&account_id=eq."+a.id+"&limit=1"))?.[0];
 if(!row)row=(await db("vf_one_onboarding","POST",{account_id:a.id,business_profile_complete:!!(a.business_name&&a.owner_email&&a.base_currency),completion_pct:a.business_name&&a.owner_email&&a.base_currency?10:0,next_best_action:"Confirm your opening cash position"}))[0];
 return row;
}
function onboardCalc(row){
 const done=onboardKeys.filter(k=>!!row[k]).length,pct=Math.round(done/onboardKeys.length*100);
 const next=onboardKeys.find(k=>!row[k]);
 return{completion_pct:pct,next_best_action:next?onboardLabels[next]:"Onboarding complete",activated_at:pct>=60?(row.activated_at||new Date().toISOString()):row.activated_at||null};
}
async function requireGrowthAdmin(a){
 const p=(await db("vf_internal_owner_permissions?select=permission&account_id=eq."+a.id+"&permission=eq.growth_admin&limit=1"))?.[0];
 if(!p)throw new Error("Growth admin permission required.");
}
async function growthDashboard(a){
 await requireGrowthAdmin(a);
 const since=new Date(Date.now()-30*86400000).toISOString();
 const [platforms,events,leads,tasks,experiments,campaigns,oneHealth,oneAccounts]=await Promise.all([
  db("iz_portfolio_growth_platforms?select=slug,display_name,category,primary_goal,primary_cta,conversion_event,revenue_model,starting_price_cents,currency,public_url,campaign_url,status,launch_stage,instrumentation_mode,funnel_type&order=display_name.asc"),
  db("iz_portfolio_growth_events?select=platform_slug,event_name,utm_source,utm_medium,utm_campaign,amount_cents,currency,occurred_at&occurred_at=gte."+encodeURIComponent(since)+"&order=occurred_at.desc&limit=5000"),
  db("iz_portfolio_growth_leads?select=id,platform_slug,contact_name,business_name,email,phone,intent,lead_type,status,lead_quality,utm_source,utm_medium,utm_campaign,created_at&order=created_at.desc&limit=500"),
  db("iz_portfolio_growth_tasks?select=id,platform_slug,task_key,title,detail,priority,status,due_on&status=in.(open,in_progress,blocked)&order=priority.asc,created_at.asc&limit=200"),
  db("iz_portfolio_growth_experiments?select=id,platform_slug,experiment_key,hypothesis,variant_a,variant_b,success_event,status&status=in.(planned,running)&order=created_at.asc&limit=200"),
  db("iz_portfolio_campaign_queue?select=id,platform_slug,campaign_key,objective,audience,hook,body_copy,cta,landing_url,recommended_channels,hashtags,media_brief,status&status=in.(ready,draft)&order=created_at.asc&limit=100"),
  db("vf_business_health_checks?select=id,business_name,contact_name,email,phone,score,recommended_plan,lead_quality,marketing_consent,status,created_at&created_at=gte."+encodeURIComponent(since)+"&order=created_at.desc&limit=500"),
  db("vf_one_accounts?select=id,business_name,owner_email,plan,subscription_status,created_at&created_at=gte."+encodeURIComponent(since)+"&order=created_at.desc&limit=500")
 ]);
 const config=new Map(platforms.map(p=>[p.slug,p]));
 const by={};
 for(const p of platforms)by[p.slug]={slug:p.slug,display_name:p.display_name,status:p.status,launch_stage:p.launch_stage,instrumentation_mode:p.instrumentation_mode,page_views:0,cta_clicks:0,shares:0,leads:0,conversions:0,revenue_cents:0,currency:p.currency||"ZAR",primary_cta:p.primary_cta,public_url:p.public_url,campaign_url:p.campaign_url};
 for(const e of events){
  if(!by[e.platform_slug])continue;
  const x=by[e.platform_slug],p=config.get(e.platform_slug);
  if(e.event_name==="page_view")x.page_views++;
  if(e.event_name==="cta_click")x.cta_clicks++;
  if(e.event_name==="share")x.shares++;
  if(e.event_name==="lead_submitted")x.leads++;
  if(p&&e.event_name===p.conversion_event)x.conversions++;
  if(e.event_name==="payment_verified")x.revenue_cents+=+e.amount_cents||0;
 }
 const sourceMap={};
 for(const e of events){
  const k=e.utm_source||"direct";sourceMap[k]=(sourceMap[k]||0)+1;
 }
 // Privacy-safe ONE operational metrics: explicit submissions/accounts only; no passive visitor tracking.
 if(by["izakhono-one"]){
   by["izakhono-one"].page_views=0;
   by["izakhono-one"].cta_clicks=0;
   by["izakhono-one"].shares=0;
   by["izakhono-one"].leads=oneHealth.length;
   by["izakhono-one"].conversions=oneAccounts.filter(x=>x.subscription_status==="active").length;
 }
 const arr=Object.values(by);
 return{
  period_days:30,
  totals:{
   platforms:platforms.length,
   page_views:arr.reduce((s,x)=>s+x.page_views,0),
   cta_clicks:arr.reduce((s,x)=>s+x.cta_clicks,0),
   leads:leads.filter(x=>new Date(x.created_at)>=new Date(since)).length + oneHealth.length,
   conversions:arr.reduce((s,x)=>s+x.conversions,0),
   verified_revenue_cents:arr.reduce((s,x)=>s+x.revenue_cents,0),
   bridge_instrumented:platforms.filter(p=>p.instrumentation_mode==="bridge").length,
   open_growth_tasks:tasks.length,
   planned_experiments:experiments.length,
   ready_campaigns:campaigns.filter(x=>x.status==="ready").length
  },
  platforms:arr.sort((x,y)=>(y.conversions+y.leads+y.page_views)-(x.conversions+x.leads+x.page_views)),
  sources:Object.entries(sourceMap).map(([source,count])=>({source,count})).sort((x,y)=>y.count-x.count).slice(0,20),
  leads:[
    ...oneHealth.map(x=>({id:x.id,platform_slug:"izakhono-one",contact_name:x.contact_name||x.business_name,business_name:x.business_name,email:x.email,phone:x.phone,intent:"Business Health Check · "+x.score+"/100 · "+x.recommended_plan,lead_type:"health_check",status:x.status,lead_quality:x.lead_quality,utm_source:null,utm_medium:null,utm_campaign:null,created_at:x.created_at,marketing_consent:x.marketing_consent})),
    ...leads
  ].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,80),
  tasks:tasks.slice(0,100),
  experiments:experiments.slice(0,100),
  campaigns:campaigns.slice(0,100)
 };
}
async function dailyBrief(a,h){
 const d=await dashboard(a,h),date=new Date().toISOString().slice(0,10),headline=d.focus?.[0]?.title||"Business controls are clear today";
 const body={priority_items:d.focus||[],metrics:d.metrics||{},headline,generated_at:new Date().toISOString()};
 const ex=(await db("vf_one_daily_briefs?select=id&account_id=eq."+a.id+"&brief_date=eq."+date+"&limit=1"))?.[0];
 let row;
 if(ex)row=(await db("vf_one_daily_briefs?id=eq."+ex.id,"PATCH",body))[0];
 else row=(await db("vf_one_daily_briefs","POST",{account_id:a.id,brief_date:date,...body}))[0];
 return{brief:row,account:d.account};
}

async function dashboard(a,h){
 const [marginAcc,cashAcc,proofAcc,leads]=await Promise.all([
  db("vf_marginforge_accounts?select=id&access_token_hash=eq."+encodeURIComponent(h)+"&limit=1"),
  db("vf_cashforge_accounts?select=id&access_token_hash=eq."+encodeURIComponent(h)+"&limit=1"),
  db("vf_proofforge_accounts?select=id,public_slug&access_token_hash=eq."+encodeURIComponent(h)+"&limit=1"),
  db("vf_one_leads?select=*&account_id=eq."+a.id+"&order=created_at.desc&limit=100")
 ]);
 let quotes=[],invoices=[],requests=[],testimonials=[];
 if(marginAcc?.[0])quotes=await db("vf_marginforge_quotes?select=id,status,total_inc_vat_cents,gross_profit_cents,customer_name,title,created_at&account_id=eq."+marginAcc[0].id+"&order=created_at.desc&limit=100");
 if(cashAcc?.[0])invoices=await db("vf_cashforge_invoices?select=id,status,amount_cents,due_date,promise_date,customer_name,invoice_number,created_at&account_id=eq."+cashAcc[0].id+"&order=created_at.desc&limit=100");
 if(proofAcc?.[0]){
   [requests,testimonials]=await Promise.all([
     db("vf_proofforge_requests?select=id,status,customer_name,created_at&account_id=eq."+proofAcc[0].id+"&order=created_at.desc&limit=100"),
     db("vf_proofforge_testimonials?select=id,status,rating,permission_public,customer_name,created_at&account_id=eq."+proofAcc[0].id+"&order=created_at.desc&limit=100")
   ]);
 }
 const today=new Date();today.setHours(12,0,0,0);
 const day=s=>{const d=new Date(String(s)+"T12:00:00");return Math.round((today-d)/86400000)};
 const openInv=invoices.filter(x=>!["paid","written_off"].includes(x.status));
 const overdue=openInv.filter(x=>day(x.due_date)>0);
 const dueSoon=openInv.filter(x=>day(x.due_date)<=0&&day(x.due_date)>=-7);
 const claimed=openInv.filter(x=>x.status==="payment_claimed");
 const changes=quotes.filter(x=>x.status==="changes_requested");
 const pending=testimonials.filter(x=>x.status==="pending");
 const leadOpen=leads.filter(x=>!["won","lost"].includes(x.status));
 const focus=[];
 if(overdue.length)focus.push({kind:"collect",priority:1,title:overdue.length+" overdue invoice"+(overdue.length===1?"":"s"),detail:"R"+Math.round(overdue.reduce((s,x)=>s+(+x.amount_cents||0),0)/100).toLocaleString("en-ZA")+" needs collection attention"});
 if(claimed.length)focus.push({kind:"collect",priority:1,title:claimed.length+" payment claim"+(claimed.length===1?"":"s")+" to verify",detail:"Confirm bank receipt before closing"});
 if(changes.length)focus.push({kind:"quote",priority:2,title:changes.length+" quote change request"+(changes.length===1?"":"s"),detail:"Revise and resend while the customer is engaged"});
 if(pending.length)focus.push({kind:"proof",priority:3,title:pending.length+" testimonial"+(pending.length===1?"":"s")+" awaiting review",detail:"Approve genuine proof you are comfortable publishing"});
 if(leadOpen.length)focus.push({kind:"sell",priority:4,title:leadOpen.length+" active lead"+(leadOpen.length===1?"":"s"),detail:"Move the next conversation forward"});
 if(!focus.length)focus.push({kind:"sell",priority:5,title:"Your desk is clear",detail:"Create a lead or quote to start the flow"});
 return{
  account:{business_name:a.business_name,owner_email:a.owner_email,plan:a.plan,public_slug:a.public_slug,country_code:a.country_code,base_currency:a.base_currency,subscription_status:a.subscription_status||"trial",current_period_end:a.current_period_end||null,billing_provider:a.billing_provider||null},
  metrics:{
   active_leads:leadOpen.length,
   quote_pipeline:quotes.filter(x=>!["declined","expired"].includes(x.status)).length,
   quoted_value_cents:quotes.reduce((s,x)=>s+(+x.total_inc_vat_cents||0),0),
   overdue_count:overdue.length,
   overdue_cents:overdue.reduce((s,x)=>s+(+x.amount_cents||0),0),
   proof_pending:pending.length,
   approved_proof:testimonials.filter(x=>x.status==="approved"&&x.permission_public).length
  },
  focus:focus.sort((x,y)=>x.priority-y.priority).slice(0,6),
  recent:{leads:leads.slice(0,8),quotes:quotes.slice(0,8),invoices:invoices.slice(0,8),testimonials:testimonials.slice(0,8)},
  modules:{proof_slug:proofAcc?.[0]?.public_slug||null,due_soon:dueSoon.length}
 };
}

function metricNum(v){return Math.max(0,Math.round(Number(v)||0))}
function metricDays(v){const n=Math.round(Number(v)||30);return Math.min(90,Math.max(1,n))}
function metricRate(a,b){return b>0?Math.round((a/b)*10000)/100:0}
function metricLabel(score){if(score>=75)return "PUSH HARD";if(score>=60)return "MARKET NOW";if(score>=45)return "FIX & TEST";return "BUILD / VERIFY"}
async function metricsDashboard(a,days){
  await requireGrowthAdmin(a);
  days=metricDays(days);
  const since=new Date(Date.now()-days*86400000).toISOString(),daySince=since.slice(0,10);
  const growth=await growthDashboard(a);
  const [cfgs,warehouse,sources,targets,runs,social]=await Promise.all([
    db("iz_portfolio_growth_platforms?select=slug,display_name,category,starting_price_cents,currency,status,launch_stage,instrumentation_mode,tracking_enabled,public_url,campaign_url&order=display_name.asc"),
    db("iz_metrics_daily?select=metric_date,source_key,platform_slug,channel,spend_cents,impressions,reach,clicks,engagements,video_views,leads,conversions,revenue_cents,currency&metric_date=gte."+daySince+"&limit=20000"),
    db("iz_metrics_sources?select=source_key,display_name,provider,channel_class,status,auth_mode,last_sync_at,last_success_at,last_error,config&order=provider.asc,display_name.asc"),
    db("iz_metrics_targets?select=platform_slug,priority_weight,weekly_revenue_target_cents,weekly_lead_target,weekly_conversion_target,max_cpa_cents"),
    db("iz_metrics_sync_runs?select=source_key,status,started_at,finished_at,rows_received,rows_upserted,error_message&order=started_at.desc&limit=30"),
    db("social_analytics_daily?select=metric_date,impressions,reach,clicks,likes,comments,shares,saves,video_views,leads,revenue_cents&metric_date=gte."+daySince+"&limit=10000")
  ]);
  const by={},cmap={},tmap={};
  for(const c of cfgs||[])cmap[c.slug]=c;
  for(const t of targets||[])tmap[t.platform_slug]=t;
  for(const p of growth.platforms||[])by[p.slug]={...p,spend_cents:0,impressions:0,clicks:0,engagements:0,video_views:0,external_leads:0,external_conversions:0,external_revenue_cents:0};
  for(const m of warehouse||[]){const x=by[m.platform_slug];if(!x)continue;x.spend_cents+=metricNum(m.spend_cents);x.impressions+=metricNum(m.impressions);x.clicks+=metricNum(m.clicks);x.engagements+=metricNum(m.engagements);x.video_views+=metricNum(m.video_views);x.external_leads+=metricNum(m.leads);x.external_conversions+=metricNum(m.conversions);x.external_revenue_cents+=metricNum(m.revenue_cents)}
  const priority=[];
  for(const slug of Object.keys(by)){
    const x=by[slug],c=cmap[slug]||{},target=tmap[slug]||{};
    const totalLeads=metricNum(x.leads)+metricNum(x.external_leads),totalConv=metricNum(x.conversions)+metricNum(x.external_conversions),totalRev=metricNum(x.revenue_cents)+metricNum(x.external_revenue_cents);
    const readiness=(c.status==="active"?15:0)+(c.launch_stage==="public"?15:0)+((c.public_url||c.campaign_url)?10:0)+(c.tracking_enabled?10:0)+(c.instrumentation_mode!=="registry_only"?10:0);
    const traction=Math.min(8,metricNum(x.page_views)/50)+Math.min(6,totalLeads*2)+Math.min(6,totalConv*3);
    const economics=(metricNum(c.starting_price_cents)>0?10:0)+(totalRev>0?10:0);
    const raw=Math.round(Math.min(100,readiness+traction+economics)),weight=Number(target.priority_weight||1),score=Math.round(Math.min(100,raw*weight));
    priority.push({...x,category:c.category||null,starting_price_cents:metricNum(c.starting_price_cents),total_leads:totalLeads,total_conversions:totalConv,total_revenue_cents:totalRev,readiness_score:Math.round(readiness),opportunity_score:score,action:metricLabel(score),ctr_pct:metricRate(metricNum(x.clicks),metricNum(x.impressions)),conversion_pct:metricRate(totalConv,Math.max(1,metricNum(x.clicks)+metricNum(x.cta_clicks))),cpa_cents:totalConv>0?Math.round(metricNum(x.spend_cents)/totalConv):null,roas:metricNum(x.spend_cents)>0?Math.round((totalRev/metricNum(x.spend_cents))*100)/100:null,target})
  }
  priority.sort((x,y)=>y.opportunity_score-x.opportunity_score||y.total_revenue_cents-x.total_revenue_cents||y.total_leads-x.total_leads);
  const totals=priority.reduce((z,x)=>({spend_cents:z.spend_cents+metricNum(x.spend_cents),impressions:z.impressions+metricNum(x.impressions),clicks:z.clicks+metricNum(x.clicks),leads:z.leads+metricNum(x.total_leads),conversions:z.conversions+metricNum(x.total_conversions),revenue_cents:z.revenue_cents+metricNum(x.total_revenue_cents)}),{spend_cents:0,impressions:0,clicks:0,leads:0,conversions:0,revenue_cents:0});
  const organic=(social||[]).reduce((z,x)=>({impressions:z.impressions+metricNum(x.impressions),reach:z.reach+metricNum(x.reach),clicks:z.clicks+metricNum(x.clicks),engagements:z.engagements+metricNum(x.likes)+metricNum(x.comments)+metricNum(x.shares)+metricNum(x.saves),video_views:z.video_views+metricNum(x.video_views),leads:z.leads+metricNum(x.leads),revenue_cents:z.revenue_cents+metricNum(x.revenue_cents)}),{impressions:0,reach:0,clicks:0,engagements:0,video_views:0,leads:0,revenue_cents:0});
  return{period_days:days,generated_at:new Date().toISOString(),totals,organic_social:organic,priority,sources,runs}
}
function metricQ(field,v){return v===null||v===undefined||v===""?field+"=is.null":field+"=eq."+encodeURIComponent(String(v))}
async function metricsImport(a,sourceKey,rows){
  await requireGrowthAdmin(a);
  sourceKey=txt(sourceKey,80);
  const source=(await db("iz_metrics_sources?select=source_key&source_key=eq."+encodeURIComponent(sourceKey)+"&limit=1"))?.[0];
  if(!source)throw new Error("Unknown metrics source.");
  if(!Array.isArray(rows)||rows.length===0)throw new Error("rows array required.");
  if(rows.length>500)throw new Error("Maximum 500 rows per import.");
  const run=(await db("iz_metrics_sync_runs","POST",{source_key:sourceKey,run_kind:"import",status:"running",rows_received:rows.length}))[0];
  let up=0;
  try{
    for(const r of rows){
      const clean={metric_date:txt(r.metric_date,10),source_key:sourceKey,platform_slug:txt(r.platform_slug,80)||null,channel:txt(r.channel,60)||"unknown",account_external_id:txt(r.account_external_id,180)||null,campaign_external_id:txt(r.campaign_external_id,180)||null,campaign_name:txt(r.campaign_name,240)||null,country_code:txt(r.country_code,8)||null,currency:(txt(r.currency,3)||"ZAR").toUpperCase(),spend_cents:metricNum(r.spend_cents),impressions:metricNum(r.impressions),reach:metricNum(r.reach),clicks:metricNum(r.clicks),engagements:metricNum(r.engagements),video_views:metricNum(r.video_views),leads:metricNum(r.leads),conversions:metricNum(r.conversions),revenue_cents:metricNum(r.revenue_cents),raw:(r.raw&&typeof r.raw==="object")?r.raw:{}};
      if(!/^\d{4}-\d{2}-\d{2}$/.test(clean.metric_date))throw new Error("Each row needs metric_date YYYY-MM-DD.");
      const filter=[metricQ("metric_date",clean.metric_date),metricQ("source_key",sourceKey),metricQ("platform_slug",clean.platform_slug),metricQ("channel",clean.channel),metricQ("account_external_id",clean.account_external_id),metricQ("campaign_external_id",clean.campaign_external_id),metricQ("country_code",clean.country_code)].join("&");
      const ex=(await db("iz_metrics_daily?select=id&"+filter+"&limit=1"))?.[0];
      if(ex)await db("iz_metrics_daily?id=eq."+ex.id,"PATCH",{...clean,imported_at:new Date().toISOString()});
      else await db("iz_metrics_daily","POST",clean);
      up++;
    }
    await db("iz_metrics_sync_runs?id=eq."+run.id,"PATCH",{status:"succeeded",finished_at:new Date().toISOString(),rows_upserted:up});
    await db("iz_metrics_sources?source_key=eq."+encodeURIComponent(sourceKey),"PATCH",{status:"connected",last_sync_at:new Date().toISOString(),last_success_at:new Date().toISOString(),last_error:null,updated_at:new Date().toISOString()});
    return{run_id:run.id,rows_upserted:up}
  }catch(e){
    await db("iz_metrics_sync_runs?id=eq."+run.id,"PATCH",{status:"failed",finished_at:new Date().toISOString(),rows_upserted:up,error_message:txt(e?.message,1000)});
    await db("iz_metrics_sources?source_key=eq."+encodeURIComponent(sourceKey),"PATCH",{status:"error",last_sync_at:new Date().toISOString(),last_error:txt(e?.message,1000),updated_at:new Date().toISOString()});
    throw e
  }
}


function marketingScopes(provider){
 if(provider==="meta")return ["pages_show_list","pages_read_engagement","pages_manage_posts","instagram_basic","instagram_content_publish","instagram_manage_insights","ads_read"];
 if(provider==="google")return ["openid","email","profile","https://www.googleapis.com/auth/analytics.readonly","https://www.googleapis.com/auth/webmasters.readonly","https://www.googleapis.com/auth/youtube.readonly","https://www.googleapis.com/auth/business.manage","https://www.googleapis.com/auth/adwords"];
 throw new Error("Unsupported marketing provider.");
}
async function marketingRpc(name,body){return db("rpc/"+name,"POST",body)}
async function marketingApp(a,provider){return (await marketingRpc("iz_marketing_get_provider_app",{p_account_id:a.id,p_provider:provider}))?.[0]||null}
function marketingAuthUrl(provider,cfg,state){
 const scopes=(cfg.scopes||[]).join(" ");
 if(provider==="meta"){
   const u=new URL("https://www.facebook.com/dialog/oauth");
   u.search=new URLSearchParams({client_id:cfg.client_id,redirect_uri:cfg.redirect_uri,state,response_type:"code",scope:scopes}).toString();
   return u.toString();
 }
 if(provider==="google"){
   const u=new URL("https://accounts.google.com/o/oauth2/v2/auth");
   u.search=new URLSearchParams({client_id:cfg.client_id,response_type:"code",redirect_uri:cfg.redirect_uri,state,scope:scopes,access_type:"offline",include_granted_scopes:"true",prompt:"consent"}).toString();
   return u.toString();
 }
 throw new Error("Unsupported marketing provider.");
}
function marketingPage(ok,title,msg){
 const back=base+"/functions/v1/izakhono-one-control?marketing=1";
 return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title><style>body{font-family:system-ui;background:#071019;color:#f5fbff;margin:0}.c{max-width:680px;margin:70px auto;padding:30px;background:#0d1a25;border:1px solid #274153;border-radius:22px}.ok{color:#6cf3a5}.bad{color:#ff9ba4}a{display:inline-block;margin-top:18px;padding:11px 15px;border-radius:10px;background:#6cf3a5;color:#06130d;text-decoration:none;font-weight:900}</style></head><body><div class="c"><h1 class="'+(ok?"ok":"bad")+'">'+title+'</h1><p>'+msg+'</p><a href="'+back+'">Return to Marketing Connections</a></div></body></html>';
}
async function marketingOauthCallback(req){
 const u=new URL(req.url),state=txt(u.searchParams.get("state"),200),code=txt(u.searchParams.get("code"),4000),err=txt(u.searchParams.get("error"),500);
 if(!state)return new Response(marketingPage(false,"Connection failed","Missing OAuth state."),{status:400,headers:{"content-type":"text/html; charset=utf-8"}});
 const orows=await db("iz_marketing_oauth_requests?select=*&state=eq."+encodeURIComponent(state)+"&limit=1");
 const o=orows?.[0];
 if(!o||o.status!=="pending"||new Date(o.expires_at).getTime()<Date.now())return new Response(marketingPage(false,"Connection expired","Start the connection again from IZAKHONO ONE Control."),{status:400,headers:{"content-type":"text/html; charset=utf-8"}});
 if(err||!code){
   await db("iz_marketing_oauth_requests?id=eq."+o.id,"PATCH",{status:"failed",error:err||"authorization_code_missing"});
   await db("iz_marketing_connections?id=eq."+o.connection_id,"PATCH",{connector_status:"error",last_error:err||"authorization_code_missing",updated_at:new Date().toISOString()});
   return new Response(marketingPage(false,"Authorization cancelled","The provider did not authorize the connection."),{status:400,headers:{"content-type":"text/html; charset=utf-8"}});
 }
 try{
   const a=(await db("vf_one_accounts?select=id& id=eq."+encodeURIComponent(o.account_id)+"&limit=1".replace(" ","")))?.[0];
   if(!a)throw new Error("Owner account missing.");
   const cfg=await marketingApp(a,o.provider);if(!cfg)throw new Error("Provider app configuration missing.");
   let tokenRes,token:any={};
   if(o.provider==="meta"){
     const tu=new URL("https://graph.facebook.com/oauth/access_token");
     tu.search=new URLSearchParams({client_id:cfg.client_id,client_secret:cfg.client_secret,redirect_uri:cfg.redirect_uri,code}).toString();
     tokenRes=await fetch(tu);token=await tokenRes.json().catch(()=>({}));
   }else{
     const body=new URLSearchParams({client_id:cfg.client_id,client_secret:cfg.client_secret,code,grant_type:"authorization_code",redirect_uri:cfg.redirect_uri});
     tokenRes=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body});
     token=await tokenRes.json().catch(()=>({}));
   }
   if(!tokenRes.ok||!token.access_token)throw new Error(token.error_description||token.error?.message||token.error||("Token exchange failed ("+tokenRes.status+")"));
   let providerUserId=null,accountName=null;
   try{
     if(o.provider==="meta"){
       const pr=await fetch("https://graph.facebook.com/me?fields=id,name&access_token="+encodeURIComponent(token.access_token));
       const pd=await pr.json();if(pr.ok){providerUserId=pd.id||null;accountName=pd.name||null}
     }else{
       const pr=await fetch("https://openidconnect.googleapis.com/v1/userinfo",{headers:{authorization:"Bearer "+token.access_token}});
       const pd=await pr.json();if(pr.ok){providerUserId=pd.sub||null;accountName=pd.email||pd.name||null}
     }
   }catch{}
   const expires=token.expires_in?new Date(Date.now()+Number(token.expires_in)*1000).toISOString():null;
   await marketingRpc("iz_marketing_store_token",{p_connection_id:o.connection_id,p_account_id:o.account_id,p_provider:o.provider,p_token_payload:JSON.stringify(token),p_expires_at:expires,p_scopes:cfg.scopes||[],p_provider_user_id:providerUserId,p_account_name:accountName,p_metadata:{connected_via:"izakhono-one-owner-oauth",connected_at:new Date().toISOString()}});
   await db("iz_marketing_oauth_requests?id=eq."+o.id,"PATCH",{status:"completed",error:null});
   const sources=o.provider==="meta"?["meta-organic","meta-ads"]:["google-ads","ga4","search-console","youtube","google-business-profile"];
   for(const sk of sources)await db("iz_metrics_sources?source_key=eq."+encodeURIComponent(sk),"PATCH",{status:"connected",credential_ref:"iz_marketing:"+o.provider,updated_at:new Date().toISOString(),last_error:null});
   return new Response(marketingPage(true,"Connected",o.provider.toUpperCase()+" authorization is securely connected to IZAKHONO ONE. The workers can now proceed to connector-specific verification and data sync."),{headers:{"content-type":"text/html; charset=utf-8"}});
 }catch(e){
   await db("iz_marketing_oauth_requests?id=eq."+o.id,"PATCH",{status:"failed",error:txt(e?.message,500)}).catch(()=>{});
   await db("iz_marketing_connections?id=eq."+o.connection_id,"PATCH",{connector_status:"error",last_error:txt(e?.message,500),updated_at:new Date().toISOString()}).catch(()=>{});
   return new Response(marketingPage(false,"Connection failed","The provider returned an error. Check the developer-app credentials, enabled APIs, approved scopes and registered redirect URI, then try again."),{status:400,headers:{"content-type":"text/html; charset=utf-8"}});
 }
}
async function marketingConnectionStatus(a){
 await requireGrowthAdmin(a);
 const [apps,connections]=await Promise.all([
   db("iz_marketing_provider_apps?select=provider,client_id,redirect_uri,scopes,updated_at&account_id=eq."+a.id+"&order=provider"),
   db("iz_marketing_connections?select=id,provider,connector_status,provider_user_id,account_name,permissions,expires_at,last_sync_at,last_error,updated_at&account_id=eq."+a.id+"&order=provider")
 ]);
 return {redirect_uri:base+"/functions/v1/izakhono-one-api?marketing_oauth_callback=1",apps:(apps||[]).map(x=>({...x,client_id_suffix:x.client_id.length>6?"••••"+x.client_id.slice(-6):"configured",client_id:undefined})),connections};
}
async function marketingProviderSave(a,b){
 await requireGrowthAdmin(a);
 const provider=txt(b.provider,20).toLowerCase();if(!["meta","google"].includes(provider))throw new Error("Unsupported provider.");
 const clientId=txt(b.client_id,500),clientSecret=txt(b.client_secret,2000);if(clientId.length<3||clientSecret.length<3)throw new Error("Client ID and Client Secret are required.");
 const redirectUri=base+"/functions/v1/izakhono-one-api?marketing_oauth_callback=1";
 const scopes=Array.isArray(b.scopes)&&b.scopes.length?b.scopes.map(x=>txt(x,300)).filter(Boolean):marketingScopes(provider);
 await marketingRpc("iz_marketing_store_provider_app",{p_account_id:a.id,p_provider:provider,p_client_id:clientId,p_client_secret:clientSecret,p_redirect_uri:redirectUri,p_scopes:scopes,p_metadata:{configured_from:"izakhono-one-control",updated_at:new Date().toISOString()}});
 return {provider,redirect_uri:redirectUri,scopes,secret_stored:"supabase_vault"};
}
async function marketingOauthStart(a,b){
 await requireGrowthAdmin(a);
 const provider=txt(b.provider,20).toLowerCase();if(!["meta","google"].includes(provider))throw new Error("Unsupported provider.");
 const cfg=await marketingApp(a,provider);if(!cfg)return {setup_required:true,provider};
 let con=(await db("iz_marketing_connections?select=*&account_id=eq."+a.id+"&provider=eq."+provider+"&limit=1"))?.[0];
 if(!con)con=(await db("iz_marketing_connections","POST",{account_id:a.id,provider,connector_status:"pending",metadata:{created_from:"izakhono-one-control"}}))[0];
 else await db("iz_marketing_connections?id=eq."+con.id,"PATCH",{connector_status:"pending",last_error:null,updated_at:new Date().toISOString()});
 const state=rand(48);
 await db("iz_marketing_oauth_requests","POST",{account_id:a.id,connection_id:con.id,provider,state,redirect_uri:cfg.redirect_uri,status:"pending"});
 return {setup_required:false,provider,authorization_url:marketingAuthUrl(provider,cfg,state),redirect_uri:cfg.redirect_uri};
}


async function nodeDb(path,method="GET",body,prefer){
 if(!base||!secret)return{ok:false,status:503,data:null,reason:"node_control_database_not_configured"};
 try{
  const [resource,query=""]=String(path).split("?");
  const params=new URLSearchParams(query);
  let action="",nodeId=null,payload={};
  if(resource==="service_overview"&&method==="GET")action="service_overview";
  else if(resource==="node_control_credentials"&&method==="GET")action="control_credentials";
  else if(resource==="node_agent_credentials"&&method==="GET"){
   action="agent_credential_get";const filter=params.get("node_id")||"";nodeId=filter.startsWith("eq.")?filter.slice(3):null;
  }else if(resource==="node_agent_credentials"&&method==="POST"){
   action="agent_credential_insert";payload=body||{};
  }else if(resource==="node_events"&&method==="POST"){
   action="event_insert";payload=body||{};nodeId=payload.node_id||null;
  }else if(resource==="node_registry"&&method==="GET"){
   if(params.get("limit")==="0")action="health_probe";
   else if(params.get("state")==="eq.ready")action="registry_list_ready";
   else{action="registry_get";const filter=params.get("node_id")||"";nodeId=filter.startsWith("eq.")?filter.slice(3):null;}
  }else if(resource==="node_registry"&&method==="POST"){
   action="registry_upsert";payload=body||{};nodeId=payload.node_id||null;
  }else return{ok:false,status:400,data:null,reason:"node_control_operation_not_supported"};
  const r=await fetch(base+"/rest/v1/rpc/iz_one_node_control",{method:"POST",headers:serviceKeyHeaders({"Content-Type":"application/json","Accept":"application/json"}),body:JSON.stringify({p_action:action,p_node_id:nodeId,p_payload:payload})});
  const t=await r.text();let d=null;try{d=t?JSON.parse(t):null}catch{d=t}
  return{ok:r.ok,status:r.status,data:d,reason:r.ok?null:"node_control_database_request_failed"};
 }catch{return{ok:false,status:502,data:null,reason:"node_control_database_unreachable"}}
}

async function nodeJobsDb(path,method="GET",body,prefer){
 if(!base||!secret)return{ok:false,status:503,data:null,reason:"node_jobs_database_not_configured"};
 try{
  const [resource,query=""]=String(path).split("?");
  const params=new URLSearchParams(query);
  const eq=value=>typeof value==="string"&&value.startsWith("eq.")?value.slice(3):null;
  let action="",nodeId=eq(params.get("node_id")),jobId=eq(params.get("id")),payload=body&&typeof body==="object"?body:{};
  if(resource==="node_registry"&&method==="GET")action="node_list_all";
  else if(resource==="node_job_events"&&method==="POST")action="job_event_insert";
  else if(resource==="node_jobs"&&method==="GET"){
   if(jobId){action="job_get";payload={status_filter:params.get("status")||null};}
   else if(params.has("idempotency_key")){action="job_find_idempotency";payload={idempotency_key:eq(params.get("idempotency_key"))};}
   else action="job_list";
  }else if(resource==="node_jobs"&&method==="POST")action="job_create";
  else if(resource==="node_jobs"&&method==="PATCH"){
   const status=params.get("status")||"";
   if(status==="eq.submitted")action="job_activate";
   else if(status==="eq.awaiting_approval")action="job_approve";
   else if(status.startsWith("in."))action="job_cancel";
  }else if(resource==="rpc/claim_node_job"&&method==="POST"){
   action="job_claim";nodeId=payload.p_node_id||null;payload={lease_owner:payload.p_lease_owner,lease_seconds:payload.p_lease_seconds};
  }else if(resource==="rpc/finish_node_job"&&method==="POST"){
   action="job_finish";nodeId=payload.p_node_id||null;jobId=payload.p_job_id||null;
   payload={lease_owner:payload.p_lease_owner,status:payload.p_status,result:payload.p_result,error_code:payload.p_error_code};
  }else if(resource==="node_agent_credentials"&&method==="PATCH"){
   action=payload.active===false?"agent_credential_revoke":"agent_credential_rotate";
  }else if(resource==="node_agent_credentials"&&method==="POST")action="agent_credential_rotate";
  if(!action)return{ok:false,status:400,data:null,reason:"node_jobs_operation_not_supported"};
  const r=await fetch(base+"/rest/v1/rpc/iz_one_node_jobs_control",{
   method:"POST",
   headers:serviceKeyHeaders({"Content-Type":"application/json"}),
   body:JSON.stringify({p_action:action,p_node_id:nodeId,p_job_id:jobId,p_payload:payload})
  });
  const t=await r.text();let d=null;try{d=t?JSON.parse(t):null}catch{d=t}
  return{ok:r.ok,status:r.status,data:d,reason:r.ok?null:"node_jobs_rpc_failed"};
 }catch{return{ok:false,status:502,data:null,reason:"node_jobs_database_unreachable"}}
}
async function nodeJobEvent(job,eventType,payload={}){
 const r=await nodeJobsDb("node_job_events","POST",{job_id:job.id,node_id:job.node_id,event_type:eventType,correlation_id:job.correlation_id||null,payload},"return=minimal");
 return r.ok;
}

function nodeBearer(req){
 const parts=(req.headers.get("authorization")||"").trim().split(/\s+/);
 return parts.length===2&&parts[0].toLowerCase()==="bearer"?parts[1]:"";
}
function nodeSafeEqual(a,b){if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0}
async function nodeControlAuth(req){
 const token=nodeBearer(req);if(!token)return null;
 if(token.split(".").length===3){
  try{const resolved=await ownerAuth.resolve(token,"",user=>rateLimiter.consume(user.id,"one_owner_api"));return{id:resolved.user.id,role:"owner",authenticated:true,verified:true};}catch(error){if(error instanceof RateLimitError||error instanceof RateLimitUnavailableError)throw error;return null;}
 }
 const hash=await sha(token);await rateLimiter.consume("node-control:"+hash,"one_owner_api");const r=await nodeDb("node_control_credentials?select=token_hash,label&active=eq.true&revoked_at=is.null");
 const credential=r.ok&&Array.isArray(r.data)?r.data.find(x=>typeof x.token_hash==="string"&&nodeSafeEqual(x.token_hash,hash)):null;
 return credential?{id:"control:"+txt(credential.label,80),role:"owner",authenticated:true,verified:true}:null;
}
async function nodeAgentAuth(req,nodeId){
 const token=nodeBearer(req);if(!token)return false;
 const hash=await sha(token),r=await nodeDb("node_agent_credentials?select=token_hash&node_id=eq."+encodeURIComponent(nodeId)+"&active=eq.true&revoked_at=is.null&limit=1");
 return r.ok&&Array.isArray(r.data)&&!!r.data[0]&&nodeSafeEqual(r.data[0].token_hash,hash);
}
function nodeFortress(action,resource,sensitive=true,principal){
 const p=principal||{id:"izakhono-control",role:"owner",authenticated:true,verified:true};
 const scope=resource.startsWith("service:")?"service":resource==="platform"?"platform":"unknown";
 const scopes={service:["owner","admin","operator","member"],platform:["owner","admin"]};
 const perms={owner:["*"],admin:["read","manage","configure","execute"],operator:["read","execute"],member:["read"],guest:[]};
 if(!p.id)return{decision:"deny",reason:"principal_required",gate:"FORTRESS"};
 if(!p.authenticated)return{decision:"deny",reason:"authentication_required",gate:"FORTRESS"};
 if(!action)return{decision:"deny",reason:"action_required",gate:"FORTRESS"};
 if(!resource||scope==="unknown")return{decision:"deny",reason:"resource_not_authorized",gate:"FORTRESS"};
 if(!scopes[scope]?.includes(p.role)&&p.role!=="owner")return{decision:"deny",reason:"resource_scope_denied",gate:"FORTRESS"};
 if(sensitive&&!p.verified)return{decision:"review",reason:"verification_required",gate:"FORTRESS"};
 const grants=perms[p.role]||[],allowed=grants.includes("*")||grants.includes(action);
 return{decision:allowed?"allow":"deny",reason:allowed?"authorization_granted":"permission_denied",gate:"FORTRESS",principal:{id:p.id,role:p.role}};
}
async function nodeControlEvent(nodeId,eventType,payload={},correlationId=null){
 const r=await nodeDb("node_events","POST",{node_id:nodeId,event_type:eventType,correlation_id:correlationId,payload},"return=minimal");
 return r.ok;
}
async function nodeControlNode(nodeId){
 const r=await nodeDb("node_registry?select=*&node_id=eq."+encodeURIComponent(nodeId)+"&limit=1");
 if(!r.ok)return{ok:false,status:r.status,reason:r.reason};
 return{ok:true,node:Array.isArray(r.data)?r.data[0]||null:null};
}
async function nodeControlSave(node){
 const r=await nodeDb("node_registry?on_conflict=node_id","POST",node,"resolution=merge-duplicates,return=representation");
 if(!r.ok)return{ok:false,status:r.status,reason:r.reason};
 return{ok:true,node:Array.isArray(r.data)?r.data[0]||node:node};
}
async function nodeJobsControl(req,parts,method,payload){
 const principal=await nodeControlAuth(req);
 if(!principal)return json({ok:false,error:"control_authentication_required"},401);
 const root=parts.length===2&&parts[0]==="api"&&parts[1]==="jobs";
 if(root&&method==="GET"){
  const gate=nodeFortress("read","service:node-jobs:queue",false,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:gate.reason,gate},403);
  let query="node_jobs?select=*&order=created_at.desc&limit=100";
  if(payload.node_id)query+="&node_id=eq."+encodeURIComponent(txt(payload.node_id,120));
  const r=await nodeJobsDb(query);
  return r.ok?json({ok:true,jobs:Array.isArray(r.data)?r.data:[]}):json({ok:false,reason:r.reason},r.status);
 }
 if(root&&method==="POST"){
  const nodeId=txt(payload.node_id,120),task=txt(payload.task,60);
  if(!nodeId||!["node.inspect","workspace.create"].includes(task))return json({ok:false,reason:"invalid_node_or_task"},400);
  const gate=nodeFortress("execute","service:node-jobs:"+nodeId,true,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:"fortress_"+gate.decision,gate},gate.decision==="review"?202:403);
  const current=await nodeControlNode(nodeId);
  if(!current.ok)return json({ok:false,reason:current.reason},current.status);
  const node=current.node;
  if(!node||node.state!=="ready"||node.health!=="healthy"||node.security_posture!=="ready")return json({ok:false,reason:"node_not_ready"},409);
  if(!node.last_seen_at||Date.now()-Date.parse(node.last_seen_at)>90000)return json({ok:false,reason:"node_heartbeat_expired"},409);
  const raw=payload.input&&typeof payload.input==="object"&&!Array.isArray(payload.input)?payload.input:{};
  let input={};
  if(task==="workspace.create"){
   const name=txt(raw.name,60);
   if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}$/.test(name))return json({ok:false,reason:"invalid_workspace_name"},400);
   input={name};
  }
  const approvalRequired=task==="workspace.create";
  const row={node_id:nodeId,task,input,status:"submitted",approval_required:approvalRequired,idempotency_key:txt(payload.idempotency_key,120)||null,correlation_id:txt(payload.correlation_id,120)||null,max_attempts:3};
  const created=await nodeJobsDb("node_jobs?on_conflict=node_id,idempotency_key","POST",row,"resolution=ignore-duplicates,return=representation");
  if(!created.ok)return json({ok:false,reason:created.reason},created.status);
  let job=Array.isArray(created.data)?created.data[0]||null:null,duplicate=false;
  if(!job&&row.idempotency_key){
   const existing=await nodeJobsDb("node_jobs?select=*&node_id=eq."+encodeURIComponent(nodeId)+"&idempotency_key=eq."+encodeURIComponent(row.idempotency_key)+"&limit=1");
   if(!existing.ok)return json({ok:false,reason:existing.reason},existing.status);
   job=Array.isArray(existing.data)?existing.data[0]||null:null;duplicate=!!job;
  }
  if(!job)return json({ok:false,reason:"job_insert_not_returned"},503);
  if(!duplicate||job.status==="submitted"){
   if(!await nodeJobEvent(job,"job.submitted",{task,approval_required:approvalRequired}))return json({ok:false,reason:"job_audit_persistence_failed",job_id:job.id},503);
   if(job.status==="submitted"){
    const activated=await nodeJobsDb("node_jobs?id=eq."+encodeURIComponent(job.id)+"&status=eq.submitted","PATCH",{status:approvalRequired?"awaiting_approval":"queued",updated_at:new Date().toISOString()},"return=representation");
    if(!activated.ok)return json({ok:false,reason:"job_activation_failed",job_id:job.id},activated.status);
    if(Array.isArray(activated.data)&&activated.data[0])job=activated.data[0];
    else {
     const currentJob=await nodeJobsDb("node_jobs?select=*&id=eq."+encodeURIComponent(job.id)+"&limit=1");
     if(!currentJob.ok)return json({ok:false,reason:"job_activation_state_unknown",job_id:job.id},503);
     job=Array.isArray(currentJob.data)?currentJob.data[0]||job:job;
    }
   }
  }
  return json({ok:true,job,duplicate,gate},202);
 }
 const match=parts.length>=3&&parts[0]==="api"&&parts[1]==="jobs"?parts[2].match(/^[0-9a-f-]{36}$/i):null;
 if(!match)return json({ok:false,error:"job_route_not_found"},404);
 const jobId=parts[2],action=parts[3]||"get";
 if(action==="get"&&parts.length===3&&method==="GET"){
  const gate=nodeFortress("read","service:node-jobs:"+jobId,false,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:gate.reason,gate},403);
  const r=await nodeJobsDb("node_jobs?select=*&id=eq."+encodeURIComponent(jobId)+"&limit=1");
  if(!r.ok)return json({ok:false,reason:r.reason},r.status);
  const job=Array.isArray(r.data)?r.data[0]||null:null;
  return job?json({ok:true,job}):json({ok:false,reason:"job_not_found"},404);
 }
 if(action==="approve"&&parts.length===4&&method==="POST"){
  const gate=nodeFortress("approve","service:node-jobs:"+jobId,true,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:"fortress_"+gate.decision,gate},gate.decision==="review"?202:403);
  const current=await nodeJobsDb("node_jobs?select=*&id=eq."+encodeURIComponent(jobId)+"&status=eq.awaiting_approval&limit=1");
  if(!current.ok)return json({ok:false,reason:current.reason},current.status);
  const existing=Array.isArray(current.data)?current.data[0]||null:null;
  if(!existing)return json({ok:false,reason:"job_not_awaiting_approval"},409);
  if(!await nodeJobEvent(existing,"job.approval_authorized",{approved_by:principal.id}))return json({ok:false,reason:"job_audit_persistence_failed"},503);
  const r=await nodeJobsDb("node_jobs?id=eq."+encodeURIComponent(jobId)+"&status=eq.awaiting_approval","PATCH",{status:"queued",approved_at:new Date().toISOString(),approved_by:principal.id,updated_at:new Date().toISOString()},"return=representation");
  if(!r.ok)return json({ok:false,reason:r.reason},r.status);
  const job=Array.isArray(r.data)?r.data[0]||null:null;
  if(!job)return json({ok:false,reason:"job_not_awaiting_approval"},409);
  return json({ok:true,job,gate});
 }
 if(action==="cancel"&&parts.length===4&&method==="POST"){
  const gate=nodeFortress("manage","service:node-jobs:"+jobId,true,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:"fortress_"+gate.decision,gate},gate.decision==="review"?202:403);
  const current=await nodeJobsDb("node_jobs?select=*&id=eq."+encodeURIComponent(jobId)+"&status=in.(submitted,awaiting_approval,queued)&limit=1");
  if(!current.ok)return json({ok:false,reason:current.reason},current.status);
  const existing=Array.isArray(current.data)?current.data[0]||null:null;
  if(!existing)return json({ok:false,reason:"job_not_cancellable"},409);
  if(!await nodeJobEvent(existing,"job.cancel_requested",{}))return json({ok:false,reason:"job_audit_persistence_failed"},503);
  const r=await nodeJobsDb("node_jobs?id=eq."+encodeURIComponent(jobId)+"&status=in.(submitted,awaiting_approval,queued)","PATCH",{status:"cancelled",finished_at:new Date().toISOString(),updated_at:new Date().toISOString()},"return=representation");
  if(!r.ok)return json({ok:false,reason:r.reason},r.status);
  const job=Array.isArray(r.data)?r.data[0]||null:null;
  if(!job)return json({ok:false,reason:"job_not_cancellable"},409);
  return json({ok:true,job,gate});
 }
 return json({ok:false,error:"method_not_allowed"},405);
}

async function nodeControl(req,b){
 const path=txt(b.path,240),method=txt(b.method,8).toUpperCase(),payload=b.payload&&typeof b.payload==="object"&&!Array.isArray(b.payload)?b.payload:{};
 const parts=path.split("/").filter(Boolean);
 if(parts.length===5&&parts[0]==="api"&&parts[1]==="nodes"&&parts[3]==="jobs"&&parts[4]==="claim"&&method==="POST"){
  const nodeId=decodeURIComponent(parts[2]);
  if(!(await nodeAgentAuth(req,nodeId)))return json({ok:false,error:"node_authentication_required"},401);
  const agentInstance=txt(payload.agent_instance,120);
  if(!/^[a-f0-9-]{36}$/i.test(agentInstance))return json({ok:false,reason:"invalid_agent_instance"},400);
  const current=await nodeControlNode(nodeId);
  if(!current.ok)return json({ok:false,reason:current.reason},current.status);
  const node=current.node;
  if(!node||node.state!=="ready"||node.health!=="healthy"||node.security_posture!=="ready")return json({ok:false,reason:"node_not_ready"},409);
  if(!node.last_seen_at||Date.now()-Date.parse(node.last_seen_at)>90000)return json({ok:false,reason:"node_heartbeat_expired"},409);
  const claimed=await nodeJobsDb("rpc/claim_node_job","POST",{p_node_id:nodeId,p_lease_owner:agentInstance,p_lease_seconds:60});
  if(!claimed.ok)return json({ok:false,reason:claimed.reason},claimed.status);
  const job=Array.isArray(claimed.data)?claimed.data[0]||null:null;
  return json({ok:true,job});
 }
 if(parts.length===6&&parts[0]==="api"&&parts[1]==="nodes"&&parts[3]==="jobs"&&parts[5]==="complete"&&method==="POST"){
  const nodeId=decodeURIComponent(parts[2]),jobId=parts[4];
  if(!/^[0-9a-f-]{36}$/i.test(jobId))return json({ok:false,reason:"invalid_job_id"},400);
  if(!(await nodeAgentAuth(req,nodeId)))return json({ok:false,error:"node_authentication_required"},401);
  if(txt(payload.node_id,120)!==nodeId||!/^[a-f0-9-]{36}$/i.test(txt(payload.agent_instance,120)))return json({ok:false,reason:"invalid_agent_completion"},400);
  const status=txt(payload.status,20);
  if(!["succeeded","failed"].includes(status))return json({ok:false,reason:"invalid_job_outcome"},400);
  const result=payload.result===undefined?null:payload.result;
  let resultSize=0;try{resultSize=new TextEncoder().encode(JSON.stringify(result)).length;}catch{return json({ok:false,reason:"invalid_job_result"},400);}
  if(resultSize>32768)return json({ok:false,reason:"job_result_too_large"},413);
  const errorCode=txt(payload.error_code,80).replace(/[^a-zA-Z0-9_.-]/g,"_")||null;
  const finished=await nodeJobsDb("rpc/finish_node_job","POST",{p_job_id:jobId,p_node_id:nodeId,p_lease_owner:txt(payload.agent_instance,120),p_status:status,p_result:result,p_error_code:errorCode});
  if(!finished.ok)return json({ok:false,reason:finished.reason},finished.status);
  const job=Array.isArray(finished.data)?finished.data[0]||null:null;
  if(!job)return json({ok:false,reason:"job_lease_invalid_or_expired"},409);
  return json({ok:true,job});
 }
 if(parts[0]==="api"&&parts[1]==="jobs")return await nodeJobsControl(req,parts,method,payload);
 if(parts.length===2&&parts[0]==="api"&&parts[1]==="nodes"&&method==="GET"){
  const principal=await nodeControlAuth(req);if(!principal)return json({ok:false,error:"control_authentication_required"},401);
  const gate=nodeFortress("read","service:node-control:registry",false,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:gate.reason,gate},403);
  const r=await nodeDb("node_registry?select=*&state=eq.ready&health=eq.healthy&security_posture=eq.ready&order=node_id.asc");
  if(!r.ok)return json({ok:false,reason:r.reason},r.status);
  return json({ok:true,nodes:Array.isArray(r.data)?r.data:[]});
 }
 if(parts.length===4&&parts[0]==="api"&&parts[1]==="nodes"&&parts[3]==="agent-token"&&method==="POST"){
  const principal=await nodeControlAuth(req);if(!principal)return json({ok:false,error:"control_authentication_required"},401);
  const nodeId=decodeURIComponent(parts[2]);
  const gate=nodeFortress("manage","service:node-control:"+nodeId,true,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:"fortress_"+gate.decision,gate},gate.decision==="review"?202:403);
  const current=await nodeControlNode(nodeId);
  if(!current.ok)return json({ok:false,reason:current.reason},current.status);
  if(!current.node)return json({ok:false,reason:"node_not_registered"},404);
  const token=rand(32),tokenHash=await sha(token);
  const audit_event_recorded=await nodeControlEvent(nodeId,"node.agent_credential.rotation_requested",{actor:principal.id});
  if(!audit_event_recorded)return json({ok:false,reason:"audit_persistence_failed"},503);
  const updated=await nodeJobsDb("node_agent_credentials?node_id=eq."+encodeURIComponent(nodeId),"PATCH",{token_hash:tokenHash,active:true,revoked_at:null},"return=representation");
  if(!updated.ok)return json({ok:false,reason:"node_agent_credential_rotation_failed"},updated.status);
  let credential=Array.isArray(updated.data)?updated.data[0]||null:null;
  if(!credential){
   const inserted=await nodeJobsDb("node_agent_credentials","POST",{node_id:nodeId,token_hash:tokenHash,active:true,revoked_at:null},"return=representation");
   if(!inserted.ok)return json({ok:false,reason:"node_agent_credential_rotation_failed"},inserted.status);
   credential=Array.isArray(inserted.data)?inserted.data[0]||null:null;
  }
  if(!credential)return json({ok:false,reason:"node_agent_credential_state_unknown"},503);
  return json({ok:true,node_id:nodeId,node_token:token,token_delivery:"one_time_only",audit_event_recorded:true,gate});
 }
 if(parts.length===5&&parts[0]==="api"&&parts[1]==="nodes"&&parts[3]==="agent-token"&&parts[4]==="revoke"&&method==="POST"){
  const principal=await nodeControlAuth(req);if(!principal)return json({ok:false,error:"control_authentication_required"},401);
  const nodeId=decodeURIComponent(parts[2]);
  const gate=nodeFortress("manage","service:node-control:"+nodeId,true,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:"fortress_"+gate.decision,gate},gate.decision==="review"?202:403);
  const current=await nodeControlNode(nodeId);
  if(!current.ok)return json({ok:false,reason:current.reason},current.status);
  if(!current.node)return json({ok:false,reason:"node_not_registered"},404);
  const audit_event_recorded=await nodeControlEvent(nodeId,"node.agent_credential.revocation_requested",{actor:principal.id});
  if(!audit_event_recorded)return json({ok:false,reason:"audit_persistence_failed"},503);
  const revoked=await nodeJobsDb("node_agent_credentials?node_id=eq."+encodeURIComponent(nodeId),"PATCH",{active:false,revoked_at:new Date().toISOString()},"return=representation");
  if(!revoked.ok)return json({ok:false,reason:"node_agent_credential_revocation_failed"},revoked.status);
  return json({ok:true,node_id:nodeId,revoked:Array.isArray(revoked.data)&&revoked.data.length>0,audit_event_recorded:true,gate});
 }
 if(parts.length===4&&parts[0]==="api"&&parts[1]==="nodes"&&parts[3]==="security"&&method==="POST"){
  const principal=await nodeControlAuth(req);if(!principal)return json({ok:false,error:"control_authentication_required"},401);
  const nodeId=decodeURIComponent(parts[2]);
  const gate=nodeFortress("manage","service:node-control:"+nodeId,true,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:"fortress_"+gate.decision,gate},gate.decision==="review"?202:403);
  const checks=["non_root_runtime","strong_node_control_token","dedicated_agent_token","https_outbound_only","loopback_ingress","typed_task_allowlist","no_shell_execution","persistent_volume","bounded_logs"];
  const attestation=payload.attestation&&typeof payload.attestation==="object"&&!Array.isArray(payload.attestation)?payload.attestation:{};
  if(!checks.every(key=>attestation[key]===true))return json({ok:false,reason:"security_attestation_incomplete",required_checks:checks},400);
  const current=await nodeControlNode(nodeId);
  if(!current.ok)return json({ok:false,reason:current.reason},current.status);
  if(!current.node)return json({ok:false,reason:"node_not_registered"},404);
  const timestamp=new Date().toISOString();
  const audit_event_recorded=await nodeControlEvent(nodeId,"node.security.owner_attested",{checks,actor:principal.id,attested_at:timestamp});
  if(!audit_event_recorded)return json({ok:false,reason:"audit_persistence_failed"},503);
  const metadata={...(current.node.metadata||{}),security_attestation:{status:"owner_attested",checks,actor:principal.id,attested_at:timestamp,independent_verification:false}};
  const state=["draining","offline"].includes(String(current.node.state))?current.node.state:(current.node.health==="healthy"&&current.node.last_seen_at&&Date.now()-Date.parse(current.node.last_seen_at)<90000?"ready":"registered");
  const saved=await nodeControlSave({...current.node,security_posture:"ready",state,metadata});
  if(!saved.ok)return json({ok:false,reason:saved.reason},saved.status);
  return json({ok:true,node:saved.node,security_attestation:"owner_attested_not_independently_verified",audit_event_recorded:true,gate});
 }
 if(parts.length===3&&parts[0]==="api"&&parts[1]==="nodes"&&parts[2]==="register"&&method==="POST"){
  const principal=await nodeControlAuth(req);if(!principal)return json({ok:false,error:"control_authentication_required"},401);
  const gate=nodeFortress("manage","service:node-control:registry",true,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:"fortress_"+gate.decision,gate},gate.decision==="review"?202:403);
  const nodeId=typeof payload.node_id==="string"?payload.node_id.trim():"";
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{2,127}$/.test(nodeId))return json({ok:false,reason:"invalid_node_id"},400);
  const existing=await nodeControlNode(nodeId);
  if(!existing.ok)return json({ok:false,reason:existing.reason},existing.status);
  if(existing.node)return json({ok:false,reason:"node_already_registered"},409);
  const now=new Date().toISOString(),nodeToken=rand(32);
  const node={node_id:nodeId,environment:["production","staging","development"].includes(String(payload.environment))?String(payload.environment):"production",capabilities:Array.isArray(payload.capabilities)?payload.capabilities.map(x=>txt(x,80)).filter(Boolean).slice(0,40):[],runtime_version:txt(payload.runtime_version,80)||"unknown",state:"registered",health:"unknown",security_posture:"unknown",last_seen_at:null,revision:null,registered_at:now,desired_workload:null,metadata:{registered_by:"izakhono-one-control"}};
  const audit_event_recorded=await nodeControlEvent(nodeId,"node.register.requested",{environment:node.environment,capabilities:node.capabilities});
  if(!audit_event_recorded)return json({ok:false,reason:"audit_persistence_failed"},503);
  const saved=await nodeControlSave(node);
  if(!saved.ok)return json({ok:false,reason:saved.reason},saved.status);
  const credential=await nodeDb("node_agent_credentials","POST",{node_id:nodeId,token_hash:await sha(nodeToken),active:true},"return=minimal");
  if(!credential.ok){await nodeControlSave({...node,state:"offline"});return json({ok:false,reason:"node_credential_store_failed"},503);}
  return json({ok:true,node:saved.node,node_token:nodeToken,token_delivery:"one_time_only",audit_event_recorded:true,gate});
 }
 if(parts.length!==4||parts[0]!=="api"||parts[1]!=="nodes"||!["heartbeat","workload","deploy","drain"].includes(parts[3]))
  return json({ok:false,error:"node_route_not_found"},404);
 const nodeId=decodeURIComponent(parts[2]),action=parts[3];
 if(action==="heartbeat"&&method==="POST"){
  if(!(await nodeAgentAuth(req,nodeId)))return json({ok:false,error:"node_authentication_required"},401);
  const current=await nodeControlNode(nodeId);if(!current.ok)return json({ok:false,reason:current.reason},current.status);if(!current.node)return json({ok:false,reason:"node_not_registered"},404);
  const health=["healthy","degraded","unhealthy"].includes(String(payload.health))?String(payload.health):String(current.node.health||"unknown");
  const security=["ready","degraded","blocked"].includes(String(payload.security_posture))?String(payload.security_posture):String(current.node.security_posture||"unknown");
  const state=["draining","offline"].includes(String(current.node.state))?String(current.node.state):health==="healthy"&&security==="ready"?"ready":"registered";
  const revision=typeof payload.revision==="string"?payload.revision.slice(0,64):current.node.revision;
  const audit_event_recorded=await nodeControlEvent(nodeId,"node.heartbeat.received",{health,security_posture:security,state,revision:revision||null});
  if(!audit_event_recorded)return json({ok:false,reason:"audit_persistence_failed"},503);
  const saved=await nodeControlSave({...current.node,health,security_posture:security,state,revision,last_seen_at:new Date().toISOString()});
  if(!saved.ok)return json({ok:false,reason:saved.reason},saved.status);
  return json({ok:true,node:saved.node,audit_event_recorded:true});
 }
 if(action==="workload"&&method==="POST"){
  const principal=await nodeControlAuth(req);if(!principal)return json({ok:false,error:"control_authentication_required"},401);
  const gate=nodeFortress("execute","service:node-control:"+nodeId,true,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:"fortress_"+gate.decision,gate},gate.decision==="review"?202:403);
  const revision=typeof payload.revision==="string"?payload.revision.trim():"";
  if(!/^[a-f0-9]{7,64}$/i.test(revision))return json({ok:false,reason:"revision_must_be_a_commit_sha"},400);
  const current=await nodeControlNode(nodeId);if(!current.ok)return json({ok:false,reason:current.reason},current.status);if(!current.node)return json({ok:false,reason:"node_not_registered"},404);
  if(["draining","offline"].includes(String(current.node.state)))return json({ok:false,reason:"node_not_deployable"},409);
  if(current.node.health!=="healthy")return json({ok:false,reason:"node_not_healthy"},409);
  if(current.node.security_posture!=="ready")return json({ok:false,reason:"node_security_posture_not_ready"},409);
  const audit_event_recorded=await nodeControlEvent(nodeId,"workload.authorization.requested",{revision,gate:gate.gate},typeof payload.correlation_id==="string"?payload.correlation_id:null);
  if(!audit_event_recorded)return json({ok:false,reason:"audit_persistence_failed"},503);
  const saved=await nodeControlSave({...current.node,desired_workload:{revision,authorized_at:new Date().toISOString()}});
  if(!saved.ok)return json({ok:false,reason:saved.reason},saved.status);
  return json({ok:true,node:saved.node,deployment_verified:false,audit_event_recorded:true,gate});
 }
 if(action==="deploy"&&method==="POST"){
  if(!(await nodeAgentAuth(req,nodeId)))return json({ok:false,error:"node_authentication_required"},401);
  const revision=typeof payload.revision==="string"?payload.revision.trim():"";
  const current=await nodeControlNode(nodeId);if(!current.ok)return json({ok:false,reason:current.reason},current.status);if(!current.node)return json({ok:false,reason:"node_not_registered"},404);
  const desired=current.node.desired_workload||{};
  if(desired.revision!==revision)return json({ok:false,reason:"revision_not_authorized"},409);
  if(current.node.health!=="healthy"||current.node.security_posture!=="ready")return json({ok:false,reason:"node_not_ready"},409);
  const audit_event_recorded=await nodeControlEvent(nodeId,"deployment.reported",{revision,verification:"independent_check_required"},typeof payload.correlation_id==="string"?payload.correlation_id:null);
  if(!audit_event_recorded)return json({ok:false,reason:"audit_persistence_failed"},503);
  const saved=await nodeControlSave({...current.node,revision,last_seen_at:new Date().toISOString(),desired_workload:{...desired,reported_deployed_at:new Date().toISOString()}});
  if(!saved.ok)return json({ok:false,reason:saved.reason},saved.status);
  return json({ok:true,node:saved.node,deployment_verified:false,node_reported_deployment:true,audit_event_recorded:true});
 }
 if(action==="drain"&&method==="POST"){
  const principal=await nodeControlAuth(req);if(!principal)return json({ok:false,error:"control_authentication_required"},401);
  const gate=nodeFortress("manage","service:node-control:"+nodeId,true,principal);
  if(gate.decision!=="allow")return json({ok:false,reason:"fortress_"+gate.decision,gate},gate.decision==="review"?202:403);
  const current=await nodeControlNode(nodeId);if(!current.ok)return json({ok:false,reason:current.reason},current.status);if(!current.node)return json({ok:false,reason:"node_not_registered"},404);
  const audit_event_recorded=await nodeControlEvent(nodeId,"node.drain.requested",{},typeof payload.correlation_id==="string"?payload.correlation_id:null);
  if(!audit_event_recorded)return json({ok:false,reason:"audit_persistence_failed"},503);
  const saved=await nodeControlSave({...current.node,state:"draining"});
  if(!saved.ok)return json({ok:false,reason:saved.reason},saved.status);
  return json({ok:true,node:saved.node,audit_event_recorded:true,gate});
 }
 return json({ok:false,error:"method_not_allowed"},405);
}

const COMMAND_CENTRE_HTML="<!doctype html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\">\n  <meta name=\"description\" content=\"IZAKHONO ONE owner command centre — live operational overview.\">\n  <meta name=\"referrer\" content=\"no-referrer\">\n  <meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'sha256-3MZ1w1tLfqPGaKp+vqvX3n/dJj01cye1dHu135xaJ1o=' 'sha256-UPNwaPnWRjm6qiJAuIsBpWTXdUQfvhsbar7cSD39E9c=' 'sha256-7lzjfP5mvZXXxOKNvPtbqx34mgHYjWoVmP45rpOzro0=' 'sha256-h5CY7UnALc8IAZTg69pGlMnFNbfiGuC4wk4Bu9y0Trc=='; style-src 'sha256-lv7pd92fjbLrxEA0HAp5I44zvvEnRDnFzXNjEksXqk8='; style-src-attr 'none'; img-src 'self' data:; font-src data:; connect-src https://yfawrenhudjomhnglfhq.supabase.co; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; manifest-src 'self'; worker-src 'self'\">\n  <meta name=\"theme-color\" content=\"#101714\">\n  <meta name=\"apple-mobile-web-app-capable\" content=\"yes\">\n  <meta name=\"apple-mobile-web-app-status-bar-style\" content=\"black-translucent\">\n  <meta name=\"apple-mobile-web-app-title\" content=\"IZAKHONO ONE\">\n  <link rel=\"icon\" type=\"image/svg+xml\" href=\"?icon=1\">\n  <link rel=\"icon\" type=\"image/png\" sizes=\"192x192\" href=\"?icon=192\">\n  <link rel=\"icon\" type=\"image/png\" sizes=\"512x512\" href=\"?icon=512\">\n  <link rel=\"apple-touch-icon\" sizes=\"192x192\" href=\"?icon=192\">\n  <link rel=\"manifest\" href=\"?manifest=1\">\n  <title>Command Centre · IZAKHONO ONE</title>\n<style>:root{color-scheme:dark;--bg:#101714;--sidebar:#0b110f;--panel:#171f1b;--panel2:#1d2822;--line:#2a3730;--text:#f1f5f2;--muted:#9baaa1;--soft:#cbd6cf;--green:#6cdaa0;--green-strong:#2ea66a;--gold:#dfc17a;--danger:#e4a39b}*{box-sizing:border-box}html,body{margin:0;min-height:100%;font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",sans-serif;background:var(--bg);color:var(--text)}body{min-height:100dvh}.app-shell{display:flex;min-height:100dvh}.sidebar{width:270px;flex:none;background:var(--sidebar);border-right:1px solid #202a24;display:flex;flex-direction:column;padding:18px 14px 14px;min-height:100dvh}.sidebar-header{display:flex;align-items:center;justify-content:space-between;padding:3px 4px 20px}.brand,.topbar-brand{color:var(--text);font-weight:950;letter-spacing:.1em;text-decoration:none;font-size:1rem;white-space:nowrap}.brand span,.topbar-brand>span{color:var(--green)}.icon-button{border:1px solid transparent;background:transparent;color:var(--muted);border-radius:10px;width:38px;height:38px;font-size:1.15rem;display:grid;place-items:center;cursor:pointer}.icon-button:hover{background:#1a241e;color:var(--text)}.sidebar-close{display:none}.new-chat-button{height:46px;width:100%;border:1px solid #3c5947;border-radius:12px;background:#14231a;color:#e7f5eb;display:flex;align-items:center;gap:10px;padding:0 14px;font-weight:800;font-size:.9rem;cursor:pointer}.new-chat-button:hover{background:#1b3022;border-color:#568566}.plus{font-size:1.25rem;color:var(--green)}.sidebar-section-label{font-size:.65rem;font-weight:900;letter-spacing:.14em;color:#83938a}.quick-nav{display:grid;gap:3px;margin:9px 0 26px}.nav-button{height:41px;display:flex;align-items:center;gap:11px;border:0;border-radius:9px;background:transparent;color:#c4d0c8;padding:0 10px;text-align:left;font-size:.85rem;cursor:pointer}.nav-button:hover,.history-item:hover{background:#17221b;color:var(--text)}.nav-icon{width:20px;text-align:center;color:var(--green);font-size:1.05rem}.history-heading{display:flex;align-items:center;justify-content:space-between;padding:0 3px 8px}.text-button{border:0;background:transparent;color:#809187;font-size:.72rem;cursor:pointer}.text-button:hover{color:var(--text)}.chat-history{display:grid;gap:3px;overflow-y:auto;max-height:44vh}.history-item{border:0;background:transparent;color:#b7c4bb;border-radius:8px;text-align:left;padding:10px 9px;font-size:.79rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer}.history-item.active{background:#1b2921;color:#eff8f1}.history-empty{font-size:.76rem;color:#748379;line-height:1.5;padding:0 5px}.sidebar-footer{margin-top:auto;padding:15px 5px 2px;border-top:1px solid #202a24}.privacy-line{display:flex;align-items:center;gap:8px;color:#b7c6bb;font-size:.76rem;font-weight:800}.privacy-dot,.status-dot{width:7px;height:7px;border-radius:50%;background:var(--green);box-shadow:0 0 0 4px #6cdaa018}.sidebar-footer p{color:#78867d;font-size:.7rem;line-height:1.5;margin:8px 0 0}.main-panel{flex:1;min-width:0;display:flex;flex-direction:column;min-height:100dvh}.topbar{height:66px;flex:none;display:flex;align-items:center;gap:12px;padding:0 26px;border-bottom:1px solid #202a24;background:rgba(16,23,20,.92)}.menu-button{display:none}.topbar-brand{display:flex;align-items:center;gap:5px;font-size:.9rem}.topbar-brand small{font-size:.68rem;letter-spacing:0;color:#8c9b92;font-weight:500;margin-left:9px}.topbar-actions{margin-left:auto;display:flex;align-items:center;gap:12px}.ai-status{display:flex;align-items:center;gap:8px;color:#9eaea3;font-size:.72rem;font-weight:800}.ai-status.connected{color:var(--green)}.ai-status.disconnected .status-dot{background:#d9a56f;box-shadow:0 0 0 4px #d9a56f18}.top-new-chat{border:1px solid var(--line);background:#17221b;color:#e6eee8;border-radius:10px;padding:9px 12px;font-size:.78rem;font-weight:800;cursor:pointer}.top-new-chat:hover{border-color:#52745d}.workspace{flex:1;min-height:0;display:flex;flex-direction:column;overflow:auto}.welcome{width:min(760px,calc(100% - 36px));margin:auto;padding:50px 0 38px;text-align:center}.welcome-mark{width:56px;height:56px;display:grid;place-items:center;margin:0 auto 22px;border:1px solid #375240;border-radius:18px;background:linear-gradient(145deg,#203c2a,#14231a);color:var(--green);font-size:1.8rem;box-shadow:0 10px 40px #0004}.eyebrow{font-size:.65rem;font-weight:900;letter-spacing:.17em;color:var(--green)}.welcome h1{font-size:clamp(2rem,5vw,3.15rem);line-height:1.12;letter-spacing:-.045em;margin:13px 0 12px}.welcome>p{color:var(--muted);font-size:.98rem;line-height:1.65;max-width:590px;margin:0 auto}.prompt-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px;margin:34px auto 0;text-align:left}.prompt-card{display:flex;align-items:center;gap:13px;min-height:78px;padding:14px 16px;border:1px solid var(--line);border-radius:14px;background:#151e19;color:var(--text);text-align:left;cursor:pointer;transition:border-color .15s,background .15s}.prompt-card:hover{border-color:#567b60;background:#1a2920}.prompt-icon{width:34px;height:34px;display:grid;place-items:center;flex:none;border-radius:10px;background:#203729;color:var(--green);font-size:1.05rem}.prompt-card strong{display:block;font-size:.82rem;font-weight:850}.prompt-card small{display:block;margin-top:4px;color:#93a297;font-size:.71rem}.conversation{width:100%;flex:1;padding:28px 22px 20px}.messages{width:min(790px,100%);margin:0 auto;display:grid;gap:25px}.message{display:grid;grid-template-columns:34px minmax(0,1fr);gap:13px;align-items:start}.message-avatar{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;background:#27342c;color:#e6eee8;font-size:.72rem;font-weight:900}.assistant-avatar{background:#1b3525;color:var(--green);font-size:1rem}.message-wrap{min-width:0;padding-top:2px}.message-author{font-size:.75rem;font-weight:900;color:#dce6df;margin:0 0 8px}.message-content{color:#e4ebe6;font-size:.94rem;line-height:1.75;white-space:pre-wrap;overflow-wrap:anywhere}.message-user .message-content{color:#f3f6f3}.typing-indicator{display:flex;align-items:center;gap:5px;padding:0 0 0 47px;color:#8fa096;font-size:.74rem}.typing-indicator span{width:5px;height:5px;border-radius:50%;background:var(--green);animation:pulse 1s infinite ease-in-out}.typing-indicator span:nth-child(2){animation-delay:.15s}.typing-indicator span:nth-child(3){animation-delay:.3s}.typing-indicator em{font-style:normal;margin-left:6px}@keyframes pulse{0%,80%,100%{opacity:.35;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}.composer-area{flex:none;width:min(840px,calc(100% - 44px));margin:0 auto;padding:10px 0 14px}.composer{border:1px solid #3a4940;border-radius:18px;background:#19221d;padding:12px 13px 10px;box-shadow:0 12px 40px #0002}.composer:focus-within{border-color:#5c8c69;box-shadow:0 0 0 2px #6cdaa018}.composer textarea{display:block;width:100%;min-height:32px;max-height:180px;resize:none;border:0;outline:0;background:transparent;color:var(--text);font:inherit;font-size:.94rem;line-height:1.5;padding:4px 5px}.composer textarea::placeholder{color:#84938a}.composer-bottom{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:7px}.composer-hint{color:#819087;font-size:.66rem}.send-button{display:flex;align-items:center;gap:10px;border:0;border-radius:10px;background:var(--green);color:#0b1710;padding:8px 12px;font-size:.76rem;font-weight:950;cursor:pointer}.send-button:disabled{opacity:.38;cursor:not-allowed}.send-button span:last-child{font-size:1rem}.disclaimer{text-align:center;color:#748278;font-size:.65rem;margin:9px 0 0}.mobile-scrim{display:none}.visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}[hidden]{display:none!important}@media(max-width:760px){.sidebar{position:fixed;z-index:20;left:0;top:0;bottom:0;min-height:100dvh;transform:translateX(-102%);transition:transform .2s ease;width:min(300px,86vw);box-shadow:16px 0 45px #0006}.sidebar.open{transform:translateX(0)}.sidebar-close{display:grid}.mobile-scrim:not([hidden]){display:block;position:fixed;z-index:19;inset:0;background:#0009}.menu-button{display:grid}.topbar{height:60px;padding:0 13px;gap:8px}.topbar-brand{font-size:.82rem}.topbar-brand small{display:none}.topbar-actions{gap:8px}.ai-status{font-size:.64rem}.top-new-chat{padding:8px 9px}.top-new-chat span{display:none}.welcome{padding:38px 0 25px}.welcome h1{font-size:2.15rem}.welcome>p{font-size:.88rem}.prompt-grid{gap:8px;margin-top:25px}.prompt-card{min-height:74px;padding:10px;gap:9px}.prompt-card strong{font-size:.73rem}.prompt-card small{font-size:.64rem}.prompt-icon{width:30px;height:30px}.conversation{padding:22px 15px 14px}.messages{gap:22px}.message{grid-template-columns:29px minmax(0,1fr);gap:10px}.message-avatar{width:28px;height:28px}.message-content{font-size:.88rem}.composer-area{width:calc(100% - 22px);padding-bottom:max(12px,env(safe-area-inset-bottom))}.composer-hint{font-size:.6rem}.disclaimer{font-size:.59rem}}@media(max-width:390px){.prompt-grid{grid-template-columns:1fr}.welcome{padding-top:28px}.ai-status{gap:6px}.ai-status .status-dot{width:6px;height:6px}.topbar-brand{font-size:.74rem}}\n\n/* IZAKHONO ONE premium readability pass */\n:root{--text:#f7faf7;--muted:#bdc9c1;--soft:#e0e9e2}\n.brand,.topbar-brand{font-size:1.22rem;letter-spacing:.12em}\n.topbar-brand small{font-size:.82rem}\n.sidebar{width:292px;padding:22px 17px 16px}\n.new-chat-button{height:52px;font-size:1rem;border-radius:14px}\n.sidebar-section-label{font-size:.78rem;letter-spacing:.16em}\n.nav-button{height:48px;font-size:1rem;gap:13px}\n.nav-icon{font-size:1.2rem}\n.history-item{font-size:.92rem;padding:12px 10px}\n.text-button{font-size:.84rem}\n.privacy-line{font-size:.9rem}\n.sidebar-footer p{font-size:.82rem}\n.topbar{height:76px;padding:0 32px}\n.ai-status{font-size:.86rem}\n.top-new-chat{font-size:.9rem;padding:11px 15px}\n.welcome{width:min(850px,calc(100% - 36px));padding:58px 0 44px}\n.welcome-mark{width:68px;height:68px;font-size:2.1rem;border-radius:21px}\n.eyebrow{font-size:.82rem;letter-spacing:.18em}\n.welcome h1{font-size:clamp(2.5rem,6vw,4rem);line-height:1.08;margin:17px 0 16px}\n.welcome>p{font-size:1.16rem;line-height:1.75;max-width:680px}\n.prompt-grid{gap:14px;margin-top:40px}\n.prompt-card{min-height:94px;padding:17px 19px;border-radius:16px;gap:15px}\n.prompt-icon{width:42px;height:42px;font-size:1.25rem;border-radius:12px}\n.prompt-card strong{font-size:1rem}\n.prompt-card small{font-size:.86rem;margin-top:6px}\n.conversation{padding:34px 24px 24px}\n.messages{width:min(880px,100%);gap:30px}\n.message{grid-template-columns:42px minmax(0,1fr);gap:16px}\n.message-avatar{width:40px;height:40px;font-size:.86rem}\n.message-author{font-size:.9rem;margin-bottom:10px}\n.message-content{font-size:1.08rem;line-height:1.82}\n.composer-area{width:min(920px,calc(100% - 48px));padding:12px 0 18px}\n.composer{border-radius:20px;padding:15px 16px 12px}\n.composer textarea{font-size:1.08rem;line-height:1.6;min-height:40px;padding:6px}\n.composer textarea::placeholder{font-size:1.02rem}\n.composer-hint{font-size:.78rem}\n.send-button{font-size:.9rem;padding:10px 15px}\n.disclaimer{font-size:.76rem;margin-top:11px}\n@media(max-width:760px){\n .sidebar{width:min(320px,88vw)}\n .topbar{height:68px;padding:0 14px;gap:10px}\n .topbar-brand{font-size:.98rem}\n .ai-status{font-size:.75rem}\n .top-new-chat{font-size:.82rem;padding:9px 10px}\n .welcome{padding:42px 0 30px}\n .welcome-mark{width:60px;height:60px;font-size:1.9rem}\n .eyebrow{font-size:.7rem;letter-spacing:.13em}\n .welcome h1{font-size:clamp(2.15rem,8vw,2.8rem);line-height:1.1}\n .welcome>p{font-size:1.02rem;line-height:1.65}\n .prompt-grid{gap:10px;margin-top:28px}\n .prompt-card{min-height:84px;padding:12px;gap:10px}\n .prompt-icon{width:36px;height:36px;font-size:1.1rem}\n .prompt-card strong{font-size:.88rem}\n .prompt-card small{font-size:.76rem;line-height:1.35}\n .conversation{padding:24px 15px 16px}\n .message{grid-template-columns:34px minmax(0,1fr);gap:11px}\n .message-avatar{width:32px;height:32px}\n .message-author{font-size:.82rem}\n .message-content{font-size:1rem;line-height:1.75}\n .composer-area{width:calc(100% - 22px);padding-bottom:max(14px,env(safe-area-inset-bottom))}\n .composer{padding:13px 12px 10px}\n .composer textarea{font-size:1rem;min-height:38px}\n .composer textarea::placeholder{font-size:.96rem}\n .composer-hint{font-size:.68rem}\n .send-button{font-size:.82rem;padding:9px 12px}\n .disclaimer{font-size:.68rem}\n}\n@media(max-width:390px){.prompt-grid{grid-template-columns:1fr}.welcome h1{font-size:2.15rem}.prompt-card{min-height:78px}}\n\n.command-body{background:radial-gradient(ellipse at 80% -20%,#25463255,transparent 38%),var(--bg)}.command-shell{width:min(1180px,100% - 36px);margin:0 auto;padding:0 0 38px}.command-topbar{min-height:70px;display:flex;align-items:center;justify-content:space-between;gap:14px;border-bottom:1px solid var(--line)}.command-nav-link{text-decoration:none}.command-brand{font-weight:950;letter-spacing:.1em;color:var(--text);text-decoration:none}.command-brand span{color:var(--green)}.command-actions{display:flex;align-items:center;gap:12px}.read-only-label,.section-kicker{font-size:.62rem;letter-spacing:.13em;font-weight:900;color:var(--green)}.refresh-button,.back-link{border:1px solid var(--line);border-radius:10px;padding:9px 12px;background:#17221b;color:var(--text);font:inherit;font-size:.75rem;font-weight:800;text-decoration:none;cursor:pointer}.refresh-button:hover,.back-link:hover{border-color:#64836c}.command-heading{padding:36px 0 24px}.command-eyebrow{font-size:.64rem;letter-spacing:.16em;font-weight:900;color:var(--gold)}.command-heading h1{font-size:clamp(2.1rem,5vw,3.5rem);letter-spacing:-.05em;margin:9px 0}.command-heading>p{max-width:720px;color:var(--muted);line-height:1.65;margin:0}.owner-lock{display:flex;gap:13px;align-items:flex-start;max-width:760px;margin-top:20px;padding:14px 16px;border:1px solid #65543a;border-radius:13px;background:#30281955;color:#f1d69b}.owner-lock>span{font-size:1.2rem}.owner-lock strong,.owner-lock small{display:block}.owner-lock strong{font-size:.8rem}.owner-lock small{margin-top:4px;color:#c7b88f;font-size:.72rem;line-height:1.55}.command-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.metric-card,.integration-card{min-width:0;border:1px solid var(--line);border-radius:14px;background:linear-gradient(145deg,#1b2820,#141c18);padding:17px}.metric-label{display:block;color:#91a398;font-size:.62rem;font-weight:900;letter-spacing:.12em}.metric-card strong{display:block;font-size:1.35rem;margin:10px 0 4px;overflow-wrap:anywhere}.metric-card small{display:block;color:#91a398;font-size:.68rem;line-height:1.45}.command-section{margin-top:35px}.section-heading{display:flex;align-items:end;justify-content:space-between;gap:12px;margin-bottom:14px}.section-heading h2{font-size:1.2rem;letter-spacing:-.02em;margin:5px 0 0}.section-note{color:#819187;font-size:.67rem}.pillar-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px}.pillar-card{border:1px solid var(--line);border-radius:13px;padding:15px;background:#151e19;min-width:0}.pillar-card-head{display:flex;align-items:center;gap:10px}.pillar-icon,.integration-mark{width:34px;height:34px;display:grid;place-items:center;flex:none;border-radius:10px;background:#203729;color:var(--green);font-weight:900}.pillar-card h3,.integration-title h3{font-size:.77rem;margin:0;font-weight:900}.pillar-card p{min-height:34px;color:#93a297;font-size:.69rem;line-height:1.5;margin:12px 0}.pillar-meta{display:flex;align-items:center;justify-content:space-between;gap:8px}.status-pill{display:inline-flex;align-items:center;border-radius:99px;padding:5px 8px;font-size:.57rem;font-weight:950;letter-spacing:.07em;background:#26342b;color:#d1ded4;white-space:nowrap}.status-pill.pending,.status-pill.unknown{background:#382f20;color:#e4c88e}.status-pill.ready{background:#173d29;color:#8ce0a9}.status-pill.failed{background:#482725;color:#f0a49c}.pillar-health{color:#8e9d93;font-size:.64rem}.integration-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px}.integration-title{display:flex;align-items:center;gap:10px}.integration-title small{display:block;margin-top:4px;color:#91a398;font-size:.67rem}.integration-card p{min-height:34px;color:#a6b3aa;font-size:.72rem;line-height:1.5;margin:14px 0}.gate-list{border:1px solid var(--line);border-radius:14px;overflow:hidden;background:#151e19}.gate-row{display:grid;grid-template-columns:34px minmax(0,1fr) auto;align-items:center;gap:12px;padding:15px;border-bottom:1px solid var(--line)}.gate-row:last-child{border-bottom:0}.gate-number{color:var(--gold);font-size:.72rem;font-weight:900}.gate-row strong,.gate-row small{display:block}.gate-row strong{font-size:.77rem}.gate-row small{margin-top:4px;color:#91a398;font-size:.68rem;line-height:1.5}.command-footer{display:flex;justify-content:space-between;gap:12px;margin-top:30px;padding-top:14px;border-top:1px solid var(--line);color:#7e8c83;font-size:.61rem;letter-spacing:.05em}.loading-state{color:var(--muted);font-size:.8rem}.command-error{border:1px solid #67423e;color:#e9b0a8;padding:12px;border-radius:10px;font-size:.75rem}@media(max-width:760px){.command-shell{width:calc(100% - 24px)}.command-topbar{min-height:60px}.command-actions{gap:7px}.read-only-label{display:none}.refresh-button,.back-link{padding:8px 9px;font-size:.67rem}.command-heading{padding:27px 0 19px}.command-metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.metric-card{padding:13px}.metric-card strong{font-size:1.15rem}.pillar-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.integration-grid{grid-template-columns:1fr;gap:8px}.pillar-card{padding:12px}.pillar-card p{font-size:.65rem}.section-heading{align-items:start;flex-direction:column}.section-note{font-size:.62rem}.gate-row{grid-template-columns:25px minmax(0,1fr);gap:9px}.gate-row .status-pill{grid-column:2;justify-self:start}.command-footer{flex-direction:column}.owner-lock{padding:12px}.owner-lock small{font-size:.68rem}}@media(max-width:370px){.pillar-grid{grid-template-columns:1fr}.command-brand{font-size:.85rem}.back-link{display:none}}\n\n.owner-auth{max-width:620px;margin:12px 0 30px;padding:22px;border:1px solid var(--line);border-radius:16px;background:linear-gradient(145deg,#1b2820,#141c18)}.auth-eyebrow{color:var(--gold);font-size:.62rem;font-weight:950;letter-spacing:.14em}.owner-auth h2{font-size:1.35rem;margin:8px 0}.owner-auth>p{color:#9caaa0;font-size:.76rem;line-height:1.55}.auth-form{display:grid;gap:9px;margin-top:16px}.auth-form label{font-size:.72rem;font-weight:850;color:#dce6dd}.auth-form input{width:100%;box-sizing:border-box;border:1px solid #425448;border-radius:10px;background:#0f1712;color:#fff;padding:12px 13px;font:inherit;font-size:.9rem;outline:none}.auth-form input:focus{border-color:#7ac99a;box-shadow:0 0 0 2px #7ac99a22}.auth-submit,.auth-retry{border:1px solid #4b805f;border-radius:10px;background:#244a32;color:#eaffef;padding:11px 14px;font:inherit;font-size:.76rem;font-weight:900;cursor:pointer}.auth-submit:disabled{opacity:.55;cursor:wait}.auth-message{min-height:20px;margin:13px 0 0!important;color:#b5c5ba!important;font-size:.72rem!important}.auth-message[data-state=\"success\"]{color:#91e2ae!important}.auth-message[data-state=\"error\"]{color:#f0a49c!important}.auth-retry{margin-top:12px;background:#27352c;border-color:#536a58}.owner-auth[hidden],#owner-content[hidden],#otp-verify-form[hidden],#owner-retry[hidden],#owner-claim-form[hidden]{display:none!important}\n\n.node-operations{margin-top:28px}.ops-intro{color:var(--muted);font-size:.82rem;line-height:1.6;max-width:800px}.node-ops-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-top:14px}.ops-panel{min-width:0;border:1px solid var(--line);border-radius:14px;background:linear-gradient(145deg,#1b2820,#141c18);padding:17px}.ops-panel h3{margin:0 0 13px;font-size:1rem}.ops-form{display:grid;gap:8px}.ops-form label{font-size:.7rem;font-weight:800;color:#aebdb2}.ops-form input,.ops-form select,.token-panel input{width:100%;min-width:0;border:1px solid var(--line);border-radius:9px;background:#0f1712;color:var(--text);padding:11px;font:inherit;font-size:.8rem}.ops-form button{margin-top:8px}.ops-message{font-size:.74rem;color:var(--muted);line-height:1.5}.ops-list{display:grid;gap:9px}.ops-card{border:1px solid var(--line);border-radius:10px;padding:12px;background:#111a14}.ops-card strong{display:block;font-size:.82rem;overflow-wrap:anywhere}.ops-card p{margin:6px 0;color:var(--muted);font-size:.72rem;line-height:1.5;overflow-wrap:anywhere}.ops-card-actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:9px}.ops-card-actions button{border:1px solid var(--line);border-radius:8px;padding:7px 10px;background:#202e25;color:var(--text);font:inherit;font-size:.68rem;font-weight:800;cursor:pointer}.token-panel{margin-top:12px;border:1px solid #65543a;border-radius:10px;padding:12px;background:#30281955}.token-panel strong{font-size:.76rem;color:#f1d69b}.token-panel p{font-size:.7rem;color:#c7b88f;line-height:1.5}.queue-panel{margin-top:14px}.job-submit-form{grid-template-columns:repeat(3,minmax(0,1fr));align-items:end}.job-submit-form button{grid-column:1/-1}.queue-panel .section-heading{margin-bottom:10px}.queue-panel .section-heading p{color:var(--muted);font-size:.72rem;margin:5px 0 0}.ops-empty{border:1px dashed var(--line);border-radius:10px;padding:14px;color:var(--muted);font-size:.75rem}@media(max-width:760px){.node-ops-grid{grid-template-columns:1fr}.job-submit-form{grid-template-columns:1fr}.job-submit-form button{grid-column:auto}}\n</style>\n</head>\n<body class=\"command-body\">\n  <main class=\"command-shell\">\n    <header class=\"command-topbar\">\n      <a class=\"command-brand\" href=\"https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one\">IZAKHONO <span>ONE</span></a>\n      <div class=\"command-actions\">\n        <span id=\"owner-email-label\" class=\"read-only-label\" hidden></span>\n        <button id=\"refresh-command\" class=\"refresh-button\" type=\"button\" hidden>Refresh status</button>\n        <button id=\"owner-sign-out\" class=\"refresh-button\" type=\"button\" hidden>Sign out</button>\n        <a class=\"back-link\" href=\"https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/izakhono-one\">Open ONE AI</a>\n      </div>\n    </header>\n\n    <section class=\"command-heading\">\n      <div class=\"command-eyebrow\">OWNER WORKSPACE · SYSTEM OVERVIEW</div>\n      <h1>Command Centre</h1>\n      <p>One place to see the state of the IZAKHONO platform. Status is read from available service endpoints; unverified services remain clearly marked.</p>\n      <div class=\"owner-lock\" id=\"owner-lock\" role=\"status\"><span aria-hidden=\"true\">◈</span><div><strong>Owner sign-in required</strong><small>This workspace is protected by verified email authentication. Infrastructure and payment controls remain separately gated.</small></div></div>\n    </section>\n\n    \n    <section class=\"owner-auth\" id=\"owner-auth\" aria-labelledby=\"owner-auth-title\">\n      <div class=\"auth-eyebrow\">SECURE OWNER ACCESS</div>\n      <h2 id=\"owner-auth-title\">Sign in to IZAKHONO ONE</h2>\n      <p>Use the confirmed email address attached to your existing IZAKHONO ONE account. New account creation is disabled in this owner sign-in flow.</p>\n      <form id=\"otp-request-form\" class=\"auth-form\">\n        <label for=\"owner-email\">Owner email address</label>\n        <input id=\"owner-email\" name=\"email\" type=\"email\" autocomplete=\"email\" maxlength=\"180\" placeholder=\"you@example.com\" required>\n        <button class=\"auth-submit\" type=\"submit\">Send secure sign-in code</button>\n      </form>\n      <form id=\"otp-verify-form\" class=\"auth-form\" hidden>\n        <label for=\"owner-code\">Six-digit email code</label>\n        <input id=\"owner-code\" name=\"code\" type=\"text\" inputmode=\"numeric\" autocomplete=\"one-time-code\" pattern=\"[0-9]{6}\" maxlength=\"6\" placeholder=\"000000\" required>\n        <button class=\"auth-submit\" type=\"submit\">Verify and open workspace</button>\n      </form>\n      <p id=\"owner-auth-message\" class=\"auth-message\" role=\"status\" aria-live=\"polite\">Your session is verified by Supabase Auth. No password or API secret is entered here.</p>\n      <form id=\"owner-claim-form\" class=\"auth-form\" hidden>\n        <label for=\"owner-claim-token\">Existing ONE owner access token</label>\n        <input id=\"owner-claim-token\" name=\"claim_token\" type=\"password\" autocomplete=\"off\" maxlength=\"512\" placeholder=\"Enter your existing owner token\">\n        <small class=\"claim-help\">Required only for the first link to an existing account. It is sent over HTTPS for verification and is not saved in this browser.</small>\n        <button class=\"auth-submit\" type=\"submit\">Verify existing account and link owner</button>\n      </form>\n      <button id=\"owner-retry\" class=\"auth-retry\" type=\"button\" hidden>Retry secure workspace access</button>\n    </section>\n    <div id=\"owner-content\" hidden>\n      <section class=\"command-metrics\" aria-label=\"Platform summary\">\n      <article class=\"metric-card\"><span class=\"metric-label\">CORE API</span><strong id=\"core-status\">Checking…</strong><small id=\"core-detail\">Waiting for health response</small></article>\n      <article class=\"metric-card\"><span class=\"metric-label\">REGISTERED PILLARS</span><strong id=\"pillar-count\">—</strong><small>Service contracts reported by ONE</small></article>\n      <article class=\"metric-card\"><span class=\"metric-label\">EXECUTABLE SERVICES</span><strong id=\"executable-count\">—</strong><small>Requires verified and healthy runtime</small></article>\n      <article class=\"metric-card\"><span class=\"metric-label\">LAST CHECK</span><strong id=\"last-check\">—</strong><small>Device-local check time</small></article>\n    </section>\n\n    <section class=\"command-section\">\n      <div class=\"section-heading\"><div><span class=\"section-kicker\">PLATFORM FABRIC</span><h2>Seven core pillars</h2></div><span class=\"section-note\">Runtime status, not marketing labels</span></div>\n      <div class=\"pillar-grid\" id=\"pillar-grid\" aria-live=\"polite\"><p class=\"loading-state\">Loading service state…</p></div>\n    </section>\n\n    <section class=\"command-section integration-section\">\n      <div class=\"section-heading\"><div><span class=\"section-kicker\">CONNECTED ENGINES</span><h2>Platform integrations</h2></div><span class=\"section-note\">Configuration is not proof of service availability</span></div>\n      <div class=\"integration-grid\">\n        <article class=\"integration-card\"><div class=\"integration-title\"><span class=\"integration-mark\">B</span><div><h3>IZAKHONO BUILDER</h3><small>Native application factory</small></div></div><p id=\"builder-state\">Checking Builder descriptor…</p><span class=\"status-pill unknown\" id=\"builder-badge\">UNKNOWN</span></article>\n        <article class=\"integration-card\"><div class=\"integration-title\"><span class=\"integration-mark\">F</span><div><h3>IZAKHONO FLOW</h3><small>Workflow orchestration</small></div></div><p id=\"flow-state\">Checking FLOW descriptor…</p><span class=\"status-pill unknown\" id=\"flow-badge\">UNKNOWN</span></article>\n        <article class=\"integration-card\"><div class=\"integration-title\"><span class=\"integration-mark\">◆</span><div><h3>FORTRESS</h3><small>Security and policy gate</small></div></div><p id=\"fortress-state\">Checking FORTRESS posture…</p><span class=\"status-pill unknown\" id=\"fortress-badge\">UNKNOWN</span></article>\n      </div>\n    </section>\n\n\n    <section class=\"command-section node-operations\" aria-labelledby=\"node-operations-title\">\n      <div class=\"section-heading\"><div><span class=\"section-kicker\">OWNED EXECUTION FABRIC</span><h2 id=\"node-operations-title\">NODE01 operations</h2></div><span class=\"section-note\">Outbound-first · typed tasks · owner-gated</span></div>\n      <p class=\"ops-intro\">Register software-defined nodes, inspect their reported posture and manage the shared durable job queue. A node must be online, healthy and security-approved before it can receive work.</p>\n      <div class=\"node-ops-grid\">\n        <article class=\"ops-panel\">\n          <h3>Register a software node</h3>\n          <form id=\"node-register-form\" class=\"ops-form\">\n            <label for=\"register-node-id\">Node identifier</label>\n            <input id=\"register-node-id\" name=\"node_id\" maxlength=\"120\" pattern=\"[A-Za-z0-9][A-Za-z0-9._:-]{2,127}\" placeholder=\"node01-sw-prod\" required>\n            <label for=\"register-node-environment\">Environment</label>\n            <select id=\"register-node-environment\" name=\"environment\"><option value=\"production\">Production</option><option value=\"staging\">Staging</option><option value=\"development\">Development</option></select>\n            <label for=\"register-node-version\">Runtime version</label>\n            <input id=\"register-node-version\" name=\"runtime_version\" value=\"0.2.0\" maxlength=\"80\" required>\n            <button class=\"auth-submit\" type=\"submit\">Register node</button>\n          </form>\n          <p id=\"node-register-message\" class=\"ops-message\" role=\"status\" aria-live=\"polite\">Registration requires an authenticated owner session.</p>\n          <div id=\"node-token-panel\" class=\"token-panel\" hidden>\n            <strong>One-time node-agent token</strong>\n            <p>Copy this now and place it in the authorised node's secret store. It will not be shown again.</p>\n            <input id=\"node-token-value\" type=\"password\" readonly autocomplete=\"off\">\n            <button id=\"copy-node-token\" class=\"refresh-button\" type=\"button\">Copy token</button>\n          </div>\n        </article>\n        <article class=\"ops-panel\">\n          <h3>Registered nodes</h3>\n          <div id=\"node-list\" class=\"ops-list\" aria-live=\"polite\"><p class=\"loading-state\">Loading node registry…</p></div>\n        </article>\n      </div>\n      <div class=\"ops-panel queue-panel\">\n        <div class=\"section-heading\"><div><h3>Shared job queue</h3><p>Only reviewed typed tasks are accepted. Workspace creation waits for owner approval.</p></div></div>\n        <form id=\"job-submit-form\" class=\"ops-form job-submit-form\">\n          <label for=\"job-node-select\">Target node</label>\n          <select id=\"job-node-select\" required><option value=\"\">No ready nodes</option></select>\n          <label for=\"job-task-select\">Task</label>\n          <select id=\"job-task-select\"><option value=\"node.inspect\">Inspect node · read-only</option><option value=\"workspace.create\">Create workspace · approval required</option></select>\n          <label for=\"job-workspace-name\" id=\"job-workspace-label\" hidden>Workspace name</label>\n          <input id=\"job-workspace-name\" maxlength=\"60\" pattern=\"[A-Za-z0-9][A-Za-z0-9_-]{0,59}\" placeholder=\"project-workspace\" hidden>\n          <button class=\"auth-submit\" type=\"submit\">Submit job</button>\n        </form>\n        <p id=\"job-submit-message\" class=\"ops-message\" role=\"status\" aria-live=\"polite\">No job has been submitted from this session.</p>\n        <div id=\"job-list\" class=\"ops-list\" aria-live=\"polite\"><p class=\"loading-state\">Loading job queue…</p></div>\n      </div>\n    </section>\n\n    <section class=\"command-section\">\n      <div class=\"section-heading\"><div><span class=\"section-kicker\">RELEASE GATES</span><h2>What is still required</h2></div></div>\n      <div class=\"gate-list\">\n        <div class=\"gate-row\"><span class=\"gate-number\">01</span><div><strong>Owner identity and secure sessions</strong><small>Owner sign-in, recovery, device/session controls and FORTRESS-enforced roles.</small></div><span class=\"status-pill pending\">PENDING</span></div>\n        <div class=\"gate-row\"><span class=\"gate-number\">02</span><div><strong>Authoritative runtime state</strong><small>Connect the canonical ONE runtime store through a secure backend-only path and verify its audit trail.</small></div><span class=\"status-pill pending\">PENDING</span></div>\n        <div class=\"gate-row\"><span class=\"gate-number\">03</span><div><strong>Owned execution node</strong><small>Register an authorised execution environment, prove fresh heartbeat and verify real workload health.</small></div><span class=\"status-pill pending\">PENDING</span></div>\n        <div class=\"gate-row\"><span class=\"gate-number\">04</span><div><strong>Anywhere access and recovery</strong><small>Public HTTPS, installable mobile/desktop experience, backups, restore and independent acceptance tests.</small></div><span class=\"status-pill pending\">PENDING</span></div>\n      </div>\n    </section>\n\n    </div>\n    <footer class=\"command-footer\"><span>IZAKHONO ONE · OWNED-FIRST · EXTERNALLY REVERSIBLE</span><span id=\"command-message\">No production actions are available from this overview.</span></footer>\n  </main>\n  <script>window.IZAKHONO_SUPABASE_CONFIG = Object.freeze({\n  url: \"https://yfawrenhudjomhnglfhq.supabase.co\",\n  publishableKey: \"sb_publishable_3KY--8Y_uuKEdfdumC2txg__OWTRo2p\"\n});\n</script>\n  <script type=\"module\">const $ = (selector) => document.querySelector(selector);\nlet pendingJobIdempotencyKey = null;\nlet pendingJobFingerprint = null;\n\nconst pillarNames = {\n  search: [\"IZAKHONO SEARCH\", \"African-first discovery and search\", \"⌕\"],\n  connecta: [\"CONNECTA\", \"Community, messaging and connections\", \"◉\"],\n  ai: [\"ONE AI\", \"Personal and business intelligence\", \"✦\"],\n  cloud: [\"ONE CLOUD\", \"Files and collaborative workspace\", \"☁\"],\n  commerce: [\"ONE COMMERCE\", \"Storefronts, payments and commerce\", \"◇\"],\n  nav: [\"IZAKHONO NAV\", \"Mobility, navigation and safety\", \"⌖\"],\n  fortress: [\"FORTRESS\", \"Identity, policy and security controls\", \"◆\"]\n};\n\nfunction setPill(element, label, state = \"unknown\") {\n  element.textContent = label;\n  element.className = \"status-pill \" + state;\n}\nfunction displayState(state) {\n  if (state === \"verified\" || state === \"executable\" || state === \"healthy\") return \"ready\";\n  if (state === \"failed\" || state === \"unhealthy\" || state === \"offline\") return \"failed\";\n  return \"pending\";\n}\nasync function edgeRequest(body) {\n  const config = window.IZAKHONO_SUPABASE_CONFIG || {};\n  const sessionKey = \"izakhono-one:owner-session:v1\";\n  let session = null;\n  try { session = JSON.parse(sessionStorage.getItem(sessionKey) || \"null\"); } catch {}\n  if (!config.url || !config.publishableKey || !session?.access_token) throw new Error(\"A verified owner session and Supabase configuration are required.\");\n  let root = String(config.url || \"\");\n  while (root.endsWith(\"/\")) root = root.slice(0, -1);\n  const response = await fetch(root + \"/functions/v1/izakhono-one-api\", {\n    method:\"POST\",\n    headers:{apikey:config.publishableKey,authorization:\"Bearer \"+session.access_token,\"content-type\":\"application/json\",accept:\"application/json\"},\n    body:JSON.stringify(body),cache:\"no-store\"\n  });\n  const data = await response.json().catch(()=>({}));\n  if(!response.ok||!data.ok) throw new Error(data.error||data.reason||\"Owner API returned \"+response.status);\n  return data;\n}\nasync function getJson() { return edgeRequest({action:\"command_overview\"}); }\nasync function nodeControl(path,method=\"GET\",payload={}) { return edgeRequest({action:\"node_control\",path,method,payload}); }\n\nfunction renderNodeOperations(fleet,queue) {\n  const nodeList=$(\"#node-list\"),jobList=$(\"#job-list\"),select=$(\"#job-node-select\");\n  nodeList.replaceChildren();jobList.replaceChildren();select.replaceChildren();\n  const nodesAvailable=!!fleet?.available,queueAvailable=!!queue?.available;\n  const nodes=Array.isArray(fleet?.nodes)?fleet.nodes:[];\n  if(!nodesAvailable){const p=document.createElement(\"p\");p.className=\"ops-empty\";p.textContent=\"Node registry unavailable. Confirm the node-control database migration and backend access.\";nodeList.append(p);}\n  else if(!nodes.length){const p=document.createElement(\"p\");p.className=\"ops-empty\";p.textContent=\"No software nodes are registered yet. Register an authorised node, install its one-time agent token and complete its security review.\";nodeList.append(p);}\n  for(const node of nodes){\n    const card=document.createElement(\"article\");card.className=\"ops-card\";\n    const title=document.createElement(\"strong\");title.textContent=node.node_id;\n    const details=document.createElement(\"p\");\n    const seen=node.last_seen_at?new Date(node.last_seen_at).toLocaleString():\"No heartbeat received\";\n    details.textContent=\"State: \"+(node.state||\"unknown\")+\" · Health: \"+(node.health||\"unknown\")+\" · Security: \"+(node.security_posture||\"unknown\")+\" · Last heartbeat: \"+seen;\n    const attestation=node.metadata?.security_attestation;\n    if(attestation?.status===\"owner_attested\")details.textContent+=\" · Owner-attested; not independently verified\";\n    card.append(title,details);\n    const actions=document.createElement(\"div\");actions.className=\"ops-card-actions\";\n    if(node.security_posture!==\"ready\"&&![\"draining\",\"offline\"].includes(node.state)){\n      const attest=document.createElement(\"button\");attest.type=\"button\";attest.textContent=\"Complete security review\";\n      attest.addEventListener(\"click\",async()=>{\n        const confirmed=window.confirm(\"Confirm that this node has been checked for: non-root runtime; strong control token; dedicated node token; HTTPS-only outbound agent; loopback-only inbound binding; typed task allowlist; no shell execution; persistent data volume; bounded logs. This records an owner attestation, not independent verification.\");\n        if(!confirmed)return;attest.disabled=true;\n        try{await nodeControl(\"/api/nodes/\"+encodeURIComponent(node.node_id)+\"/security\",\"POST\",{attestation:{non_root_runtime:true,strong_node_control_token:true,dedicated_agent_token:true,https_outbound_only:true,loopback_ingress:true,typed_task_allowlist:true,no_shell_execution:true,persistent_volume:true,bounded_logs:true}});await refresh();}\n        catch(error){$(\"#node-register-message\").textContent=String(error.message||error);attest.disabled=false;}\n      });\n      actions.append(attest);\n    }\n    const rotate=document.createElement(\"button\");rotate.type=\"button\";rotate.textContent=\"Rotate agent token\";\n    rotate.addEventListener(\"click\",async()=>{\n      const confirmed=window.confirm(\"Rotate the node's credential now? The currently installed token will stop working immediately. You must update NODE01_AGENT_TOKEN in the node's secret store.\");\n      if(!confirmed)return;rotate.disabled=true;\n      try{\n        const result=await nodeControl(\"/api/nodes/\"+encodeURIComponent(node.node_id)+\"/agent-token\",\"POST\",{});\n        $(\"#node-token-value\").value=result.node_token||\"\";$(\"#node-token-panel\").hidden=!result.node_token;\n        $(\"#node-register-message\").textContent=\"New token issued once. Update this node's secret store before its next heartbeat.\";\n      }catch(error){$(\"#node-register-message\").textContent=String(error.message||error);rotate.disabled=false;}\n    });\n    actions.append(rotate);\n    const revoke=document.createElement(\"button\");revoke.type=\"button\";revoke.textContent=\"Revoke agent token\";\n    revoke.addEventListener(\"click\",async()=>{\n      const confirmed=window.confirm(\"Revoke this node's active agent token? It will immediately lose gateway access until a new token is issued.\");\n      if(!confirmed)return;revoke.disabled=true;\n      try{await nodeControl(\"/api/nodes/\"+encodeURIComponent(node.node_id)+\"/agent-token/revoke\",\"POST\",{});$(\"#node-register-message\").textContent=\"Agent token revoked. The node can no longer authenticate.\";await refresh();}\n      catch(error){$(\"#node-register-message\").textContent=String(error.message||error);revoke.disabled=false;}\n    });\n    actions.append(revoke);\n    if(actions.childNodes.length)card.append(actions);\n    nodeList.append(card);\n    const fresh=node.last_seen_at&&Date.now()-Date.parse(node.last_seen_at)<90_000;\n    if(node.state===\"ready\"&&node.health===\"healthy\"&&node.security_posture===\"ready\"&&fresh){\n      const option=document.createElement(\"option\");option.value=node.node_id;option.textContent=node.node_id;select.append(option);\n    }\n  }\n  if(!select.options.length){const option=document.createElement(\"option\");option.value=\"\";option.textContent=\"No healthy, security-approved nodes\";select.append(option);}\n  $(\"#job-submit-form\").querySelector(\"button\").disabled=!queueAvailable||!select.value;\n  if(!queueAvailable){const p=document.createElement(\"p\");p.className=\"ops-empty\";p.textContent=\"Shared job queue is not available. Apply the reviewed NODE01 job migration before submitting work.\";jobList.append(p);}\n  else {\n    const jobs=Array.isArray(queue?.jobs)?queue.jobs:[];\n    if(!jobs.length){const p=document.createElement(\"p\");p.className=\"ops-empty\";p.textContent=\"No shared jobs have been submitted.\";jobList.append(p);}\n    for(const job of jobs){\n      const card=document.createElement(\"article\");card.className=\"ops-card\";\n      const title=document.createElement(\"strong\");title.textContent=job.task+\" · \"+job.status;\n      const details=document.createElement(\"p\");details.textContent=\"Node: \"+job.node_id+\" · Job: \"+job.id+\" · Attempts: \"+(job.attempts||0)+\"/\"+(job.max_attempts||3);\n      card.append(title,details);\n      const actions=document.createElement(\"div\");actions.className=\"ops-card-actions\";\n      if(job.status===\"awaiting_approval\"){\n        const approve=document.createElement(\"button\");approve.type=\"button\";approve.textContent=\"Approve job\";\n        approve.addEventListener(\"click\",async()=>{approve.disabled=true;try{await nodeControl(\"/api/jobs/\"+job.id+\"/approve\",\"POST\",{});await refresh();}catch(e){$(\"#job-submit-message\").textContent=String(e.message||e);approve.disabled=false;}});\n        actions.append(approve);\n      }\n      if([\"submitted\",\"awaiting_approval\",\"queued\"].includes(job.status)){\n        const cancel=document.createElement(\"button\");cancel.type=\"button\";cancel.textContent=\"Cancel\";\n        cancel.addEventListener(\"click\",async()=>{cancel.disabled=true;try{await nodeControl(\"/api/jobs/\"+job.id+\"/cancel\",\"POST\",{});await refresh();}catch(e){$(\"#job-submit-message\").textContent=String(e.message||e);cancel.disabled=false;}});\n        actions.append(cancel);\n      }\n      if(actions.childNodes.length)card.append(actions);\n      jobList.append(card);\n    }\n  }\n}\n\nfunction renderPillars(runtimeRows, contractRows) {\n  const grid = $(\"#pillar-grid\");\n  grid.replaceChildren();\n  const runtime = new Map(runtimeRows.map((row) => [row.service_slug, row]));\n  const contracts = new Map(contractRows.map((row) => [row.service_slug, row]));\n  for (const [slug, [name, description, icon]] of Object.entries(pillarNames)) {\n    const current = runtime.get(slug) || {};\n    const contract = contracts.get(slug);\n    const state = String(current.state || \"unknown\").toLowerCase();\n    const health = String(current.health || \"unknown\").toLowerCase();\n    const card = document.createElement(\"article\");\n    card.className = \"pillar-card\";\n    const head = document.createElement(\"div\");\n    head.className = \"pillar-card-head\";\n    const mark = document.createElement(\"span\");\n    mark.className = \"pillar-icon\";\n    mark.textContent = icon;\n    const title = document.createElement(\"h3\");\n    title.textContent = name;\n    head.append(mark, title);\n    const copy = document.createElement(\"p\");\n    copy.textContent = contract ? description : description + \" · contract not returned\";\n    const meta = document.createElement(\"div\");\n    meta.className = \"pillar-meta\";\n    const pill = document.createElement(\"span\");\n    setPill(pill, state.toUpperCase(), displayState(state));\n    const healthText = document.createElement(\"span\");\n    healthText.className = \"pillar-health\";\n    healthText.textContent = \"Health: \" + health;\n    meta.append(pill, healthText);\n    card.append(head, copy, meta);\n    grid.append(card);\n  }\n}\nasync function refresh() {\n  $(\"#refresh-command\").disabled = true;\n  $(\"#command-message\").textContent = \"Checking available endpoints…\";\n  try {\n    const overview = await getJson();\n    const { health, contracts, runtime, builder, flow, fortress } = overview;\n    renderNodeOperations(overview.node_fleet,overview.job_queue);\n    $(\"#core-status\").textContent = health.status === \"ok\" ? \"REACHABLE\" : \"UNHEALTHY\";\n    $(\"#core-detail\").textContent = health.status === \"ok\" ? \"ONE health endpoint responded\" : \"Health response needs review\";\n    $(\"#pillar-count\").textContent = String(contracts.contracts?.length ?? 0);\n    const executable = (runtime.runtime || []).filter((item) =>\n      [\"verified\", \"executable\"].includes(String(item.state).toLowerCase()) &&\n      String(item.health).toLowerCase() === \"healthy\"\n    ).length;\n    $(\"#executable-count\").textContent = String(executable);\n    $(\"#last-check\").textContent = new Date().toLocaleTimeString([], { hour: \"2-digit\", minute: \"2-digit\" });\n    renderPillars(runtime.runtime || [], contracts.contracts || []);\n    $(\"#builder-state\").textContent = builder.internalHealthConfigured\n      ? \"Internal route is configured; upstream health still requires an independent check.\"\n      : \"Native Builder bridge exists; no internal health route is configured.\";\n    setPill($(\"#builder-badge\"), builder.internalHealthConfigured ? \"ROUTE CONFIGURED\" : \"FOUNDATION\", builder.internalHealthConfigured ? \"pending\" : \"unknown\");\n    $(\"#flow-state\").textContent = flow.internalHealthConfigured\n      ? \"Internal route is configured; upstream health still requires an independent check.\"\n      : \"FLOW bridge exists; no internal health route is configured.\";\n    setPill($(\"#flow-badge\"), flow.internalHealthConfigured ? \"ROUTE CONFIGURED\" : \"FOUNDATION\", flow.internalHealthConfigured ? \"pending\" : \"unknown\");\n    const auditPersistent = fortress.audit?.persistent === true;\n    $(\"#fortress-state\").textContent = \"Policy mode: \" + String(fortress.mode || \"unknown\") + \". Persistent audit: \" + (auditPersistent ? \"enabled\" : \"not verified\") + \".\";\n    setPill($(\"#fortress-badge\"), auditPersistent ? \"AUDIT PERSISTENT\" : \"PREPARE ONLY\", auditPersistent ? \"ready\" : \"pending\");\n    $(\"#command-message\").textContent = executable + \" of \" + (runtime.runtime || []).length + \" pillars meet the reported executable + healthy condition.\";\n  } catch (error) {\n    $(\"#core-status\").textContent = \"UNAVAILABLE\";\n    $(\"#core-detail\").textContent = \"One or more status endpoints could not be read\";\n    $(\"#command-message\").textContent = \"Status refresh incomplete. \" + String(error.message || error);\n    $(\"#pillar-grid\").replaceChildren();\n    const message = document.createElement(\"p\");\n    message.className = \"command-error\";\n    message.textContent = \"The overview could not verify all platform endpoints. No service has been marked ready.\";\n    $(\"#pillar-grid\").append(message);\n  } finally {\n    $(\"#refresh-command\").disabled = false;\n  }\n}\n\n$(\"#node-register-form\").addEventListener(\"submit\",async event=>{\n event.preventDefault();\n const button=event.currentTarget.querySelector(\"button\");button.disabled=true;\n $(\"#node-register-message\").textContent=\"Registering node and issuing its one-time credential…\";\n $(\"#node-token-panel\").hidden=true;$(\"#node-token-value\").value=\"\";\n try{\n  const payload={node_id:$(\"#register-node-id\").value.trim(),environment:$(\"#register-node-environment\").value,runtime_version:$(\"#register-node-version\").value.trim(),capabilities:[\"node.inspect\",\"workspace.create\",\"jobs.durable\",\"jobs.remote\"]};\n  const result=await nodeControl(\"/api/nodes/register\",\"POST\",payload);\n  $(\"#node-register-message\").textContent=\"Node registered. Its security posture remains pending until an authorised review is completed.\";\n  if(result.node_token){$(\"#node-token-value\").value=result.node_token;$(\"#node-token-panel\").hidden=false;}\n  await refresh();\n }catch(error){$(\"#node-register-message\").textContent=String(error.message||error);}\n finally{button.disabled=false;}\n});\n$(\"#copy-node-token\").addEventListener(\"click\",async()=>{\n const token=$(\"#node-token-value\").value;if(!token)return;\n try{await navigator.clipboard.writeText(token);$(\"#node-register-message\").textContent=\"One-time token copied. Store it in the node's secret manager now.\";}\n catch{$(\"#node-register-message\").textContent=\"Copy was blocked by the browser. Select the token field and copy it manually.\";}\n});\n$(\"#job-task-select\").addEventListener(\"change\",()=>{\n const workspace=$(\"#job-task-select\").value===\"workspace.create\";\n $(\"#job-workspace-label\").hidden=!workspace;$(\"#job-workspace-name\").hidden=!workspace;$(\"#job-workspace-name\").required=workspace;\n});\n$(\"#job-submit-form\").addEventListener(\"submit\",async event=>{\n event.preventDefault();const button=event.currentTarget.querySelector(\"button\");button.disabled=true;\n $(\"#job-submit-message\").textContent=\"Submitting typed job to the shared queue…\";\n try{\n  const task=$(\"#job-task-select\").value;\n  const payload={node_id:$(\"#job-node-select\").value,task,input:task===\"workspace.create\"?{name:$(\"#job-workspace-name\").value.trim()}: {}};\n  const fingerprint=JSON.stringify(payload);\n  if(fingerprint!==pendingJobFingerprint){pendingJobFingerprint=fingerprint;pendingJobIdempotencyKey=crypto.randomUUID();}\n  payload.idempotency_key=pendingJobIdempotencyKey;\n  const result=await nodeControl(\"/api/jobs\",\"POST\",payload);\n  $(\"#job-submit-message\").textContent=result.duplicate?\"Existing idempotent job returned.\":\"Job \"+result.job.id+\" submitted as \"+result.job.status+\".\";\n  await refresh();\n  pendingJobIdempotencyKey=null;pendingJobFingerprint=null;\n }catch(error){$(\"#job-submit-message\").textContent=String(error.message||error);}\n finally{button.disabled=false;}\n});\n$(\"#refresh-command\").addEventListener(\"click\", refresh);\nwindow.refreshCommandCentre = refresh;\nwindow.addEventListener(\"one-owner-authenticated\", refresh);\n</script>\n  <script type=\"module\">const config = window.IZAKHONO_SUPABASE_CONFIG || {};\nconst root = String(config.url || \"\").replace(/\\/+$/, \"\");\nconst key = String(config.publishableKey || \"\");\nconst sessionKey = \"izakhono-one:owner-session:v1\";\nconst $ = (selector) => document.querySelector(selector);\n\nlet requestedEmail = \"\";\nlet busy = false;\n\nfunction message(text, state = \"neutral\") {\n  const element = $(\"#owner-auth-message\");\n  element.textContent = text;\n  element.dataset.state = state;\n}\nfunction readSession() {\n  try {\n    const value = JSON.parse(sessionStorage.getItem(sessionKey) || \"null\");\n    return value && typeof value.access_token === \"string\" &&\n      typeof value.refresh_token === \"string\" ? value : null;\n  } catch {\n    return null;\n  }\n}\nfunction saveSession(session) {\n  const expiresIn = Math.max(60, Number(session.expires_in) || 3600);\n  sessionStorage.setItem(sessionKey, JSON.stringify({\n    access_token: session.access_token,\n    refresh_token: session.refresh_token,\n    expires_at: Date.now() + expiresIn * 1000\n  }));\n}\nfunction clearSession() {\n  sessionStorage.removeItem(sessionKey);\n  $(\"#owner-content\").hidden = true;\n  $(\"#owner-auth\").hidden = false;\n  $(\"#refresh-command\").hidden = true;\n  $(\"#owner-sign-out\").hidden = true;\n  $(\"#owner-email-label\").hidden = true;\n  $(\"#owner-retry\").hidden = true;\n  $(\"#owner-claim-form\").hidden = true;\n}\nasync function authRequest(path, body, accessToken = \"\") {\n  if (!root || !key) throw new Error(\"Supabase owner sign-in is not configured.\");\n  const headers = { apikey: key, \"content-type\": \"application/json\", accept: \"application/json\" };\n  if (accessToken) headers.authorization = \"Bearer \" + accessToken;\n  const response = await fetch(root + path, {\n    method: \"POST\",\n    headers,\n    body: JSON.stringify(body || {}),\n    cache: \"no-store\"\n  });\n  const data = await response.json().catch(() => ({}));\n  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || \"Authentication request failed.\");\n  return data;\n}\nasync function requestCode(event) {\n  event.preventDefault();\n  if (busy) return;\n  const email = String($(\"#owner-email\").value || \"\").trim().toLowerCase();\n  if (!email) return;\n  busy = true;\n  $(\"#otp-request-form\").querySelector(\"button\").disabled = true;\n  message(\"Requesting a sign-in code…\");\n  try {\n    await authRequest(\"/auth/v1/otp\", { email, create_user: false });\n    requestedEmail = email;\n    $(\"#owner-email\").value = email;\n    $(\"#otp-verify-form\").hidden = false;\n    $(\"#owner-code\").focus();\n    message(\"If this is a registered, confirmed owner address, a one-time code has been sent. New accounts are not created here.\", \"success\");\n  } catch (error) {\n    message(String(error.message || error), \"error\");\n  } finally {\n    busy = false;\n    $(\"#otp-request-form\").querySelector(\"button\").disabled = false;\n  }\n}\nasync function verifyCode(event) {\n  event.preventDefault();\n  if (busy) return;\n  const email = requestedEmail || String($(\"#owner-email\").value || \"\").trim().toLowerCase();\n  const code = String($(\"#owner-code\").value || \"\").trim();\n  if (!email || !/^\\d{6}$/.test(code)) {\n    message(\"Enter the six-digit code sent to the owner email address.\", \"error\");\n    return;\n  }\n  busy = true;\n  $(\"#otp-verify-form\").querySelector(\"button\").disabled = true;\n  message(\"Verifying your email…\");\n  try {\n    const session = await authRequest(\"/auth/v1/verify\", { email, token: code, type: \"email\" });\n    if (!session.access_token || !session.refresh_token) throw new Error(\"Supabase did not return a valid owner session.\");\n    saveSession(session);\n    await openOwnerWorkspace();\n  } catch (error) {\n    message(String(error.message || error), \"error\");\n  } finally {\n    busy = false;\n    $(\"#otp-verify-form\").querySelector(\"button\").disabled = false;\n  }\n}\nasync function refreshSession(session) {\n  if (Number(session.expires_at) > Date.now() + 60000) return session;\n  const next = await authRequest(\"/auth/v1/token?grant_type=refresh_token\", { refresh_token: session.refresh_token });\n  if (!next.access_token || !next.refresh_token) throw new Error(\"Owner session refresh failed.\");\n  saveSession(next);\n  return readSession();\n}\nasync function openOwnerWorkspace(claimToken = \"\") {\n  let session = readSession();\n  if (!session) throw new Error(\"Sign in again to continue.\");\n  session = await refreshSession(session);\n  let response;\n  try {\n    response = await fetch(root + \"/functions/v1/izakhono-one-api\", {\n      method: \"POST\",\n      headers: {\n        apikey: key,\n        authorization: \"Bearer \" + session.access_token,\n        \"content-type\": \"application/json\",\n        accept: \"application/json\"\n      },\n      body: JSON.stringify({ action: \"owner_session\", claim_token: claimToken || undefined }),\n      cache: \"no-store\"\n    });\n  } catch {\n    message(\"Your email is verified, but the owner-link service could not be reached. Workspace access remains locked.\", \"error\");\n    $(\"#owner-retry\").hidden = false;\n    return;\n  }\n  const data = await response.json().catch(() => ({}));\n  if (!response.ok || !data.ok || !data.owner) {\n    const reason = data.error || data.message || \"owner_session_unavailable\";\n    if (reason === \"owner_account_link_requires_existing_owner_credential\") {\n      $(\"#owner-claim-form\").hidden = false;\n      $(\"#owner-claim-token\").focus();\n      message(\"Your email is verified. To link this existing account safely, enter its original ONE owner access token. Email matching alone is not accepted.\", \"error\");\n    } else {\n      message(\"Email verification succeeded, but the secure IZAKHONO owner-session API is not yet available (\" + reason + \"). Workspace access remains locked until the reviewed API update is released.\", \"error\");\n      $(\"#owner-retry\").hidden = false;\n    }\n    return;\n  }\n  $(\"#owner-auth\").hidden = true;\n  $(\"#owner-content\").hidden = false;\n  $(\"#refresh-command\").hidden = false;\n  $(\"#owner-sign-out\").hidden = false;\n  $(\"#owner-email-label\").hidden = false;\n  $(\"#owner-email-label\").textContent = data.owner.email;\n  $(\"#owner-retry\").hidden = true;\n  $(\"#owner-claim-form\").hidden = true;\n  $(\"#owner-claim-token\").value = \"\";\n  const lock = $(\"#owner-lock\");\n  lock.querySelector(\"strong\").textContent = \"Owner identity verified\";\n  lock.querySelector(\"small\").textContent = \"Signed in as \" + data.owner.email + \" · \" + data.owner.business_name + \". Operational controls remain separately gated by FORTRESS and verified runtime evidence.\";\n  message(\"Secure owner session verified. The overview is available; production controls remain locked.\", \"success\");\n  window.dispatchEvent(new Event(\"one-owner-authenticated\"));\n}\nasync function signOut() {\n  const session = readSession();\n  if (session) {\n    try { await authRequest(\"/auth/v1/logout\", {}, session.access_token); } catch { /* local session is cleared regardless */ }\n  }\n  clearSession();\n  $(\"#owner-code\").value = \"\";\n  $(\"#owner-auth\").hidden = false;\n  message(\"You have signed out of IZAKHONO ONE.\");\n}\n$(\"#otp-request-form\").addEventListener(\"submit\", requestCode);\n$(\"#otp-verify-form\").addEventListener(\"submit\", verifyCode);\n$(\"#owner-sign-out\").addEventListener(\"click\", signOut);\n$(\"#owner-retry\").addEventListener(\"click\", () => openOwnerWorkspace().catch(error => message(String(error.message || error), \"error\")));\n$(\"#owner-claim-form\").addEventListener(\"submit\", async event => {\n  event.preventDefault();\n  const token = String($(\"#owner-claim-token\").value || \"\").trim();\n  if (!token) {\n    message(\"Enter the existing ONE owner access token to complete the first account link.\", \"error\");\n    return;\n  }\n  const button = $(\"#owner-claim-form\").querySelector(\"button\");\n  button.disabled = true;\n  message(\"Verifying the existing account credential…\");\n  try {\n    await openOwnerWorkspace(token);\n  } catch (error) {\n    message(String(error.message || error), \"error\");\n  } finally {\n    $(\"#owner-claim-token\").value = \"\";\n    button.disabled = false;\n  }\n});\n(async function restoreOwnerSession() {\n  const session = readSession();\n  if (!session) return;\n  message(\"Restoring your secure owner session…\");\n  try {\n    await openOwnerWorkspace();\n  } catch (error) {\n    clearSession();\n    message(String(error.message || error), \"error\");\n  }\n})();\n</script>\n<script>if (\"serviceWorker\" in navigator && location.protocol === \"https:\") { window.addEventListener(\"load\", () => { navigator.serviceWorker.register(new URL(\"?service_worker=1\", location.href), { scope: location.pathname }).catch(() => {}); }); }</script>\n</body>\n</html>\n";

const APP_ICON_PNG_192 = "iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAYAAABS3GwHAAAELklEQVR42u3dwVEbQRRFUatLAbCgijgIgDRYsTUREAYR4C0r0iAAQsJbSiVjjKe7//Q7NwCP1P3uvN/SIB8uri7ffwChNEsAAgAEAAgAEAAgAEAAgAAAAQACAAQACAAQACAAQACAAAABAAIAO+FoCfpy9/r483//jeebh19Wsg8HfxNcI+TkIIDAE4IAq4V+i0DOvDYBhL5s2Kq/PgIsGvrKYdr76ydA0eDsMTQrvicCCIj3SoB+YUgIQvr7jxXAxluPWAH+tNnm4Oy1WV4AwbdWkQIIvrWLFeDcBgq+dTxHs2n4l4Nw5eegohtA8K1vbAMIvzaIbYDTTRB8ax4hgLu+9Y8dgYTfSBTbAEYeexLbAMK/jzbYUxM04UeyBE34kSxBE34kS1DqEPz2ci9BAVzfPmkA4c+l0l77bVBEQwAQACAAQABgDFU+HiUANIC7AVL3vVkEJO9/E34kS+AMgClUeaarJVoPLVCqATzhqQWiGuCj7cJPgpkt0GaG/yOVHpFFXz7b69ESHKvYT4LsFog4Azj4olpO2kzrbTVm56GtaDW0QOkGcPdHlVz4JhjRDBHA5/74TguMGIM0ADSAuz9SW0ADQAMAqXT9acSZ48/d6+OIqo685sA97J6fJRtgRChOr5NyTSMQQIDa4w/WYMSnQRoAGgAggPEHgWOQBoAGAAgAEGDb+R+onq+uDeAAjOo5MgLBCAQQACAAQACAAN/BIxDoRa9HIjQANABAAIAAAAEAAgAEAAgAEAAgAEAAgAAAAQACAAQACACECzD6v7hEDr3+2EoDQAMABAAIABAAIMDWJ3egYo42F8DvAaEnW+fLCAQjEEAAgADbz2kOwtjqANzjfKkBoAEAAhiDEDb+LNsAzzcPw6+Tcs3VOK76xmZsWso1jUDGICww/jgEQwNYAhDAGITA8UcDQAOMuIgWQMW7vwaABphtOTAzF8ME8JdiqJiXlmQ73P1POY62+rM3+vZyLwkBXN8+lZkWWhXrhT+H072eOQ0MF8BZAJXy0Wa/SWcBs//Mm2Ortghw8I0QwCiECnnwTTCiW78lWg93/zINQALhj20AEgh/9AgEEADu/gQACAAQAIgU4G+PyGIdKu314eLq8r3qQp1+W+jj0v2wl70rPQKdLpqH5oQ/7gxAAuGPPwSTQPijBSCB8McLQALh70HpT4G+uuB7W/RVg7/HfdjlF2HnFlkbCH9MA6xSv9acAO5G1tkIZCQSfg1go6ynBtAGwq8Bum2eNrB2MQIQwVoRgAjWhgBfOwskimA9wgSw8d4/Ab4YhNXCkPReCSAgQk+APqGpHpy9v34C7CxMM0NV/fURIFSGrYM389oEwGaBHIHQEyBKCIEnwPJyCDkBgC74cVwQACAAQACAAAABAAIABAAIABAAIABAAIAAAAEAAgAEAAgA7IrfKwbHlgIGLFYAAAAASUVORK5CYII=";
const APP_ICON_PNG_512 = "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAYAAAD0eNT6AAAM60lEQVR42u3dwW0i0baG0cZyAAyQiIMAnAYjpjgCh+EI8NQjp0EADokeuAct0W7XgYKqs/+1pu9JV7d8au+Pg9t3sVyvTr8AgCgPHgEACAAAQAAAAAIAABAAAIAAAAAEAAAgAAAAAQAACAAAQAAAAAIAABAAAIAAAAAEAAAgAAAAAQAACAAAEAAAgAAAAAQAACAAAAABAAAIAABAAAAAAgAAEAAAgAAAAAQAACAAAAABAAAIAABAAAAAAgAAEAAAIAAAAAEAAAgAAEAAAAACAAAQAACAAAAABAAAIAAAAAEAAAgAAEAAAAACAAAQAACAAAAAvvHoEUD/dsfX/b3/M9+fXt48eejXYrlenTwGsNiFAggAwJIXByAAAIteGIAAACx7UQACACx7y14UgAAACx9BAAIALH3EAAgAsPDLLDvPCAQAWPqWlucKAgAsJ8vI8wcBAJaOReNnBAIAUhaKZeLnBwIAii8Ny8LPFwQABCwGC8HPHQQAGP44DyAAoMqgN+CdE+cEAQAhA90wd3acHQQAGNw4U84UAgAqDWkDGucMASAACBnIhjHOHggADF9wFhEAHgPVhq1Bi/MJAgCDFZxXEABUG6SGKM4wCAAMTXCmQQBQcVAakjjfIAAwGMF5BwGAQQjOPwgAuh5+Bh/eBe8CAgDDDrwb3g0EAIYbeFdAAND1QDPM8N54bxAAGGDgPfIecQcPHgGGFkzrmvfhFv8zxrgBAIsfvF8IALh8OBlM4F1DAOBTCeC9QwDgkwjgHUQA0P3gMXTA+4gAwCcOwLuJAMCnDMB7yhz4OwAYKtChS947fzMANwBY/OD99f66AcDwMDzAbQACAMvf8gcRQHm+ArD4LX7wfnu/3QBgOBgO4DYAAYDlb/mDCKAkXwFY/hY/ePe9+24AMAAMAEi/DXATIACw/AERQFG+ArD8LX4wF8wFAYBP/YAZYUYk8BWAF9uLDYF8JYAAsPwtfxABIkAAYPkDIkAECAAsf0AEiICS/BJg2PK3+AHzBDcAXlaAi+eEmwABgOUPiAAEAJY/IAIQAFj+gAhAAGD5AyIAAYDlD4gABACWPyACuAd/B2Binx/PHgIQabM9eAhuACx/ADMQAeDgA5iFCAAHHsBMRAA46ABmIwIAABAAAIAAAAAEAAAgAABAAAAAAgAAEAAAgAAAAAQAACAAAAABAAA/2B1f956CAHC4AcxJBAAAIABULYB5iQBwmAHMTQSAQwxgfiIAAAABoF4BzFEEgEMLYJ4KAABAAKBWAcxVAYBDCmC+CgAAQACgTgGu8P708mbOCgDLHwDzVgDk1C2AOYkAKFSjDjXAeBHgFkAAAAACwKd/ALcACIAZLH8AzGEBoGIBMD8FQPXqdHgBbh8BbgEEQBc224OHAGA2CoDET/8OOsDwmegWQAB0s/zVLsD9Z6EIEACTG/rdvwgALP9x5yrDLZbr1cljGK8uHVIAc9gNAAAgAFQnANfwC4ECAAAQAD79A7gFcAsgAAAAAeDTP4BbAAQAAAgAj8CnfwC3AAIAABAAPv379A/gFkAAAAACwKd/ANwCCAAAQABk1yYA5rIA6IhrIgDzXQCgMgHMZwGgDgEw5wWAugTAnBYAqhAA814AAAACoHeulQDMawFQjOsgAHNfAKAmAcxtAaACATD/BQAAIADqc40EYH4LgGJc/wNkS94DbgDUI4A5LgAAgASPqf/FXf+P/jw9hK9PG57ZjZ6Z59V+xhi+DxJvCtwAfP+SuTayyG72LDyztmfheXkW5rkAwDDq/pl4Zm3PxPPyTBAAY748rv8NoUmejWfW9sw8L++fvSAA7sp1EYC5LgAAAAHQO9f/ANgPbgDOuCYCMN8FAAAgAHrn+h8Ae8INwBnXQwDmvAAAAAQAACAAuuP7fwDsCzcAZ3wvBGDeuwEAAARA71z/A2BvuAE44zoIwNx3AwAACAAAQAB0x/f/ANgfbgDO+B4IwPx3AwAACAAAQAAAAAJg/vwCIAD2iBuAM34BECBb8h7wFQAACAAAQAAAAAKgJz/94obv/wEYsg+q/iKgGwAAcAMAAAgAAEAAAAACAAAQAPPhXwAA0CLxXwK4AQAANwAAgAAAAAQAACAAAAABAAAIgIn4J4AAXCLtnwK6AQAANwAAgAAAAAQAACAAAAABAAAIAABAAAAAAgAAEADj8FcAAbhG0l8DdAMAAG4AAAABAAAIAABAAAAAAgAAEAAAgAAAAAQAACAAAAABAAAIAABAAAAAAgAAEAAAgAAAAAQAACAAAEAAAAACAAAQAACAAAAABAAAIAAAAAEAAAgAAEAAAAACAAAQAA3en17e/vd/3x1f937kAFy6J37aMwIAABAAAIAAAAAEAAAgAAAAAQAACAAAQAAAAAIAAMgMAH8NEIBLJP0VQDcAAOAGAAAQAACAAAAABAAAIAAAAAEwMf8UEIAWaf8E0A0AALgBAAAEAAAgAAAAAQAACID58S8BABgi8V8AuAEAADcAAIAAAAAEQEV+DwAgW/IeKB0AVX9xAwB7RAAAAAIAABAAAIAAOOcXAQHMfwFQkF8EBMD+cAMAAAgAABAAsfweAIC5LwAK8nsAANgbbgAAIJ4A+MN1EIB5LwAK8jUAAPaFGwAAcAMAAAiAWL4XAjDnBUBBfg8AAHvCDQAAuAHgi+shAPNdABTkawAA7Ac3AADgBoAvrokG17KH0PhsPLO2Z+Z5ef/MdQEw9ovjawBDaLJn4pm1PRPPyzOxFwQAhlGZZ+GZtT0Lz8uzYHyL5Xp1SvwvPuQ6yE0BgHnvBqBeRVvuAMTuA18BAIAA4G9+axTAHBcABfkaACBb8h5wA6AeAcxvAQAACIAAvgYAMP8FAP/kGgnA3BYAKhAAc18AqEkAzGsBAAAIgH64DgIw7wUA/+RaCcCcFgCqEABzXgCoSwDMZwGgDgEw3wWAygTAXBYAAIAAmJsh10RqE6CfT/+u/wUAACAA3AIA+PQvAAAAAYBbAACf/gUAACAA3AK4BQDw6V8AAAACwC0AAD79CwAAQAC4BQDAp/9pPXoE0/r8ePYQgEib7cFDcAOQeQtg+QM+APn0LwAKGXJILX+A4bPQV6wCoItbAMsf4P4z0ad/ATCLCPiuVi1/gLbZ6OpfAAAAAqDfWwAAhvHpXwCUPrwAmJ8CoNgtAADmsAAIPXwqFmD8T/+WvwAAAASAWwAAn/4RAJ0dagBzEgFQ7BYAAPNWADiUADR++jdnBQAAIADcAgCYrwgAhxTAXEUAAAACQK0CmKcCwCNwaAHMUQEAAAgA1CuA+SkAcIgBzE0BgMMMYF4KAABAAKBqAcxJAQAAlr8AAAAEAAAgAAAAAQAACAAAQAAAAAIAABAAAIAAAAAEAAAIAG5vsz14CABmowBw0AHMRASAAw9gFiIAHHwAM5BbWCzXq5PHMG+74+t+6P+v/zlNwDzCDUARLS9Ry8sJYPkLAEQAgOUvABABAJa/AEAEAJa/5S8AEAGA5W/5CwBEAGD5IwAQAYDljwBABACWP7PjDwEFvrReXMAMwQ1A4E2A2wDA8kcAiADA8rf8BQAiALD8LX8BgAgALH/LvyS/BOgl94KDuWAuCACUvhcezAKzIIGvAAL4SgCw/BEAIkAEgOVv+eMrAIPAMADvu/fdDQBuAtwGgOWPAEAEiACw/KnJVwAGhUEB3mfcAOA2wG0AWP4IAESACADLn5J8BYBBAt5X3ADgNsBtAFj+uAHAcDFgwLuJAMCwMWjA+4gAwNAxeMA7iADAADKEwHuHAMBAMozAu4YAwGAynMD7hQDAoDKowPvEhPwdAC52zdDxtwPA8scNAAaYAYb3xnuDACBxmBloeFe8KwgADDfDDe+GdwMBgGEH3gVPEQFA1OAz/HD+nX8EAAahQYjzDgIAgxGcbxAARA1JgxJnGgQAhqahiTMMAoDUIWqQ4ryCAMBgNVhxPkEAkDpoDVucRRAAGL6GL84eCABSh7GBjHMGAoDwAW1IO1POFAIADG6D29lxdhAAkDzMDXTnxDlBAED4gDfonQfnAQEAhr/h7+cOAgDSF4LF4OcLAgAsC0vDzw8EAFgmFoqfEQgAsGgsHc8fBABYRinLyXMFAQCWVqGF5hmBAABBgIUPAgDEAJY+CAAQBFj4IABAFGDZgwAAUYBlDwIAhIFFDwgAEAfdx4ElDwIAKBQKFjsIAACgMw8eAQAIAABAAAAAAgAAEAAAgAAAAAQAACAAAAABAAAIAABAAAAAAgAAEAAAgAAAAAQAACAAAAABAAAIAABAAAAAAgAAEAAAgAAAAAQAACAAAEAAAAACAAAQAACAAAAABAAAIAAAAAEAAAgAAEAAAAACAAAQAACAAAAABAAAIAAAAAEAAAgAAEAAAAACAAAQAAAgAAAAAQAACAAAQAAAAAIAABAAAIAAAAAEAAAgAAAAAQAACAAAQAAAAAIAABAAAMAwvwHIfTcSjjmkJwAAAABJRU5ErkJggg==";
const APP_ICON_SVG = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"512\" height=\"512\" viewBox=\"0 0 512 512\">\n  <rect width=\"512\" height=\"512\" rx=\"112\" fill=\"#101714\"/>\n  <path d=\"M92 118h328v42H92zM92 352h328v42H92z\" fill=\"#dfc17a\"/>\n  <path d=\"M130 190h72v132h-72zM220 190h72v132h-72zM310 190h72v132h-72z\" fill=\"#6cdaa0\"/>\n  <circle cx=\"256\" cy=\"256\" r=\"205\" fill=\"none\" stroke=\"#6cdaa0\" stroke-width=\"8\" opacity=\".35\"/>\n</svg>";

const SERVICE_WORKER_JS="const CACHE_NAME=\"izakhono-one-shell-v1\";const SHELL_URL=new URL(\"?command_centre=1\",self.registration.scope).toString();\nself.addEventListener(\"install\",e=>e.waitUntil((async()=>{const r=await fetch(SHELL_URL,{cache:\"reload\",credentials:\"omit\"});if(!r.ok||!(r.headers.get(\"content-type\")||\"\").includes(\"text/html\"))throw Error(\"shell unavailable\");const c=await caches.open(CACHE_NAME);await c.put(SHELL_URL,r);await self.skipWaiting();})()));\nself.addEventListener(\"activate\",e=>e.waitUntil((async()=>{const ns=await caches.keys();await Promise.all(ns.filter(n=>n.startsWith(\"izakhono-one-shell-\")&&n!==CACHE_NAME).map(n=>caches.delete(n)));await self.clients.claim();})()));\nself.addEventListener(\"fetch\",e=>{const q=e.request,u=new URL(q.url);if(q.method!==\"GET\"||q.mode!==\"navigate\"||u.origin!==self.location.origin||u.pathname!==new URL(self.registration.scope).pathname)return;e.respondWith((async()=>{try{const r=await fetch(q);if(r.ok&&(r.headers.get(\"content-type\")||\"\").includes(\"text/html\")){const c=await caches.open(CACHE_NAME);await c.put(SHELL_URL,r.clone());}return r;}catch(_){const c=await caches.open(CACHE_NAME);return await c.match(SHELL_URL)||new Response(\"IZAKHONO ONE is offline. Reconnect and try again.\",{status:503,headers:{\"Content-Type\":\"text/plain; charset=utf-8\"}});}})());});";
const GOODLIFE_CONTROL_ROOM_HTML = "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"theme-color\" content=\"#10231c\"><title>IZAKHONO GOODLIFE | Control Room</title><script src=\"https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2\"></script>\n<style>\n:root{color-scheme:dark;--bg:#0b1712;--panel:#14251d;--line:#2a4034;--gold:#d7bd79;--muted:#a9b8ae;--white:#f4f2e9;--green:#91c7a3}*{box-sizing:border-box}body{margin:0;background:radial-gradient(circle at 85% 0%,#203b2d 0,transparent 34%),var(--bg);color:var(--white);font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}main{max-width:1100px;margin:auto;padding:28px 18px 60px}.brand{color:var(--gold);letter-spacing:.16em;font-size:12px;font-weight:700}.top{display:flex;justify-content:space-between;gap:16px;align-items:center;flex-wrap:wrap}h1{font-size:clamp(28px,5vw,42px);margin:8px 0 2px}h2{font-size:18px;margin:0 0 14px}.muted{color:var(--muted)}.panel{background:linear-gradient(145deg,#172b21,#101e17);border:1px solid var(--line);border-radius:18px;padding:20px;margin-top:18px}.login{max-width:460px;margin:42px auto}.field{display:block;width:100%;margin:9px 0 14px;padding:13px;border-radius:10px;border:1px solid var(--line);background:#09130e;color:var(--white)}button{border:0;border-radius:10px;background:var(--gold);color:#172017;font-weight:700;padding:12px 17px;cursor:pointer}button.secondary{background:#24392d;color:var(--white);border:1px solid var(--line)}button:disabled{opacity:.55;cursor:wait}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:12px;margin-top:18px}.metric{padding:16px;border-radius:14px;background:#0d1b14;border:1px solid var(--line)}.metric strong{display:block;font-size:30px;color:var(--gold)}.metric span{color:var(--muted);font-size:13px}.tablewrap{overflow:auto}table{border-collapse:collapse;width:100%;min-width:650px}th,td{text-align:left;padding:11px 10px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--gold);font-size:12px;text-transform:uppercase;letter-spacing:.07em}.pill{display:inline-block;padding:3px 9px;border-radius:30px;background:#263d30;color:#c4e2cb;font-size:12px}.section{margin-top:28px}.error{color:#ffb4a8}.hidden{display:none}.foot{font-size:12px;color:var(--muted);margin-top:28px}\n</style></head><body><main>\n<div class=\"top\"><div><div class=\"brand\">IZAKHONO AFRICA · GOODLIFE</div><h1>Supplier & Product Control Room</h1><div class=\"muted\">Nature. Wellness. Better Living.</div></div><button id=\"logout\" class=\"secondary hidden\">Sign out</button></div>\n<section id=\"login\" class=\"panel login\"><h2>Owner sign-in</h2><p class=\"muted\">Sign in with the verified IZAKHONO ONE owner account. Access is restricted to the authorised growth administrator.</p><label>Email<input id=\"email\" class=\"field\" type=\"email\" autocomplete=\"username\" required></label><label>Password<input id=\"password\" class=\"field\" type=\"password\" autocomplete=\"current-password\" required></label><button id=\"signin\">Sign in securely</button><p id=\"loginmsg\" class=\"muted\" role=\"status\"></p></section>\n<section id=\"app\" class=\"hidden\"><div class=\"panel\"><div class=\"top\"><div><h2>Portfolio status</h2><div id=\"owner\" class=\"muted\"></div></div><button id=\"refresh\" class=\"secondary\">Refresh data</button></div><div id=\"metrics\" class=\"grid\"></div></div>\n<div class=\"section panel\"><h2>Supplier qualification</h2><div class=\"tablewrap\"><table><thead><tr><th>Supplier</th><th>Contact</th><th>Enquiry</th><th>Organic</th><th>Private label</th><th>Quality</th></tr></thead><tbody id=\"suppliers\"></tbody></table></div></div>\n<div class=\"section panel\"><h2>Product approval gates</h2><div class=\"tablewrap\"><table><thead><tr><th>Concept</th><th>Family</th><th>Stage</th><th>Organic claim</th><th>Safety</th><th>Regulatory</th><th>Packaging</th><th>Sale</th></tr></thead><tbody id=\"products\"></tbody></table></div></div>\n<div class=\"section panel\"><h2>Evidence collection</h2><div class=\"tablewrap\"><table><thead><tr><th>Supplier ID</th><th>Evidence</th><th>Status</th><th>Reference</th><th>Valid until</th></tr></thead><tbody id=\"evidence\"></tbody></table></div></div>\n<div class=\"section panel\"><h2>Follow-up actions</h2><div class=\"tablewrap\"><table><thead><tr><th>Task</th><th>Due</th><th>Priority</th><th>Status</th></tr></thead><tbody id=\"tasks\"></tbody></table></div></div></section>\n<p id=\"message\" class=\"muted\" role=\"status\"></p><div class=\"foot\">Private owner workspace · no public product listings · product sale remains disabled until all approval gates pass.</div>\n</main>\n<script>\n(function(){\nconst SUPABASE_URL=\"https://yfawrenhudjomhnglfhq.supabase.co\";\nconst SUPABASE_ANON=\"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlmYXdyZW5odWRqb21obmdsZmhxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkyMjcyMDIsImV4cCI6MjEwNDgwMzIwMn0.JCtX9e9qJFx85WSY8Z020_beHfuPmMxMA1INxRLYBp4\";\nconst API=location.origin+location.pathname;\nconst client=supabase.createClient(SUPABASE_URL,SUPABASE_ANON,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});\nconst el=id=>document.getElementById(id);\nconst esc=v=>String(v??\"\").replace(/[&<>\"']/g,c=>({\"&\":\"&amp;\",\"<\":\"&lt;\",\">\":\"&gt;\",'\"':\"&quot;\",\"'\":\"&#39;\"}[c]));\nconst val=(v)=>v===true?\"Yes\":v===false?\"No\":(v||\"Awaiting\");\nfunction row(cells){return \"<tr>\"+cells.map(x=>\"<td>\"+x+\"</td>\").join(\"\")+\"</tr>\"}\nasync function load(){\n el(\"message\").textContent=\"Loading private register…\";el(\"refresh\").disabled=true;\n try{\n const {data:{session}}=await client.auth.getSession();if(!session)throw Error(\"Please sign in again.\");\n const res=await fetch(API,{method:\"POST\",headers:{\"Content-Type\":\"application/json\",\"apikey\":SUPABASE_ANON,\"Authorization\":\"Bearer \"+session.access_token},body:JSON.stringify({action:\"goodlife_dashboard\"})});\n const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||\"Could not load register.\");\n const s=data.snapshot||{},t=s.totals||{};el(\"owner\").textContent=\"Signed in: \"+data.owner.email+\" · Owner access verified\";\n const metrics=[[\"Suppliers\",t.suppliers],[\"Enquiries sent\",t.enquiries_sent],[\"Evidence awaiting\",t.evidence_items_awaiting],[\"Product concepts\",t.product_concepts],[\"Open follow-ups\",t.open_follow_ups],[\"Approved for sale\",t.products_enabled_for_sale]];\n el(\"metrics\").innerHTML=metrics.map(m=>'<div class=\"metric\"><strong>'+esc(m[1]??0)+'</strong><span>'+esc(m[0])+'</span></div>').join(\"\");\n el(\"suppliers\").innerHTML=(s.suppliers||[]).map(x=>row([esc(x.supplier_name),esc(x.contact_email),'<span class=\"pill\">'+esc(val(x.status))+'</span>',esc(val(x.organic_scope_status)),esc(val(x.private_label_status)),esc(val(x.quality_status))])).join(\"\")||row([\"No suppliers\",\"\",\"\",\"\",\"\",\"\"]);\n el(\"products\").innerHTML=(s.products||[]).map(x=>row([esc(x.concept_name),esc(x.product_family),esc(x.development_stage),esc(x.organic_claim_status),esc(x.safety_review_status),esc(x.regulatory_status),esc(x.packaging_status),x.sale_enabled?'<span class=\"pill\">Enabled</span>':\"Disabled\"])).join(\"\");\n el(\"evidence\").innerHTML=(s.evidence||[]).map(x=>row([esc(x.supplier_id),esc(x.evidence_type),esc(x.status),esc(x.document_reference||\"—\"),esc(x.valid_until||\"—\")])).join(\"\");\n el(\"tasks\").innerHTML=(s.tasks||[]).map(x=>row([esc(x.task_title),esc(x.due_at?new Date(x.due_at).toLocaleDateString():\"—\"),esc(x.priority),esc(x.status)])).join(\"\");\n el(\"message\").textContent=\"Register refreshed · \"+new Date(s.generated_at||Date.now()).toLocaleString();\n }catch(e){el(\"message\").textContent=e.message;el(\"message\").className=\"error\"}finally{el(\"refresh\").disabled=false}\n}\nasync function showSession(){\n const {data:{session}}=await client.auth.getSession();\n el(\"login\").classList.toggle(\"hidden\",!!session);el(\"app\").classList.toggle(\"hidden\",!session);el(\"logout\").classList.toggle(\"hidden\",!session);\n if(session)await load();\n}\nel(\"signin\").onclick=async()=>{el(\"loginmsg\").textContent=\"Signing in…\";el(\"signin\").disabled=true;try{const {error}=await client.auth.signInWithPassword({email:el(\"email\").value.trim(),password:el(\"password\").value});if(error)throw error;await showSession()}catch(e){el(\"loginmsg\").textContent=e.message}finally{el(\"signin\").disabled=false}};\nel(\"refresh\").onclick=load;el(\"logout\").onclick=async()=>{await client.auth.signOut();await showSession()};client.auth.onAuthStateChange(()=>{setTimeout(showSession,0)});showSession();\n})();\n</script></body></html>";

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method==="GET"){const u=new URL(req.url);if(u.searchParams.get("goodlife_control_room")==="1")return new Response(GOODLIFE_CONTROL_ROOM_HTML,{status:200,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY"}});if(u.searchParams.get("service_worker")==="1")return new Response(SERVICE_WORKER_JS,{headers:{...cors,"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"no-store","Service-Worker-Allowed":u.pathname,"X-Content-Type-Options":"nosniff"}});if(u.searchParams.get("manifest")==="1"){const manifest={id:u.pathname,name:"IZAKHONO ONE Command Centre",short_name:"IZAKHONO ONE",start_url:u.pathname+"?command_centre=1",scope:u.pathname,display:"standalone",background_color:"#101714",theme_color:"#101714",orientation:"any",prefer_related_applications:false,icons:[{src:u.pathname+"?icon=192",sizes:"192x192",type:"image/png",purpose:"any"},{src:u.pathname+"?icon=512",sizes:"512x512",type:"image/png",purpose:"maskable"},{src:u.pathname+"?icon=1",sizes:"any",type:"image/svg+xml",purpose:"any maskable"}]};return new Response(JSON.stringify(manifest),{headers:{...cors,"Content-Type":"application/manifest+json; charset=utf-8","Cache-Control":"public, max-age=3600","X-Content-Type-Options":"nosniff"}});}if(u.searchParams.get("icon")==="192")return new Response(Uint8Array.from(atob(APP_ICON_PNG_192),c=>c.charCodeAt(0)),{headers:{...cors,"Content-Type":"image/png","Cache-Control":"public, max-age=31536000, immutable","X-Content-Type-Options":"nosniff"}});if(u.searchParams.get("icon")==="512")return new Response(Uint8Array.from(atob(APP_ICON_PNG_512),c=>c.charCodeAt(0)),{headers:{...cors,"Content-Type":"image/png","Cache-Control":"public, max-age=31536000, immutable","X-Content-Type-Options":"nosniff"}});if(u.searchParams.get("icon")==="1")return new Response(APP_ICON_SVG,{headers:{...cors,"Content-Type":"image/svg+xml; charset=utf-8","Cache-Control":"public, max-age=86400","X-Content-Type-Options":"nosniff"}});if(u.searchParams.get("command_centre")==="1"){const page=new Blob([COMMAND_CENTRE_HTML],{type:"text/html; charset=utf-8"});return new Response(page,{status:200,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY"}});}if(u.searchParams.get("marketing_oauth_callback")==="1")return marketingOauthCallback(req);if(u.searchParams.get("node_control_health")==="1"){const probe=await nodeDb("node_registry?select=node_id&limit=0");const detail=probe.data&&typeof probe.data==="object"?{code:probe.data.code||null,message:probe.data.message||null}:null;return json({ok:probe.ok,service:"izakhono-one-api",node_control:probe.ok?"available":"unavailable",database_status:probe.status,database_error:detail},probe.ok?200:503);}return json({ok:true,service:"izakhono-one-api"});}
 if(req.method!=="POST")return json({error:"POST only"},405);
 if(!base||!secret)return json({error:"Server configuration unavailable."},500);
 const requestId=crypto.randomUUID();
 let action="unparsed";
 try{
   const b=await readJsonBody(req);
   action=txt(b?.action,40)||"missing";
    if(action==="node_control")return await nodeControl(req,b);
   if(action==="goodlife_dashboard"){
     const {a,user}=await owner("",req);
     if(!user)return json({ok:false,error:"verified_supabase_owner_session_required"},401);
     await requireGrowthAdmin(a);
     const snapshot=await db("rpc/goodlife_owner_dashboard_snapshot","POST",{});
     return json({ok:true,snapshot,goodlife:snapshot,owner:{email:user.email}});
   }
   if(action==="owner_session"){const {a,user}=await owner("",req,txt(b.claim_token,512),"one_owner_session");if(!user)return json({ok:false,error:"supabase_owner_session_required"},401);return json({ok:true,owner:{user_id:user.id,email:user.email,business_name:a.business_name,plan:a.plan,status:a.status},auth_mode:"verified_supabase_email"});}
   if(action==="command_overview"){
     await owner("",req);
     const snapshot=await nodeDb("service_overview");
     if(!snapshot.ok||!snapshot.data)return json({ok:false,error:"command_overview_unavailable"},503);
     const [nodes,jobs]=await Promise.all([
       nodeJobsDb("node_registry?select=node_id,environment,state,health,security_posture,last_seen_at,revision,registered_at,metadata&order=node_id.asc"),
       nodeJobsDb("node_jobs?select=id,node_id,task,status,approval_required,attempts,max_attempts,created_at,started_at,finished_at,error_code,correlation_id&order=created_at.desc&limit=100")
     ]);
     return json({
       ok:true,
       node_fleet:{available:nodes.ok,nodes:nodes.ok&&Array.isArray(nodes.data)?nodes.data:[],reason:nodes.ok?null:nodes.reason},
       job_queue:{available:jobs.ok,jobs:jobs.ok&&Array.isArray(jobs.data)?jobs.data:[],reason:jobs.ok?null:jobs.reason},
       health:{status:"ok"},
       contracts:{contracts:Array.isArray(snapshot.data.contracts)?snapshot.data.contracts:[]},
       runtime:{runtime:Array.isArray(snapshot.data.runtime)?snapshot.data.runtime:[]},
       builder:{internalHealthConfigured:false},
       flow:{internalHealthConfigured:false},
       fortress:{mode:"prepare_only",audit:{persistent:false}}
     });
   }
   if(action==="setup"){
     const business=txt(b.business_name,120),email=txt(b.owner_email,180).toLowerCase(),country=txt(b.country_code,8)||"ZA",currency=txt(b.base_currency,3)||"ZAR";
     if(!business||!email.includes("@"))return json({error:"Business name and valid email required."},400);
     await rateLimiter.consume("setup-email:"+email,"one_setup");
     const token=rand(32),h=await sha(token),slug=slugify(business)+"-"+rand(4);
     const a=(await db("vf_one_accounts","POST",{access_token_hash:h,business_name:business,owner_email:email,public_slug:slug,plan:"launch",status:"active",country_code:country,base_currency:currency}))[0];
     try{await attachPartnerReferral(a,email,b.referral_code)}catch{}
     try{await ensureModules(h,business,email,currency)}catch(e){await db("vf_one_accounts?id=eq."+a.id,"DELETE");throw e}
     await db("vf_one_events","POST",{account_id:a.id,event_type:"workspace_created",module:"one",note:"Unified workspace created"});try{await ensureOnboarding(a)}catch{}
     return json({ok:true,access_token:token,account:{business_name:business,owner_email:email,plan:"launch",country_code:country,base_currency:currency}});
   }
   if(action==="adopt"){
     const token=txt(b.access_token,120);if(!token)return json({error:"Existing Forge owner token required."},400);
     const h=await sha(token);await rateLimiter.consume("adopt-token:"+h,"one_adopt");let a=await centralByHash(h);
     if(a)return json({ok:true,access_token:token,account:a,already_unified:true});
     const ident=await moduleIdentity(h);if(!ident)return json({error:"That token was not found in ProofForge, CashForge or MarginForge."},404);
     const business=ident.business_name,email=ident.owner_email,slug=slugify(business)+"-"+rand(4),country=txt(b.country_code,8)||"ZA",currency=txt(b.base_currency,3)||"ZAR";
     a=(await db("vf_one_accounts","POST",{access_token_hash:h,business_name:business,owner_email:email,public_slug:slug,plan:"launch",status:"active",country_code:country,base_currency:currency}))[0];
     await ensureModules(h,business,email,currency);
     await db("vf_one_events","POST",{account_id:a.id,event_type:"workspace_adopted",module:"one",note:"Existing Forge token unified"});try{await ensureOnboarding(a)}catch{}
     return json({ok:true,access_token:token,account:a,already_unified:false});
   }
   if(action==="dashboard"){
     const {a,h}=await owner(txt(b.access_token,120),req);return json({ok:true,...await dashboard(a,h)});
   }

   if(action==="onboarding_get"){
     const {a}=await owner(txt(b.access_token,120),req);const row=await ensureOnboarding(a);return json({ok:true,onboarding:row});
   }
   if(action==="onboarding_update"){
     const {a}=await owner(txt(b.access_token,120),req);let row=await ensureOnboarding(a),patch={};
     for(const k of onboardKeys)if(typeof b[k]==="boolean")patch[k]=b[k];
     const merged={...row,...patch},calc=onboardCalc(merged);patch={...patch,...calc,updated_at:new Date().toISOString()};
     row=(await db("vf_one_onboarding?account_id=eq."+a.id,"PATCH",patch))[0];
     await db("vf_one_events","POST",{account_id:a.id,event_type:"onboarding_updated",module:"one",note:"Onboarding "+row.completion_pct+"% complete"});
     return json({ok:true,onboarding:row});
   }
   if(action==="daily_brief"){
     const {a,h}=await owner(txt(b.access_token,120),req);return json({ok:true,...await dailyBrief(a,h)});
   }
   if(action==="growth_dashboard"){
     const {a}=await owner(txt(b.access_token,120),req);return json({ok:true,growth:await growthDashboard(a)});
   }
   if(action==="growth_update_lead"){
     const {a}=await owner(txt(b.access_token,120),req);await requireGrowthAdmin(a);
     const id=txt(b.lead_id,80),status=txt(b.status,30);
     if(!["new","contacted","qualified","trial","quoted","converted","lost","closed"].includes(status))return json({error:"Invalid growth lead status."},400);
     const found=await db("iz_portfolio_growth_leads?select=id& id=eq."+encodeURIComponent(id)+"&limit=1".replace(" ",""));
     if(!found?.[0])return json({error:"Growth lead not found."},404);
     const row=(await db("iz_portfolio_growth_leads?id=eq."+encodeURIComponent(id),"PATCH",{status,updated_at:new Date().toISOString()}))[0];
     return json({ok:true,lead:row});
   }
   if(action==="create_lead"){
     const {a}=await owner(txt(b.access_token,120),req);
     const name=txt(b.contact_name,120);if(!name)return json({error:"Contact name required."},400);
     const row=(await db("vf_one_leads","POST",{account_id:a.id,contact_name:name,business_name:txt(b.business_name,140)||null,email:txt(b.email,180)||null,phone:txt(b.phone,80)||null,need:txt(b.need,1000)||null,offer:txt(b.offer,1000)||null,estimated_value_cents:Math.max(0,Math.round(Number(b.estimated_value_cents)||0)),status:"new",next_action:txt(b.next_action,300)||"Make contact"}))[0];
     await db("vf_one_events","POST",{account_id:a.id,event_type:"lead_created",module:"sell",note:"Lead created: "+name});
     return json({ok:true,lead:row});
   }
   if(action==="billing_history"){
     const {a}=await owner(txt(b.access_token,120),req);
     const rows=await db("vf_one_payments?select=id,amount_cents,currency,status,provider,provider_reference,response_code,paid_at,created_at&one_account_id=eq."+a.id+"&source_type=eq.subscription&order=created_at.desc&limit=30");
     return json({ok:true,payments:(rows||[]).map(x=>({id:x.id,amount_cents:+x.amount_cents||0,currency:x.currency||"ZAR",status:x.status,provider:x.provider,provider_reference:x.provider_reference||null,response_code:x.response_code||null,paid_at:x.paid_at||null,created_at:x.created_at}))});
   }
   if(action==="update_lead"){
     const {a}=await owner(txt(b.access_token,120),req),id=txt(b.lead_id,80),status=txt(b.status,30);
     if(!["new","contacted","qualified","quoted","won","lost"].includes(status))return json({error:"Invalid lead status."},400);
     const found=await db("vf_one_leads?select=id&account_id=eq."+a.id+"&id=eq."+encodeURIComponent(id)+"&limit=1");if(!found?.[0])return json({error:"Lead not found."},404);
     const row=(await db("vf_one_leads?id=eq."+encodeURIComponent(id),"PATCH",{status,next_action:txt(b.next_action,300)||null,updated_at:new Date().toISOString()}))[0];
     return json({ok:true,lead:row});
   }
   if(action==="marketing_connections"){const {a}=await owner(txt(b.access_token,120),req);return json({ok:true,marketing:await marketingConnectionStatus(a)});}
   if(action==="marketing_provider_save"){const {a}=await owner(txt(b.access_token,120),req);return json({ok:true,...await marketingProviderSave(a,b)});}
   if(action==="marketing_oauth_start"){const {a}=await owner(txt(b.access_token,120),req);const out=await marketingOauthStart(a,b);return json({ok:true,...out},out.setup_required?409:200);}
   if(action==="metrics_dashboard"){const {a}=await owner(txt(b.access_token,120),req);return json({ok:true,metrics:await metricsDashboard(a,b.days)});}
   if(action==="metrics_import"){const {a}=await owner(txt(b.access_token,120),req);return json({ok:true,...await metricsImport(a,b.source_key,b.rows)});}
   console.warn(JSON.stringify({event:"api_unknown_action",request_id:requestId,method:req.method,action}));
   return json({error:"Unknown action.",request_id:requestId},400);
 }catch(e){
   console.error(JSON.stringify({
     event:"api_request_failed",
     request_id:requestId,
     method:req.method,
     action,
     error_name:e?.name==="SyntaxError"?"SyntaxError":"Error",
     error_class:e instanceof SyntaxError?"invalid_json":"request_handler_error"
   }));
   const bodyError=e instanceof RequestBodyError;
   const limited=e instanceof RateLimitError;
   const limiterUnavailable=e instanceof RateLimitUnavailableError;
   const status=limited?429:bodyError?e.status:limiterUnavailable?503:400;
   const error=limited?"too_many_requests":bodyError?e.code:limiterUnavailable?"temporarily_unavailable":e?.message||"Request failed.";
   return json({error,request_id:requestId},status,limited?{"Retry-After":String(e.retryAfterSeconds)}:{});
 }
});