const API = "https://api.ikhokha.com/public-api/v1/api/payment";
const json = (data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const clean=(v,n=180)=>typeof v==="string"?v.trim().slice(0,n):"";
const uid=()=> "ikl_"+crypto.randomUUID().replaceAll("-","");
const now=()=>new Date().toISOString();
const escapePayload=s=>s.replaceAll("\\","\\\\").replaceAll('"','\\"').replaceAll("'","\\'").replaceAll("\u0000","\\0");
async function hmac(payload,secret){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret.trim()),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(payload));return [...new Uint8Array(sig)].map(x=>x.toString(16).padStart(2,"0")).join("");}
async function signedHeaders(path,body,env){return {"content-type":"application/json","accept":"application/json","IK-APPID":env.IKHOKHA_APP_ID,"IK-SIGN":await hmac(escapePayload(path+body),env.IKHOKHA_APP_SECRET)};}
async function readJson(req){try{return await req.json();}catch{return null;}}
export async function handleIklRoute(req,url,env){
 const path=url.pathname;
 if(path==="/api/ikhokha/callback"&&req.method==="POST"){
  if(!env.IKHOKHA_APP_ID||!env.IKHOKHA_APP_SECRET)return json({error:"Payment callback is not configured"},503);
  const raw=await req.text();let event;try{event=JSON.parse(raw);}catch{return json({error:"Invalid callback JSON"},400);}
  const appid=req.headers.get("ik-appid")||"",signature=(req.headers.get("ik-sign")||"").toLowerCase();
  delete event.text;const expected=await hmac(escapePayload(url.pathname+JSON.stringify(event)),env.IKHOKHA_APP_SECRET);
  let signatureDiff=signature.length^expected.length;for(let i=0;i<Math.max(signature.length,expected.length);i++)signatureDiff|=(signature.charCodeAt(i)||0)^(expected.charCodeAt(i)||0);if(appid!==env.IKHOKHA_APP_ID||!signature||signatureDiff!==0)return json({error:"Invalid iKhokha callback signature"},403);
  const link=await env.DB.prepare("SELECT * FROM dm_payment_links WHERE external_transaction_id=? AND paylink_id=?").bind(clean(event.externalTransactionID,120),clean(event.paylinkID,120)).first();
  if(!link)return json({error:"Unknown payment link"},404);
  if(event.responseCode!=="00"||!["SUCCESS","FAILURE"].includes(event.status))return json({error:"Invalid payment result"},400);
  const next=event.status==="SUCCESS"?"PAYMENT_REPORTED":"FAILED";
  if(link.status==="PAID"||link.status==="PAYMENT_REPORTED")return json({received:true,status:link.status});
  await env.DB.prepare("UPDATE dm_payment_links SET status=?,callback_received_at=?,callback_payload_json=? WHERE id=?").bind(next,now(),JSON.stringify({status:event.status,responseCode:event.responseCode,paylinkID:event.paylinkID,externalTransactionID:event.externalTransactionID}),link.id).run();
  await env.DB.prepare("INSERT INTO dm_audit_events(id,actor,action,entity_type,entity_id,details_json,occurred_at) VALUES(?,?,?,?,?,?,?)").bind(uid(),"IKHOKHA_WEBHOOK","PAYMENT_"+next,"payment_link",link.id,JSON.stringify({paylink_id:link.paylink_id,external_transaction_id:link.external_transaction_id}),now()).run();
  return json({received:true,status:next});
 }
 if(!path.startsWith("/api/admin/payment-links"))return null;
 const admin=(req.headers.get("x-dealmaker-admin-key")||"");
 if(!env.DEALMAKER_ADMIN_KEY||admin!==env.DEALMAKER_ADMIN_KEY)return json({error:"Owner authorisation required"},401);
 const verifyMatch=path.match(/^\/api\/admin\/payment-links\/([^/]+)\/verify$/);
 if(verifyMatch&&req.method==="POST"){
  if(!env.IKHOKHA_APP_ID||!env.IKHOKHA_APP_SECRET)return json({error:"iKhokha API credentials are not configured"},503);
  const link=await env.DB.prepare("SELECT * FROM dm_payment_links WHERE id=?").bind(clean(verifyMatch[1],100)).first();
  if(!link||!link.paylink_id)return json({error:"Payment link not found or not created"},404);
  if(link.status!=="PAYMENT_REPORTED")return json({error:"A signed successful callback is required before provider verification"},409);
  const statusPath="/public-api/v1/api/getStatus/"+encodeURIComponent(link.paylink_id);
  try{
   const response=await fetch("https://api.ikhokha.com"+statusPath,{method:"GET",headers:await signedHeaders(statusPath,"",env),redirect:"error"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)return json({error:"iKhokha status lookup failed",detail:clean(data.message,180)},502);
   const matched=data.paylinkID===link.paylink_id&&data.status==="PAID"&&Number(data.amount)===link.amount_zar*100;
   if(!matched){const providerStatus=data.status==="PAID"?"MISMATCH":clean(data.status,40)||"UNKNOWN";await env.DB.prepare("UPDATE dm_payment_links SET provider_status=?,provider_amount_cents=?,provider_verified_at=? WHERE id=?").bind(providerStatus,Number.isSafeInteger(Number(data.amount))?Number(data.amount):null,now(),link.id).run();return json({verified:false,status:providerStatus,provider_reported_status:clean(data.status,40)||"UNKNOWN",amount_cents:data.amount??null,message:"iKhokha status or amount does not match this request; do not mark the invoice paid"},409);}
   await env.DB.prepare("UPDATE dm_payment_links SET provider_status='PAID',provider_amount_cents=?,provider_verified_at=? WHERE id=?").bind(Number(data.amount),now(),link.id).run();
   await env.DB.prepare("INSERT INTO dm_audit_events(id,actor,action,entity_type,entity_id,details_json,occurred_at) VALUES(?,?,?,?,?,?,?)").bind(uid(),"OWNER","IKHOKHA_PROVIDER_STATUS_VERIFIED","payment_link",link.id,JSON.stringify({paylink_id:link.paylink_id,amount_cents:Number(data.amount),status:data.status}),now()).run();
   return json({verified:true,status:"PAID",amount_zar:link.amount_zar,paylink_id:link.paylink_id,message:"Provider status and exact amount verified. Owner must still confirm cleared merchant settlement before invoice reconciliation."});
  }catch(e){return json({error:"iKhokha status lookup failed",detail:clean(e?.message||"",180)},502);}
 }
 if(path==="/api/admin/payment-links"&&req.method==="GET"){
  const r=await env.DB.prepare("SELECT id,invoice_id,reference,description,amount_zar,currency,external_transaction_id,paylink_id,paylink_url,status,created_at,callback_received_at,provider_status,provider_amount_cents,provider_verified_at FROM dm_payment_links ORDER BY created_at DESC LIMIT 200").all();
  return json({payment_links:r.results||[]});
 }
 if(path==="/api/admin/payment-links"&&req.method==="POST"){
  if(!env.IKHOKHA_APP_ID||!env.IKHOKHA_APP_SECRET||!env.DEALMAKER_PUBLIC_URL)return json({error:"Configure IKHOKHA_APP_ID, IKHOKHA_APP_SECRET and DEALMAKER_PUBLIC_URL as protected Worker secrets/vars first"},503);
  const b=await readJson(req);if(!b)return json({error:"Invalid JSON"},400);
  const amount=Number(b.amount_zar);if(!Number.isSafeInteger(amount)||amount<1||amount>100000000)return json({error:"amount_zar must be a whole positive ZAR amount"},400);
  const reference=clean(b.reference,80),description=clean(b.description,180),purpose=clean(b.purpose,50)||"ITEM_PAYMENT";
  if(!reference||!description)return json({error:"A unique item/deal reference and description are required"},400);
  let invoice=null;
  if(b.invoice_id){invoice=await env.DB.prepare("SELECT * FROM dm_invoices WHERE id=?").bind(clean(b.invoice_id,100)).first();if(!invoice)return json({error:"Invoice not found"},404);if(invoice.status==="PAID"||invoice.status==="VOID"||invoice.amount_zar!==amount)return json({error:"Invoice is already paid/void or amount does not match exactly"},409);}
  const id=uid(),external="IZD-"+crypto.randomUUID().replaceAll("-","").toUpperCase(),base=env.DEALMAKER_PUBLIC_URL.replace(/\/$/,""),callback=base+"/api/ikhokha/callback";
  const bodyObj={entityID:env.IKHOKHA_ENTITY_ID||env.IKHOKHA_APP_ID,externalEntityID:clean(b.customer_reference,100)||"IZAKHONO",amount:amount*100,currency:"ZAR",requesterUrl:base,description,paymentReference:reference,mode:env.IKHOKHA_MODE==="test"?"test":"live",externalTransactionID:external,urls:{callbackUrl:callback,successPageUrl:base+"/payment/success",failurePageUrl:base+"/payment/failure",cancelUrl:base+"/payment/cancel"}};
  const body=JSON.stringify(bodyObj),at=now();
  await env.DB.prepare("INSERT INTO dm_payment_links(id,invoice_id,reference,purpose,description,amount_zar,currency,external_transaction_id,status,created_at) VALUES(?,?,?,?,?,?,'ZAR',?,'REQUESTING',?)").bind(id,invoice?.id||null,reference,purpose,description,amount,external,at).run();
  try{
   const response=await fetch(API,{method:"POST",headers:await signedHeaders(new URL(API).pathname,body,env),body,redirect:"error"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.responseCode!=="00"||!data.paylinkUrl||!data.paylinkID)throw new Error(clean(data.message,200)||"iKhokha did not return a valid payment link");
   const linkUrl=new URL(data.paylinkUrl);if(linkUrl.protocol!=="https:"||!["securepay.ikhokha.com","securepay.ikhokha.red"].includes(linkUrl.hostname))throw new Error("Unexpected payment URL host; link not saved");
   await env.DB.prepare("UPDATE dm_payment_links SET paylink_id=?,paylink_url=?,status='LINK_CREATED' WHERE id=?").bind(data.paylinkID,linkUrl.href,id).run();
   await env.DB.prepare("INSERT INTO dm_audit_events(id,actor,action,entity_type,entity_id,details_json,occurred_at) VALUES(?,?,?,?,?,?,?)").bind(uid(),"OWNER","IKHOKHA_PAYMENT_LINK_CREATED","payment_link",id,JSON.stringify({amount_zar:amount,reference,purpose,invoice_id:invoice?.id||null,paylink_id:data.paylinkID}),now()).run();
   return json({payment_request_id:id,reference,amount_zar:amount,currency:"ZAR",paylink_id:data.paylinkID,external_transaction_id:external,payment_url:linkUrl.href,status:"LINK_CREATED",message:"Share this unique link. Payment remains unconfirmed until callback validation and merchant settlement reconciliation."},201);
  }catch(e){
   await env.DB.prepare("UPDATE dm_payment_links SET status='ERROR',error_message=? WHERE id=?").bind(clean(e?.message||"Payment link creation failed",250),id).run();
   return json({error:"iKhokha link creation failed",payment_request_id:id,detail:clean(e?.message||"",250)},502);
  }
 }
 return json({error:"Payment link route not found"},404);
}
