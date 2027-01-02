async function partnerApi(path,options={}){
  const headers={accept:"application/json"};
  if(options.body!==undefined){
    headers["content-type"]="application/json";
    const csrf=partnerCookie("__Host-izakhono_csrf");
    if(csrf)headers["x-csrf-token"]=csrf;
  }
  const response=await fetch(path,{method:options.method||"GET",credentials:"same-origin",headers,body:options.body===undefined?undefined:JSON.stringify(options.body)});
  const payload=await response.json().catch(()=>({ok:false,error:"INVALID_RESPONSE"}));
  if(!response.ok)throw Object.assign(new Error(payload.error||"REQUEST_FAILED"),{status:response.status,code:payload.error||"REQUEST_FAILED"});
  return payload;
}
function partnerCookie(name){
  for(const part of document.cookie.split(";")){
    const [key,...value]=part.trim().split("=");
    if(key===name){try{return decodeURIComponent(value.join("="))}catch{return ""}}
  }
  return "";
}
function partnerNode(tag,className,text){
  const el=document.createElement(tag);if(className)el.className=className;if(text!==undefined)el.textContent=String(text);return el;
}
function partnerEmpty(container,message){
  container.replaceChildren(partnerNode("p","customer-empty",message));
}
function renderSupplierProfile(profile){
  const container=document.querySelector("#supplier-profile-details");container.replaceChildren();
  const rows=[["Supplier category",profile.supplier_type],["Country",profile.country_code||"Not specified"],["Website",profile.website_url||"Not supplied"],["Relationship state",profile.lifecycle_state],["Your access",profile.access_role]];
  rows.forEach(([label,value])=>{
    const row=partnerNode("div","consent-row");row.append(partnerNode("strong","",label),partnerNode("span","",value));container.appendChild(row);
  });
}
function renderSupplierEvidence(container,items){
  container.replaceChildren();if(!items.length){partnerEmpty(container,"No compliance evidence records have been registered.");return;}
  items.forEach(item=>{
    const card=partnerNode("article","customer-record");
    const top=partnerNode("div","record-top");
    top.append(partnerNode("strong","",item.evidence_type),partnerNode("span","record-state",item.review_state));
    card.append(top,partnerNode("p","record-detail","Issued by: "+(item.issued_by||"Not recorded")));
    card.appendChild(partnerNode("p","record-detail","Expiry: "+(item.expires_at||"No expiry recorded")));
    container.appendChild(card);
  });
}
function renderSupplierRates(container,items){
  container.replaceChildren();if(!items.length){partnerEmpty(container,"No supplier rate cards have been registered.");return;}
  items.forEach(item=>{
    const card=partnerNode("article","customer-record");
    const top=partnerNode("div","record-top");
    top.append(partnerNode("strong","",item.service_code),partnerNode("span","record-state",item.rate_state));
    card.append(top,partnerNode("h4","",item.service_description));
    card.appendChild(partnerNode("p","record-detail",item.currency_code+" "+Number(item.unit_rate).toLocaleString()+" · "+item.rate_basis.replaceAll("_"," ")));
    card.appendChild(partnerNode("p","record-detail","Valid: "+(item.valid_from||"—")+" to "+(item.valid_until||"—")));
    container.appendChild(card);
  });
}
function quoteResponseForm(request,accessRole){
  const form=partnerNode("form","quote-response-form");
  const title=partnerNode("strong","quote-form-title","Submit a quote response");
  form.appendChild(title);
  const availability=partnerNode("select","");availability.name="availability_state";
  [["AVAILABLE","Available"],["LIMITED","Limited availability"],["ON_REQUEST","On request"]].forEach(([value,label])=>{const option=partnerNode("option","",label);option.value=value;availability.appendChild(option)});
  const currency=partnerNode("input","");currency.name="response_currency";currency.value=request.requested_currency;currency.maxLength=3;currency.required=true;
  const validUntil=partnerNode("input","");validUntil.name="valid_until";validUntil.type="datetime-local";
  const serviceCode=partnerNode("input","");serviceCode.name="service_code";serviceCode.placeholder="Service code";serviceCode.required=true;
  const description=partnerNode("input","");description.name="description";description.placeholder="Service description";description.required=true;
  const quantity=partnerNode("input","");quantity.name="quantity";quantity.type="number";quantity.min="1";quantity.max="10000";quantity.value=request.party_size||1;quantity.required=true;
  const unitRate=partnerNode("input","");unitRate.name="unit_rate";unitRate.type="number";unitRate.min="0";unitRate.step="0.01";unitRate.placeholder="Unit rate";unitRate.required=true;
  const cancellation=partnerNode("textarea","");cancellation.name="cancellation_terms";cancellation.placeholder="Cancellation terms";cancellation.rows=2;
  const payment=partnerNode("textarea","");payment.name="payment_terms";payment.placeholder="Payment terms";payment.rows=2;
  const fields=[["Availability",availability],["Response currency",currency],["Quote valid until",validUntil],["Service code",serviceCode],["Description",description],["Quantity",quantity],["Unit rate",unitRate],["Cancellation terms",cancellation],["Payment terms",payment]];
  fields.forEach(([label,control])=>{const wrap=partnerNode("label","",label);wrap.appendChild(control);form.appendChild(wrap)});
  const extras=partnerNode("div","quote-extras");
  const taxLabel=partnerNode("label","","Tax included");const tax=partnerNode("input","");tax.type="checkbox";tax.name="tax_included";taxLabel.appendChild(tax);
  const mandatoryLabel=partnerNode("label","","Mandatory extra");const mandatory=partnerNode("input","");mandatory.type="checkbox";mandatory.name="mandatory_extra";mandatoryLabel.appendChild(mandatory);
  extras.append(taxLabel,mandatoryLabel);form.appendChild(extras);
  const submit=partnerNode("button","action-submit","Submit quote response ↗");submit.type="submit";form.appendChild(submit);
  form.appendChild(partnerNode("p","action-feedback",""));
  if(!["SUPPLIER_ADMIN","SALES","GROUPS","TICKETING","OPERATIONS"].includes(accessRole)){submit.disabled=true;form.appendChild(partnerNode("p","customer-empty","Your supplier access is view-only for quote responses."));}
  form.addEventListener("submit",async event=>{
    event.preventDefault();submit.disabled=true;
    const feedback=form.querySelector(".action-feedback");feedback.textContent="Submitting securely…";
    try{
      const data=Object.fromEntries(new FormData(form).entries());
      const responseCurrency=String(data.response_currency).trim().toUpperCase();
      const validUntilValue=data.valid_until?new Date(data.valid_until).toISOString():null;
      const payload={
        request_id:request.id,availability_state:data.availability_state,response_currency:responseCurrency,
        valid_until:validUntilValue,cancellation_terms:data.cancellation_terms,payment_terms:data.payment_terms,
        lines:[{service_code:data.service_code,description:data.description,quantity:Number(data.quantity),unit_rate:Number(data.unit_rate),currency_code:responseCurrency,tax_included:tax.checked,mandatory_extra:mandatory.checked}]
      };
      await partnerApi("/api/v1/supplier/quote-responses",{method:"POST",body:payload});
      feedback.textContent="Response submitted. ALLSPORT will review it.";submit.textContent="Submitted";submit.disabled=true;
    }catch(error){
      feedback.textContent=error.status===403?"This supplier contact is not authorised to submit a quote.":"Response not submitted ("+error.code+").";
      feedback.classList.add("error");submit.disabled=false;
    }
  });
  return form;
}
function renderSupplierRequests(container,items,accessRole){
  container.replaceChildren();if(!items.length){partnerEmpty(container,"No open quote requests are assigned to this supplier.");return;}
  items.forEach(request=>{
    const card=partnerNode("article","customer-record");
    const top=partnerNode("div","record-top");
    top.append(partnerNode("strong","",request.request_reference),partnerNode("span","record-state",request.request_state));
    card.append(top,partnerNode("h4","",request.service_scope));
    const dates=[request.travel_start,request.travel_end].filter(Boolean).join(" to ");
    card.appendChild(partnerNode("p","record-detail",[dates,request.party_size?request.party_size+" travellers":null,request.requested_currency].filter(Boolean).join(" · ")));
    if(request.response_deadline)card.appendChild(partnerNode("p","record-detail","Response deadline: "+request.response_deadline));
    if(request.non_sensitive_requirements&&Object.keys(request.non_sensitive_requirements).length)card.appendChild(partnerNode("p","record-detail",JSON.stringify(request.non_sensitive_requirements)));
    card.appendChild(quoteResponseForm(request,accessRole));container.appendChild(card);
  });
}
async function loadPartnerWorkspace(){
  try{
    const [profile,evidence,rates,requests]=await Promise.all([
      partnerApi("/api/v1/supplier/profile"),partnerApi("/api/v1/supplier/evidence"),
      partnerApi("/api/v1/supplier/rates"),partnerApi("/api/v1/supplier/quote-requests")
    ]);
    const gate=document.querySelector("#partner-preview-gate"),live=document.querySelector("#supplier-live-workspace");
    if(!gate||!live)return;
    const supplier=profile.supplier;
    document.querySelector("#supplier-name").textContent=supplier.trading_name||supplier.legal_name;
    document.querySelector("#supplier-contact").textContent=supplier.contact_name+" · "+supplier.contact_email;
    document.querySelector("#supplier-role").textContent=supplier.access_role;
    document.querySelector("#supplier-request-count").textContent=(requests.items||[]).length;
    document.querySelector("#supplier-rate-count").textContent=(rates.items||[]).length;
    document.querySelector("#supplier-evidence-count").textContent=(evidence.items||[]).length;
    renderSupplierProfile(supplier);
    renderSupplierEvidence(document.querySelector("#supplier-evidence"),evidence.items||[]);
    renderSupplierRates(document.querySelector("#supplier-rates"),rates.items||[]);
    renderSupplierRequests(document.querySelector("#supplier-requests"),requests.items||[],supplier.access_role);
    gate.hidden=true;live.hidden=false;
  }catch(error){
    const message=document.querySelector("#partner-preview-gate .access-card p");
    if(message&&error.status===403)message.textContent="Your FORTRESS session is not linked to an active, approved ALLSPORT supplier contact. Supplier access must be granted by an ALLSPORT owner.";
  }
}
loadPartnerWorkspace();
