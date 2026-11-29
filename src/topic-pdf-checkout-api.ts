import { resolveCustomerSession } from './customer-auth';
import { getTopicPdfSessionToken } from './topic-pdf-customer-auth-api';
import { resolveTopicPdfPrice, TOPIC_PDF_LIST_PRICES } from './topic-pdf-pricing';

interface Stmt { bind(...values: unknown[]): Stmt; first<T=any>(): Promise<T|null>; all<T=any>(): Promise<{results?:T[]}>; run(): Promise<unknown>; }
interface CheckoutEnv {
  DB: { prepare(sql:string): Stmt };
  TOPIC_PDF_CHECKOUT_ENABLED?: string;
  TOPIC_PDF_BILLING_COUNTRY_VERIFY_URL?: string;
  TOPIC_PDF_BILLING_COUNTRY_VERIFY_KEY?: string;
  IZAKHONO_PAY_URL?: string;
  IZAKHONO_PAY_API_KEY?: string;
  IZAKHONO_PAY_APP_SLUG?: string;
  TOPIC_PDF_PUBLIC_BASE_URL?: string;
}
function json(data:unknown,status=200):Response { return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}}); }
function id(prefix:string):string { return prefix+crypto.randomUUID().replaceAll('-',''); }
function httpsUrl(value:string):URL { const u=new URL(value); if(u.protocol!=='https:'||u.username||u.password) throw new Error('HTTPS_URL_REQUIRED'); return u; }
async function verifyBillingCountry(env:CheckoutEnv,customer:any,body:any):Promise<{country:string;verificationId:string}|null> {
  if(!env.TOPIC_PDF_BILLING_COUNTRY_VERIFY_URL||!env.TOPIC_PDF_BILLING_COUNTRY_VERIFY_KEY) return null;
  let endpoint:URL; try { endpoint=httpsUrl(env.TOPIC_PDF_BILLING_COUNTRY_VERIFY_URL); } catch { return null; }
  const country=String(body?.billingCountry||'').trim().toUpperCase();
  if(!/^[A-Z]{2}$/.test(country)) return null;
  const r=await fetch(endpoint.toString(),{method:'POST',headers:{'content-type':'application/json','authorization':'Bearer '+env.TOPIC_PDF_BILLING_COUNTRY_VERIFY_KEY},body:JSON.stringify({customer_id:customer.id,email:customer.email,billing_country:country,billing_postal_code:String(body?.billingPostalCode||'').trim().slice(0,24)}),redirect:'error',signal:AbortSignal.timeout(10000)}).catch(()=>null);
  if(!r?.ok) return null;
  const result:any=await r.json().catch(()=>null);
  if(result?.ok!==true||result?.verified!==true||String(result.country_code||'').toUpperCase()!==country||typeof result.verification_id!=='string'||result.verification_id.length<8||result.verification_id.length>160) return null;
  return {country,verificationId:result.verification_id};
}
async function createIntent(env:CheckoutEnv,input:{orderId:string;amountMinor:number;currency:string;email:string;idempotencyKey:string;returnUrl:string;cancelUrl:string}):Promise<any> {
  const base=httpsUrl(String(env.IZAKHONO_PAY_URL||''));
  const slug=String(env.IZAKHONO_PAY_APP_SLUG||'');
  if(!/^[a-z0-9][a-z0-9_-]{0,59}$/.test(slug)||!env.IZAKHONO_PAY_API_KEY) throw new Error('IZAKHONO_PAY_NOT_CONFIGURED');
  if(input.currency!=='ZAR') throw new Error('PAYMENT_CURRENCY_NOT_SUPPORTED');
  const response=await fetch(new URL('/api/v1/intents',base.origin),{method:'POST',headers:{accept:'application/json','content-type':'application/json','x-izakhono-app':slug,'x-izakhono-key':env.IZAKHONO_PAY_API_KEY,'idempotency-key':input.idempotencyKey},body:JSON.stringify({amount_minor:input.amountMinor,currency:input.currency,email:input.email,description:'Topic PDF order '+input.orderId,provider:'smart',metadata:{order_id:input.orderId},return_url:input.returnUrl,cancel_url:input.cancelUrl}),redirect:'error',signal:AbortSignal.timeout(15000)});
  const data:any=await response.json().catch(()=>null), intent=data?.intent;
  if(!response.ok||data?.ok!==true||!intent||intent.app_slug!==slug||Number(intent.amount_minor)!==input.amountMinor||String(intent.currency).toUpperCase()!==input.currency||typeof intent.id!=='string'||!intent.id||typeof intent.reference!=='string'||!intent.reference||intent.routed_provider!=='ikhokha'||!['requires_action','paid'].includes(intent.status)) throw new Error('IZAKHONO_PAY_INTENT_MISMATCH');
  if(intent.status==='requires_action') { let checkout:URL; try { checkout=httpsUrl(String(intent.checkout_url||'')); } catch { throw new Error('IZAKHONO_PAY_CHECKOUT_URL_INVALID'); } if(!(checkout.hostname==='ikhokha.red'||checkout.hostname.endsWith('.ikhokha.red')||checkout.hostname==='ikhokha.com'||checkout.hostname.endsWith('.ikhokha.com'))) throw new Error('IZAKHONO_PAY_CHECKOUT_HOST_INVALID'); }
  return {intent,slug};
}
async function verifyIntent(env:CheckoutEnv,order:any):Promise<any|null> {
  const base=httpsUrl(String(env.IZAKHONO_PAY_URL||''));
  const r=await fetch(new URL('/api/v1/intents/'+encodeURIComponent(order.intent_id),base.origin),{headers:{accept:'application/json','x-izakhono-app':order.merchant_slug,'x-izakhono-key':String(env.IZAKHONO_PAY_API_KEY||'')},redirect:'error',signal:AbortSignal.timeout(12000)}).catch(()=>null);
  if(!r?.ok) return null;
  const data:any=await r.json().catch(()=>null), i=data?.intent;
  if(data?.ok!==true||!i||i.id!==order.intent_id||i.app_slug!==order.merchant_slug||!i.reference||Number(i.amount_minor)!==Number(order.amount_minor)||String(i.currency).toUpperCase()!==String(order.currency).toUpperCase()||i.status!=='paid'||i.routed_provider!=='ikhokha'||typeof i.provider_reference!=='string'||!i.provider_reference.trim()||!i.paid_at||!Number.isFinite(Date.parse(i.paid_at))) return null;
  return {providerReference:i.provider_reference.trim(),paidAt:new Date(i.paid_at).toISOString()};
}
async function verifyAndGrant(env:CheckoutEnv,order:any,customerId:string):Promise<boolean> {
  if(order.customer_id!==customerId||!order.intent_id||order.status==='cancelled'||order.status==='failed') return false;
  if(order.status==='paid') return true;
  const paid=await verifyIntent(env,order);
  if(!paid) return false;
  const now=new Date().toISOString();
  const paymentReference='ikhokha:'+paid.providerReference;
  await env.DB.prepare("INSERT OR IGNORE INTO topic_pdf_customer_entitlements(id,customer_id,publication_id,payment_provider,payment_reference,status,purchased_at) SELECT ?,?,?, 'ikhokha',?,'active',? WHERE EXISTS (SELECT 1 FROM topic_pdf_publications WHERE id=? AND status='published' AND sale_storage_key IS NOT NULL)").bind(id('tpdfent_'),order.customer_id,order.publication_id,paymentReference,paid.paidAt,order.publication_id).run();
  const entitlement=await env.DB.prepare("SELECT id FROM topic_pdf_customer_entitlements WHERE customer_id=? AND publication_id=? AND payment_reference=? AND status='active' LIMIT 1").bind(order.customer_id,order.publication_id,paymentReference).first();
  if(!entitlement) return false;
  await env.DB.prepare("UPDATE topic_pdf_checkout_orders SET status='paid',payment_reference=?,payment_provider='ikhokha',paid_at=?,updated_at=? WHERE id=? AND status IN ('creating','requires_action','paid')").bind(paymentReference,paid.paidAt,now,order.id).run();
  return true;
}
export async function topicPdfCheckoutRoute(req:Request,env:CheckoutEnv,url:URL):Promise<Response|null> {
  const catalogue=url.pathname==='/api/topic-pdfs/catalogue';
  const create=url.pathname==='/api/topic-pdfs/checkout';
  const verify=url.pathname==='/api/topic-pdfs/checkout/verify';
  if(catalogue&&req.method==='GET') {
    try {
      const result=await env.DB.prepare("SELECT slug,title,language,version,published_at FROM topic_pdf_publications WHERE status='published' AND sale_storage_key IS NOT NULL ORDER BY title COLLATE NOCASE LIMIT 200").all<any>();
      const items=Array.isArray(result?.results)?result.results:[];
      return json({ok:true,items,prices:{southAfrica:TOPIC_PDF_LIST_PRICES.southAfrica,international:TOPIC_PDF_LIST_PRICES.international}},200);
    } catch {
      return json({ok:false,error:'The product catalogue is temporarily unavailable.'},503);
    }
  }
  if(catalogue) return json({ok:false,error:'Method not allowed.'},405);
  if(!create&&!verify) return null;
  if(req.method!=='POST') return json({ok:false,error:'Method not allowed.'},405);
  if(req.headers.get('origin')&&req.headers.get('origin')!==url.origin) return json({ok:false,error:'Cross-origin request rejected.'},403);
  if(env.TOPIC_PDF_CHECKOUT_ENABLED!=='true') return json({ok:false,error:'Checkout is not enabled.'},503);
  const token=getTopicPdfSessionToken(req); if(!token) return json({ok:false,error:'Customer session required.'},401);
  const customer=await resolveCustomerSession(env.DB as any,token); if(!customer) return json({ok:false,error:'Customer session invalid or expired.'},401);
  let body:any; try { const raw=await req.text(); if(raw.length>6000) return json({ok:false,error:'Request too large.'},413); body=JSON.parse(raw); } catch { return json({ok:false,error:'Valid JSON required.'},400); }
  if(verify) {
    const orderId=String(body?.orderId||''); if(!/^tpdford_[a-f0-9]{32}$/.test(orderId)) return json({ok:false,error:'Invalid order.'},400);
    const order=await env.DB.prepare('SELECT * FROM topic_pdf_checkout_orders WHERE id=? AND customer_id=? LIMIT 1').bind(orderId,customer.id).first<any>();
    if(!order) return json({ok:false,error:'Order not found.'},404);
    const paid=await verifyAndGrant(env,order,customer.id);
    return json({ok:paid,paid,libraryUrl:paid?'/topic-guides/#library':null},paid?200:202);
  }
  const slug=String(body?.publicationSlug||''); if(!/^[a-z0-9-]{8,120}$/.test(slug)) return json({ok:false,error:'Invalid publication.'},400);
  const idempotencyKey=(req.headers.get('idempotency-key')||'').trim(); if(!/^[A-Za-z0-9._:-]{8,120}$/.test(idempotencyKey)) return json({ok:false,error:'A valid Idempotency-Key header is required.'},400);
  const billing=await verifyBillingCountry(env,customer,body); if(!billing) return json({ok:false,error:'Billing country could not be independently verified. Checkout is unavailable.'},503);
  let price; try { price=resolveTopicPdfPrice({verifiedBillingCountry:billing.country,usdCollectionEnabled:false}); } catch(e) { return json({ok:false,error:e instanceof Error?e.message:'Pricing unavailable.'},503); }
  if(price.currency!=='ZAR') return json({ok:false,error:'This payment route does not support the required currency.'},503);
  const publication=await env.DB.prepare("SELECT id,title FROM topic_pdf_publications WHERE slug=? AND status='published' AND sale_storage_key IS NOT NULL LIMIT 1").bind(slug).first<any>();
  if(!publication) return json({ok:false,error:'This guide is not currently available for purchase.'},404);
  const owned=await env.DB.prepare("SELECT id FROM topic_pdf_customer_entitlements WHERE customer_id=? AND publication_id=? AND status='active' LIMIT 1").bind(customer.id,publication.id).first();
  if(owned) return json({ok:true,alreadyOwned:true,libraryUrl:'/topic-guides/#library'});
  const previous=await env.DB.prepare('SELECT id,status,checkout_url,amount_minor,currency FROM topic_pdf_checkout_orders WHERE customer_id=? AND idempotency_key=? LIMIT 1').bind(customer.id,idempotencyKey).first<any>();
  if(previous) return json({ok:true,duplicate:true,paid:previous.status==='paid',orderId:previous.id,checkoutUrl:previous.checkout_url||null,amountMinor:previous.amount_minor,currency:previous.currency},previous.status==='paid'?200:201);
  const pending=await env.DB.prepare("SELECT id,status,checkout_url,amount_minor,currency FROM topic_pdf_checkout_orders WHERE customer_id=? AND publication_id=? AND status IN ('creating','requires_action') ORDER BY created_at DESC LIMIT 1").bind(customer.id,publication.id).first<any>();
  if(pending) return json({ok:true,existingOrder:true,paid:false,orderId:pending.id,checkoutUrl:pending.checkout_url||null,amountMinor:pending.amount_minor,currency:pending.currency},201);
  const orderId=id('tpdford_'), now=new Date().toISOString(), merchantSlug=String(env.IZAKHONO_PAY_APP_SLUG||'');
  if(!/^[a-z0-9][a-z0-9_-]{0,59}$/.test(merchantSlug)||!env.IZAKHONO_PAY_URL||!env.IZAKHONO_PAY_API_KEY) return json({ok:false,error:'IZAKHONO PAY is not configured.'},503);
  if(!env.TOPIC_PDF_PUBLIC_BASE_URL) return json({ok:false,error:'Storefront return URL is not configured.'},503);
  let base:URL; try { base=httpsUrl(env.TOPIC_PDF_PUBLIC_BASE_URL); } catch { return json({ok:false,error:'Storefront URL configuration is invalid.'},503); }
  try {
    await env.DB.prepare("INSERT INTO topic_pdf_checkout_orders(id,customer_id,publication_id,market,billing_country,billing_verification_id,amount_minor,currency,merchant_slug,idempotency_key,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,'creating',?,?)").bind(orderId,customer.id,publication.id,price.market,billing.country,billing.verificationId,price.amountMinor,price.currency,merchantSlug,idempotencyKey,now,now).run();
  } catch {
    // A partial unique index arbitrates concurrent checkout attempts for the same
    // customer/product. Return the winning order rather than creating a second charge.
    const raced=await env.DB.prepare("SELECT id,status,checkout_url,amount_minor,currency FROM topic_pdf_checkout_orders WHERE customer_id=? AND publication_id=? AND status IN ('creating','requires_action') ORDER BY created_at DESC LIMIT 1").bind(customer.id,publication.id).first<any>();
    if(raced) return json({ok:true,existingOrder:true,paid:false,orderId:raced.id,checkoutUrl:raced.checkout_url||null,amountMinor:raced.amount_minor,currency:raced.currency},raced.checkout_url?201:202);
    return json({ok:false,error:'A secure order could not be reserved. Please retry.'},503);
  }
  try {
    const created=await createIntent(env,{orderId,amountMinor:price.amountMinor,currency:price.currency,email:customer.email,idempotencyKey:orderId,returnUrl:new URL('/topic-guides/?payment=return&order='+encodeURIComponent(orderId),base).toString(),cancelUrl:new URL('/topic-guides/?payment=cancel&order='+encodeURIComponent(orderId),base).toString()});
    if(created.intent.routed_provider!=='ikhokha') throw new Error('PAYMENT_PROVIDER_NOT_IKHOKHA');
    await env.DB.prepare("UPDATE topic_pdf_checkout_orders SET intent_id=?,checkout_url=?,status=?,updated_at=? WHERE id=? AND status='creating'").bind(created.intent.id,created.intent.checkout_url||null,'requires_action',new Date().toISOString(),orderId).run();
    const order=await env.DB.prepare('SELECT * FROM topic_pdf_checkout_orders WHERE id=?').bind(orderId).first<any>();
    if(created.intent.status==='paid') { const paid=await verifyAndGrant(env,order,customer.id); if(paid) return json({ok:true,paid:true,orderId,libraryUrl:'/topic-guides/#library'}); }
    return json({ok:true,paid:false,orderId,checkoutUrl:created.intent.checkout_url,amountMinor:price.amountMinor,currency:price.currency},201);
  } catch(e) {
    await env.DB.prepare("UPDATE topic_pdf_checkout_orders SET status='failed',updated_at=? WHERE id=? AND status='creating'").bind(new Date().toISOString(),orderId).run();
    return json({ok:false,error:'Secure checkout could not be created. No entitlement was granted.'},503);
  }
}
