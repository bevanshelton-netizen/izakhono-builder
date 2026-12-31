const SUPA="https://yfawrenhudjomhnglfhq.supabase.co";
const PUBLIC_KEY="sb_publishable_3KY--8Y_uuKEdfdumC2txg__OWTRo2p";
const TENANT_ID="7089b2d0-be09-4c18-b316-54aefcaf8d83";
const ADMIN_EMAIL="info@edubuildshelton.org.za";
const API=SUPA+"/functions/v1/webstart-site?membership_api=1";
const $=id=>document.getElementById(id);
let token=sessionStorage.getItem("edu_build_admin_access")||"";
let members=[],listings=[],contentItems=[],events=[],summary=null;

function message(id,text,type=""){const el=$(id);el.textContent=text;el.className="message "+type}
async function sendSignInLink(){
  message("login-message","Sending a one-time sign-in link…");
  $("send-link").disabled=true;
  try{
    const redirectTo=window.location.href.split("#")[0];
    const endpoint=new URL(SUPA+"/auth/v1/otp");
    endpoint.searchParams.set("redirect_to",redirectTo);
    const response=await fetch(endpoint,{method:"POST",headers:{apikey:PUBLIC_KEY,"content-type":"application/json"},body:JSON.stringify({email:ADMIN_EMAIL,create_user:true})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.msg||data.message||data.error_description||"The sign-in link could not be sent. Check the Auth email and redirect configuration.");
    message("login-message","A one-time sign-in link has been requested for "+ADMIN_EMAIL+". Check that mailbox and open the link on this same device.","success");
  }catch(error){message("login-message",error.message||"Sign-in failed.","error")}
  finally{$("send-link").disabled=false}
}

async function api(action,payload={}){
  const response=await fetch(API,{method:"POST",headers:{apikey:PUBLIC_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({action,tenant_id:TENANT_ID,payload})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||"The institutional service rejected the request.");
  return data.result;
}
async function bootstrap(){
  try{
    try{summary=await api("tenant.summary")}
    catch(error){
      if(!String(error.message).includes("DENIED"))throw error;
      await api("tenant.claim");
      summary=await api("tenant.summary");
    }
    $("login-panel").hidden=true;
    $("dashboard").hidden=false;
    $("signed-user").textContent=ADMIN_EMAIL;
    await refreshAll();
  }catch(error){
    sessionStorage.removeItem("edu_build_admin_access");token="";
    $("login-panel").hidden=false;$("dashboard").hidden=true;
    message("login-message",error.message||"This account is not authorised for EDU-BUILD administration.","error");
  }
}
async function refreshAll(){
  try{
    [summary,members,listings,contentItems,events]=await Promise.all([api("tenant.summary"),api("members.list"),api("listings.list"),api("content.list"),api("events.list")]);
    renderMetrics();renderMembers();renderPartners();renderContent();renderEvents();message("dashboard-message","Institutional records refreshed.","success");
  }catch(error){message("dashboard-message",error.message||"Unable to refresh institutional records.","error")}
}
function metric(label,value){const card=document.createElement("div");card.className="metric";const n=document.createElement("strong");n.textContent=String(value??0);const l=document.createElement("span");l.textContent=label;card.append(n,l);return card}
function renderMetrics(){const box=$("metrics");box.replaceChildren();const c=summary?.counts||{};box.append(metric("Partner records",c.members),metric("Active partners",c.activeMembers),metric("Pending approval",c.pendingMembers),metric("Public listings",c.publicListings))}
function record(title,sub,actions=[]){const row=document.createElement("div");row.className="record";const info=document.createElement("div");const strong=document.createElement("strong");strong.textContent=title;const small=document.createElement("small");small.textContent=sub;info.append(strong,small);row.append(info);if(actions.length){const controls=document.createElement("div");controls.className="record-actions";for(const a of actions){const b=document.createElement("button");b.textContent=a.label;b.className=a.className||"quiet";b.addEventListener("click",a.run);controls.append(b)}row.append(controls)}return row}
function renderMembers(){
  const box=$("members-list");box.replaceChildren();
  if(!members.length){const e=document.createElement("div");e.className="empty";e.textContent="No members have been enrolled yet.";box.append(e);return}
  for(const m of members){const category=m.profile?.memberCategory||"member";const actions=[];if(m.status==="pending")actions.push({label:"Approve",className:"approve",run:()=>approveMember(m.id)});box.append(record(m.displayName||"Unnamed member",m.email+" · "+category+" · "+m.status,actions))}
  const owners=$("partner-owner");const current=owners.value;owners.replaceChildren(new Option("Select an approved workplace partner",""));
  for(const m of members){if(m.status==="active"&&m.profile?.memberCategory==="workplace-partner")owners.add(new Option(m.displayName+" · "+m.email,m.id))}
  owners.value=current;
}
function renderPartners(){
  const box=$("partners-list");box.replaceChildren();
  if(!listings.length){const e=document.createElement("div");e.className="empty";e.textContent="No workplace partner listings have been submitted.";box.append(e);return}
  for(const l of listings){const actions=[];if(l.moderationStatus==="pending")actions.push({label:"Approve",className:"approve",run:()=>moderateListing(l.id,"approved")},{label:"Reject",className:"reject",run:()=>moderateListing(l.id,"rejected")});box.append(record(l.name,(l.category||"Partner")+" · "+l.moderationStatus+" · "+l.visibility,actions))}
}
async function enrollMember(){
  const display_name=$("member-name").value.trim(),email=$("member-email").value.trim(),member_category=$("member-category").value;
  if(!display_name||!email){message("dashboard-message","Enter the member's name and email.","error");return}
  try{await api("member.enroll",{display_name,email,member_category,privacy_notice_version:"edu-build-privacy-v1"});$("member-name").value="";$("member-email").value="";message("dashboard-message","Member enrolled as pending approval.","success");await refreshAll()}
  catch(error){message("dashboard-message",error.message,"error")}
}
async function approveMember(member_id){try{await api("member.approve",{member_id});await refreshAll()}catch(error){message("dashboard-message",error.message,"error")}}
async function createPartner(){
  const owner_member_id=$("partner-owner").value,name=$("partner-name").value.trim(),category=$("partner-category").value.trim(),summary=$("partner-summary").value.trim(),directory_consent=$("partner-consent").checked;
  const city=$("partner-city").value.trim(),province=$("partner-province").value.trim();
  const email=$("partner-public-email").value.trim(),phone=$("partner-public-phone").value.trim(),website=$("partner-website").value.trim();
  const consentReference=$("partner-consent-reference").value.trim();
  if(!owner_member_id||!name||!directory_consent||!consentReference||(!email&&!phone&&!website)){message("dashboard-message","Select an active partner, enter its public details, record the signed consent reference and confirm express consent.","error");return}
  const location={city,province,display:[city,province].filter(Boolean).join(", ")};
  const contact={email,phone,website};
  try{
    await api("listing.create",{owner_member_id,name,category,summary,location,contact,directory_consent,attributes:{consentVersion:"edu-build-directory-consent-v1",consentReference}});
    ["partner-name","partner-category","partner-summary","partner-city","partner-province","partner-public-email","partner-public-phone","partner-website","partner-consent-reference"].forEach(id=>$(id).value="");
    $("partner-consent").checked=false;message("dashboard-message","Partner listing submitted for institutional moderation.","success");await refreshAll()
  }catch(error){message("dashboard-message",error.message,"error")}
}
async function moderateListing(listing_id,decision){try{await api("listing.moderate",{listing_id,decision});await refreshAll()}catch(error){message("dashboard-message",error.message,"error")}}
async function renderContent(){
  const box=$("content-list");box.replaceChildren();
  if(!contentItems.length){const e=document.createElement("div");e.className="empty";e.textContent="No public news or notices have been drafted.";box.append(e);return}
  for(const item of contentItems){const actions=[];if(item.status==="draft")actions.push({label:"Publish",className:"approve",run:()=>publishContent(item.id)});box.append(record(item.title,item.contentType+" · "+item.status,actions))}
}
function renderEvents(){
  const box=$("event-list");box.replaceChildren();
  if(!events.length){const e=document.createElement("div");e.className="empty";e.textContent="No public events have been drafted.";box.append(e);return}
  for(const item of events){const actions=[];if(item.status==="draft")actions.push({label:"Publish",className:"approve",run:()=>publishEvent(item.id)});const when=item.startsAt?new Date(item.startsAt).toLocaleString("en-ZA",{dateStyle:"medium",timeStyle:"short"}):"";box.append(record(item.title,when+" · "+item.status,actions))}
}
async function createContent(){
  const title=$("content-title").value.trim(),body=$("content-body").value.trim(),content_type=$("content-type").value,slug=$("content-slug").value.trim();
  if(!title||!body){message("dashboard-message","Enter a title and public content body.","error");return}
  try{await api("content.create",{title,body,content_type,slug,access_level:"public"});["content-title","content-body","content-slug"].forEach(id=>$(id).value="");message("dashboard-message","Content saved as a draft. Publish it when approved.","success");await refreshAll()}
  catch(error){message("dashboard-message",error.message,"error")}
}
async function publishContent(id){try{await api("content.publish",{id});await refreshAll()}catch(error){message("dashboard-message",error.message,"error")}}
async function createEvent(){
  const title=$("event-title").value.trim(),description=$("event-description").value.trim(),starts=$("event-start").value,venue=$("event-venue").value.trim();
  if(!title||!starts){message("dashboard-message","Enter an event title and start date/time.","error");return}
  try{await api("events.create",{title,description,starts_at:new Date(starts).toISOString(),venue:{display:venue},price_minor:0,currency:"ZAR"});["event-title","event-description","event-start","event-venue"].forEach(id=>$(id).value="");message("dashboard-message","Event saved as a draft. Publish it when approved.","success");await refreshAll()}
  catch(error){message("dashboard-message",error.message,"error")}
}
async function publishEvent(id){try{await api("events.publish",{id});await refreshAll()}catch(error){message("dashboard-message",error.message,"error")}}
function signOut(){try{if(token)await fetch(SUPA+"/auth/v1/logout",{method:"POST",headers:{apikey:PUBLIC_KEY,authorization:"Bearer "+token}})}catch{}sessionStorage.removeItem("edu_build_admin_access");token="";window.location.hash="";window.location.reload()}
function showTab(tab){
  $("members-panel").hidden=tab!=="members";$("partners-panel").hidden=tab!=="partners";$("content-panel").hidden=tab!=="content";$("events-panel").hidden=tab!=="events";
  document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));
}
$("send-link").addEventListener("click",sendSignInLink);
$("sign-out").addEventListener("click",signOut);
$("enrol-member").addEventListener("click",enrollMember);
$("create-partner").addEventListener("click",createPartner);$("create-content").addEventListener("click",createContent);$("create-event").addEventListener("click",createEvent);
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>showTab(b.dataset.tab)));
const fragment=new URLSearchParams(window.location.hash.slice(1));
const incoming=fragment.get("access_token");
if(incoming){token=incoming;sessionStorage.setItem("edu_build_admin_access",token);history.replaceState(null,"",window.location.pathname+window.location.search)}
if(token)bootstrap();
