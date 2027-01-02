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

async function showReadiness(booking,button,container){
  button.disabled=true;button.textContent="Loading…";
  try{
    const payload=await customerApi("/api/v1/customer/bookings/"+encodeURIComponent(booking.id)+"/readiness");
    const panel=node("div","itinerary-details");
    const items=payload.items||[];
    if(!items.length)panel.appendChild(node("p","customer-empty","Traveller readiness items have not been added yet."));
    items.forEach(item=>{
      const row=node("div","consent-row");
      row.append(node("strong","",item.full_name+" · "+item.item_key.replaceAll("_"," ")),node("span","",item.item_state+(item.due_at?" · due "+item.due_at:"")));
      panel.appendChild(row);
    });
    container.appendChild(panel);button.remove();
  }catch{button.disabled=false;button.textContent="Try again";}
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
    card.appendChild(button);\n    const readiness=node("button","record-action","View traveller readiness ↗");readiness.type="button";readiness.addEventListener("click",()=>showReadiness(booking,readiness,card));card.appendChild(readiness);\n    container.appendChild(card);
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

async function showGroupDetails(group,button,container){
  button.disabled=true;button.textContent="Loading group…";
  try{
    const base="/api/v1/groups/"+encodeURIComponent(group.id);
    const [summary,contributions,schedule]=await Promise.all([
      customerApi(base+"/summary"),customerApi(base+"/contributions"),customerApi(base+"/payment-schedule")
    ]);
    const panel=node("div","group-details");
    panel.appendChild(node("p","record-detail",summary.group.group_state+" · "+summary.group.joined_members+" joined"));
    const heading=node("strong","group-detail-heading",contributions.view==="GROUP_TOTALS"?"Group contribution totals":"Your contributions");
    panel.appendChild(heading);
    (contributions.items||[]).forEach(item=>{
      const row=node("div","consent-row");
      const amount=contributions.view==="GROUP_TOTALS"?item.total:item.amount;
      row.append(node("strong","",item.entry_type.replaceAll("_"," ")),node("span","",item.currency_code+" "+Number(amount).toLocaleString()));
      panel.appendChild(row);
    });
    panel.appendChild(node("strong","group-detail-heading","Payment milestones"));
    (schedule.items||[]).forEach(item=>{
      const row=node("div","consent-row");
      row.append(node("strong","",item.description),node("span","",item.currency_code+" "+Number(item.funded_amount).toLocaleString()+" / "+Number(item.amount).toLocaleString()+" · "+item.schedule_state));
      panel.appendChild(row);
    });
    panel.appendChild(node("p","customer-empty","Payment collection is not enabled in this preview. Figures are displayed from the verified trip ledger."));
    container.appendChild(panel);button.remove();
  }catch{
    button.disabled=false;button.textContent="Try again";
  }
}
function renderGroups(container,items){
  container.replaceChildren();
  if(!items.length){renderEmpty(container,"You are not part of a group journey yet.");return;}
  items.forEach(group=>{
    const card=node("article","customer-record");
    const top=node("div","record-top");
    top.append(node("strong","",group.group_reference),node("span","record-state",group.group_state));
    card.appendChild(top);card.appendChild(node("h4","",group.group_name));
    card.appendChild(node("p","record-detail",group.joined_members+" joined"+(group.target_size?" · target "+group.target_size:"")));
    const button=node("button","record-action","View group contributions & schedule ↗");
    button.type="button";button.addEventListener("click",()=>showGroupDetails(group,button,card));
    card.appendChild(button);container.appendChild(card);
  });
}
async function loadCustomerWorkspace(){
  try{
    const [profile,bookings,enquiries,consents,groups]=await Promise.all([
      customerApi("/api/v1/customer/profile"),
      customerApi("/api/v1/customer/bookings"),
      customerApi("/api/v1/customer/enquiries"),
      customerApi("/api/v1/customer/consents"),
      customerApi("/api/v1/customer/groups")
    ]);
    const live=document.querySelector("#customer-live-workspace");
    const gate=document.querySelector("#customer-preview-gate");
    if(!live||!gate)return;
    document.querySelector("#customer-name").textContent=profile.profile.display_name||"traveller";
    document.querySelector("#customer-email").textContent=profile.profile.email||"";
    const bookingItems=bookings.items||[],enquiryItems=enquiries.items||[],consentItems=consents.items||[],groupItems=groups.items||[];
    document.querySelector("#booking-count").textContent=bookingItems.length;
    document.querySelector("#enquiry-count").textContent=enquiryItems.length;
    document.querySelector("#consent-count").textContent=consentItems.length;
    document.querySelector("#group-count").textContent=groupItems.length;
    renderBookings(document.querySelector("#customer-bookings"),bookingItems);
    renderEnquiries(document.querySelector("#customer-enquiries"),enquiryItems);
    renderConsents(document.querySelector("#customer-consents"),consentItems);
    renderGroups(document.querySelector("#customer-groups"),groupItems);
    gate.hidden=true;live.hidden=false;
  }catch(error){
    const message=document.querySelector("#customer-preview-gate .access-card p");
    if(message&&error.status===403)message.textContent="Your FORTRESS session is recognised, but this account does not yet have an active ALLSPORT customer role. Contact ALLSPORT support when the customer service is open.";
  }
}
loadCustomerWorkspace();
