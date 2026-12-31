const SUPA="https://yfawrenhudjomhnglfhq.supabase.co";
const PUBLIC_KEY="sb_publishable_3KY--8Y_uuKEdfdumC2txg__OWTRo2p";
const TENANT_ID="7089b2d0-be09-4c18-b316-54aefcaf8d83";
const API=SUPA+"/functions/v1/webstart-site?membership_api=1";
const $=id=>document.getElementById(id);
let token=sessionStorage.getItem("edu_build_partner_access")||"",portal=null;
function msg(id,text,type=""){const el=$(id);el.textContent=text;el.className="message "+type}
async function sendLink(){
 const email=$("partner-email").value.trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){msg("login-message","Enter the email address registered with EDU-BUILD.","error");return}
 msg("login-message","Requesting a one-time sign-in link…");$("send-link").disabled=true;
 try{
  const url=new URL(SUPA+"/auth/v1/otp");url.searchParams.set("redirect_to",window.location.href.split("#")[0]);
  const response=await fetch(url,{method:"POST",headers:{apikey:PUBLIC_KEY,"content-type":"application/json"},body:JSON.stringify({email,create_user:true})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.msg||data.message||data.error_description||"The sign-in link could not be sent. Check Auth email and redirect configuration.");
  msg("login-message","A one-time link has been requested for "+email+". Open it on this same device.","success");
 }catch(error){msg("login-message",error.message||"Sign-in failed.","error")}
 finally{$("send-link").disabled=false}
}
async function api(action,payload={}){
 const response=await fetch(API,{method:"POST",headers:{apikey:PUBLIC_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({action,tenant_id:TENANT_ID,payload})});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||"The partner service rejected the request.");
 return data.result;
}
function showPending(){ $("login").hidden=true;$("pending").hidden=false;$("workspace").hidden=true; }
function showWorkspace(){ $("login").hidden=true;$("pending").hidden=true;$("workspace").hidden=false; }
function renderListings(){
 const box=$("my-listings");box.replaceChildren();
 const rows=portal?.listings||[];
 if(!rows.length){const e=document.createElement("div");e.className="empty";e.textContent="You have not submitted a directory listing yet.";box.append(e);return}
 for(const item of rows){const row=document.createElement("div");row.className="record";const info=document.createElement("div");const title=document.createElement("strong");title.textContent=item.name;const meta=document.createElement("small");meta.textContent=(item.category||"Workplace partner")+" · "+item.moderationStatus+" · "+item.visibility;info.append(title,meta);row.append(info);box.append(row)}
}
function renderPortal(){
 const m=portal.member||{};$("member-name").textContent=m.displayName||"Workplace partner";$("member-email").textContent=m.email||"";$("member-status").textContent=m.status||"active";$("partner-email-display").textContent=m.email||"";
 renderListings();showWorkspace();
}
async function bootstrap(){
 try{
  let claim;
  try{claim=await api("member.claim")}catch(error){
    if(!String(error.message).includes("already linked"))throw error;
  }
  if(claim?.status==="pending"){showPending();return}
  portal=await api("member.portal");renderPortal();
 }catch(error){
  token="";sessionStorage.removeItem("edu_build_partner_access");$("login").hidden=false;$("pending").hidden=true;$("workspace").hidden=true;
  msg("login-message",error.message||"No eligible EDU-BUILD partner record was found for this verified email.","error");
 }
}
async function submitListing(){
 const name=$("listing-name").value.trim(),category=$("listing-category").value.trim(),summary=$("listing-summary").value.trim();
 const city=$("listing-city").value.trim(),province=$("listing-province").value.trim(),email=$("listing-email").value.trim(),phone=$("listing-phone").value.trim(),website=$("listing-website").value.trim();
 const consentReference=$("consent-reference").value.trim(),directory_consent=$("directory-consent").checked;
 if(!name||!consentReference||!directory_consent||(!email&&!phone&&!website)){msg("workspace-message","Enter the listing name, at least one public contact channel, a signed consent reference and your consent.","error");return}
 const location={city,province,display:[city,province].filter(Boolean).join(", ")};
 const contact={email,phone,website};
 try{
  await api("listing.create_own",{name,category,summary,location,contact,directory_consent,attributes:{consentVersion:"edu-build-directory-consent-v1",consentReference}});
  msg("workspace-message","Your listing has been submitted privately for EDU-BUILD moderation.","success");
  portal=await api("member.portal");renderListings();
  ["listing-name","listing-category","listing-summary","listing-city","listing-province","listing-email","listing-phone","listing-website","consent-reference"].forEach(id=>$(id).value="");$("directory-consent").checked=false;
 }catch(error){msg("workspace-message",error.message,"error")}
}
async function signOut(){try{if(token)await fetch(SUPA+"/auth/v1/logout",{method:"POST",headers:{apikey:PUBLIC_KEY,authorization:"Bearer "+token}})}catch{}sessionStorage.removeItem("edu_build_partner_access");token="";window.location.hash="";window.location.reload()}
$("send-link").addEventListener("click",sendLink);$("submit-listing").addEventListener("click",submitListing);$("sign-out").addEventListener("click",signOut);$("pending-signout").addEventListener("click",signOut);
const fragment=new URLSearchParams(window.location.hash.slice(1)),incoming=fragment.get("access_token");
if(incoming){token=incoming;sessionStorage.setItem("edu_build_partner_access",token);history.replaceState(null,"",window.location.pathname+window.location.search)}
if(token)bootstrap();
