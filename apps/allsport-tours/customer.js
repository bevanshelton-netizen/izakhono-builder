async function customerApi(path){
  const response=await fetch(path,{credentials:"same-origin",headers:{accept:"application/json"}});
  const payload=await response.json().catch(()=>({ok:false,error:"INVALID_RESPONSE"}));
  if(!response.ok)throw Object.assign(new Error(payload.error||"REQUEST_FAILED"),{status:response.status});
  return payload;
}
function node(tag,className,text){
  const element=document.createElement(tag);
  if(className)element.className=className;
  if(text!==undefined)element.textContent=String(text);
  return element;
}
function renderEmpty(container,message){
  container.replaceChildren(node("p","customer-empty",message));
}
async function showItinerary(booking,button,container){
  button.disabled=true;button.textContent="Loading…";
  try{
    const payload=await customerApi("/api/v1/customer/bookings/"+encodeURIComponent(booking.id)+"/itinerary");
    const panel=node("div","itinerary-details");
    const items=payload.itinerary?.components||[];
    if(!items.length)panel.appendChild(node("p","customer-empty","Your itinerary components will appear here when confirmed."));
    items.forEach(item=>{
      const row=node("div","itinerary-line");
      row.append(node("strong","",item.description),node("span","",item.quantity+" × "+item.currency_code+" "+Number(item.line_price).toLocaleString()));
      panel.appendChild(row);
    });
    container.appendChild(panel);
    button.remove();
  }catch{
    button.disabled=false;button.textContent="Try again";
  }
}
function renderBookings(container,items){
  container.replaceChildren();
  if(!items.length){renderEmpty(container,"No bookings are linked to your account yet.");return;}
  items.forEach(booking=>{
    const card=node("article","customer-record");
    const top=node("div","record-top");
    top.append(node("strong","",booking.booking_reference),node("span","record-state",booking.booking_state));
    card.appendChild(top);
    card.appendChild(node("h4","",booking.public_name||booking.package_code||"Your journey"));
    if(booking.customer_total!==null&&booking.customer_total!==undefined)card.appendChild(node("p","record-detail",booking.currency_code+" "+Number(booking.customer_total).toLocaleString()));
    card.appendChild(node("p","record-detail","Quote "+booking.quote_reference));
    const button=node("button","record-action","View trip components ↗");
    button.type="button";button.addEventListener("click",()=>showItinerary(booking,button,card));
    card.appendChild(button);container.appendChild(card);
  });
}
function renderEnquiries(container,items){
  container.replaceChildren();
  if(!items.length){renderEmpty(container,"No enquiries are linked to your account yet.");return;}
  items.forEach(enquiry=>{
    const card=node("article","customer-record");
    const top=node("div","record-top");
    top.append(node("strong","",enquiry.enquiry_reference),node("span","record-state",enquiry.enquiry_state));
    card.appendChild(top);
    const destination=[enquiry.city_name,enquiry.country_name].filter(Boolean).join(", ");
    card.appendChild(node("h4","",enquiry.event_name||enquiry.sport_name||"Travel enquiry"));
    card.appendChild(node("p","record-detail",[destination,enquiry.preferred_start,enquiry.preferred_end].filter(Boolean).join(" · ")||"Dates and destination to be confirmed"));
    if(enquiry.party_size)card.appendChild(node("p","record-detail",enquiry.party_size+" traveller(s)"));
    container.appendChild(card);
  });
}
function renderConsents(container,items){
  container.replaceChildren();
  if(!items.length){renderEmpty(container,"No consent records are available.");return;}
  items.forEach(item=>{
    const row=node("div","consent-row");
    row.append(node("strong","",item.purpose_key.replaceAll("_"," ")),node("span","",item.consent_state+" · "+item.privacy_notice_version));
    container.appendChild(row);
  });
}
async function loadCustomerWorkspace(){
  try{
    const [profile,bookings,enquiries,consents]=await Promise.all([
      customerApi("/api/v1/customer/profile"),
      customerApi("/api/v1/customer/bookings"),
      customerApi("/api/v1/customer/enquiries"),
      customerApi("/api/v1/customer/consents")
    ]);
    const live=document.querySelector("#customer-live-workspace");
    const gate=document.querySelector("#customer-preview-gate");
    if(!live||!gate)return;
    document.querySelector("#customer-name").textContent=profile.profile.display_name||"traveller";
    document.querySelector("#customer-email").textContent=profile.profile.email||"";
    const bookingItems=bookings.items||[],enquiryItems=enquiries.items||[],consentItems=consents.items||[];
    document.querySelector("#booking-count").textContent=bookingItems.length;
    document.querySelector("#enquiry-count").textContent=enquiryItems.length;
    document.querySelector("#consent-count").textContent=consentItems.length;
    renderBookings(document.querySelector("#customer-bookings"),bookingItems);
    renderEnquiries(document.querySelector("#customer-enquiries"),enquiryItems);
    renderConsents(document.querySelector("#customer-consents"),consentItems);
    gate.hidden=true;live.hidden=false;
  }catch(error){
    const message=document.querySelector("#customer-preview-gate .access-card p");
    if(message&&error.status===403)message.textContent="Your FORTRESS session is recognised, but this account does not yet have an active ALLSPORT customer role. Contact ALLSPORT support when the customer service is open.";
  }
}
loadCustomerWorkspace();
