/**
 * IZAKHONO MAIL API — provider-neutral application gateway.
 * A production MailStore may expose acceptAndEnqueue(), atomically persisting
 * the message/event/idempotency claim and publishing the durable PGMQ job.
 */
import { createHash, randomUUID } from "node:crypto";
const MAX_IDEMPOTENCY_KEY=255; const MAX_RECIPIENTS=100;
export class MailApi {
  constructor({runtime,authorize=defaultAuthorize,idempotency=new MemoryIdempotencyStore(),store=null,outbox=null,renderer=null,clock=()=>new Date().toISOString(),idFactory=()=>randomUUID()}={}) { if(!runtime) throw new Error("runtime is required"); this.runtime=runtime; this.authorize=authorize; this.store=store; this.idempotency=store||idempotency; this.outbox=outbox; this.renderer=renderer; this.clock=clock; this.idFactory=idFactory; }
  async handle(request) {
    const method=String(request?.method||"GET").toUpperCase(); const url=new URL(request?.url||"http://izakhono.local/api/mail/health");
    if(method==="GET"&&url.pathname==="/api/mail/health") return json(200,{ok:true,service:"izakhono-mail",health:this.runtime.health()});
    const statusMatch = method === "GET" ? url.pathname.match(/^\/api\/mail\/messages\/([^/]+)\/status$/) : null;
    if (statusMatch) {
      const auth = await this.authorize(request);
      if (!auth?.allowed) return json(401, { error: "unauthorized" });
      if (!hasScope(auth.scopes, "mail:read")) return json(403, { error: "forbidden", required_scope: "mail:read" });
      if (typeof this.store?.getMessage !== "function" || typeof this.store?.listEvents !== "function") {
        return json(503, { error: "durable_status_store_unavailable" });
      }
      let messageId;
      try { messageId = decodeURIComponent(statusMatch[1]); } catch { return json(400, { error: "invalid_message_id" }); }
      const message = await this.store.getMessage(messageId, { tenantId: auth.tenantId });
      if (!message || message.app_id !== auth.appId) return json(404, { error: "message_not_found" });
      const events = await this.store.listEvents(messageId, { tenantId: auth.tenantId });
      if (!events) return json(404, { error: "message_not_found" });
      const types = events.map(event => event.type);
      // Once SMTP acceptance is durably recorded, a later worker bookkeeping
      // failure must not cause the learner's already-sent code to be rotated.
      const smtpAccepted = types.includes("mail.accepted") || types.includes("mail.delivered") ||
        message.status === "accepted" || message.status === "delivered";
      const status = smtpAccepted ? "accepted"
        : types.includes("mail.bounced") || message.status === "bounced" ? "bounced"
        : types.includes("mail.failed") || types.includes("mail.rejected") ||
          message.status === "failed" || message.status === "rejected" ? "failed"
        : "queued";
      return json(200, {
        message_id: messageId,
        status,
        events: events.map(event => ({ type: event.type, occurred_at: event.occurred_at })),
      });
    }
    if(method!=="POST"||url.pathname!=="/api/mail/send") return json(404,{error:"not_found"});
    const auth=await this.authorize(request); if(!auth?.allowed) return json(401,{error:"unauthorized"});
    const key=getHeader(request.headers,"idempotency-key"); if(!key||key.length>MAX_IDEMPOTENCY_KEY||!/^[\x20-\x7E]+$/.test(key)) return json(400,{error:"invalid_idempotency_key"});
    let body; try{body=await readJson(request);}catch{return json(400,{error:"invalid_json"});}
    const scope=`${auth.tenantId||"default"}:${auth.appId||"unknown"}`; const fingerprint=fingerprintRequest(body); const existing=await this.idempotency.get(scope,key);
    if(existing){if(existing.fingerprint!==fingerprint)return json(409,{error:"idempotency_mismatch"}); return json(existing.statusCode||202,{...existing.response,idempotent_replay:true});}
    const permission=body?.kind==="marketing"?"mail:marketing":"mail:transactional"; if(!hasScope(auth.scopes,permission)) return json(403,{error:"forbidden",required_scope:permission});
    const validation=validateEnvelope(body); if(!validation.ok)return json(422,{error:"invalid_request",details:validation.errors});
    let envelope={...body}; if(body.template){if(!this.renderer)return json(503,{error:"renderer_unavailable"}); try{envelope={...envelope,...(await this.renderer.render(body.template,body.data||{},{auth}))};}catch(error){return json(422,{error:"render_failed",message:String(error?.message||error)});}}
    const messageId=this.idFactory(); const eventId=this.idFactory(); const acceptedAt=this.clock(); const tenantId=auth.tenantId||"default"; const appId=auth.appId||"unknown";
    const response={message_id:messageId,event_id:eventId,status:"queued",accepted_at:acceptedAt};
    const message={message_id:messageId,tenant_id:tenantId,app_id:appId,status:"queued",envelope,metadata:{kind:body.kind||"transactional",idempotency_scope:scope,idempotency_key:key},created_at:acceptedAt,updated_at:acceptedAt};
    const event={id:eventId,message_id:messageId,tenant_id:tenantId,type:"mail.queued",data:{app_id:appId},occurred_at:acceptedAt};
    const job={message_id:messageId,event_id:eventId,tenant_id:tenantId,app_id:appId,kind:body.kind||"transactional",envelope,accepted_at:acceptedAt};
    const idempotencyRecord={fingerprint,statusCode:202,response,tenant_id:tenantId,created_at:acceptedAt};
    const atomicAcceptance=typeof this.store?.acceptAndEnqueue==="function";
    try{
      if(atomicAcceptance){
        const accepted=await this.store.acceptAndEnqueue({scope,key,message,event,job,idempotency:idempotencyRecord});
        if(!accepted.inserted){if(accepted.fingerprint!==fingerprint)return json(409,{error:"idempotency_mismatch"}); return json(202,{...accepted.response,idempotent_replay:true});}
      } else {
        if(this.store){await this.store.putMessage(message); await this.store.appendEvent(event);}
        await this.idempotency.put(scope,key,idempotencyRecord);
        if(this.outbox) await this.outbox.enqueue(job); else this.runtime.queue.enqueue({id:messageId,eventId,tenantId,appId,kind:job.kind,envelope,acceptedAt});
      }
    }catch(error){
      // Atomic acceptance commits the durable idempotency claim in the same
      // transaction as the message/event/PGMQ enqueue. If the response is
      // lost after commit, deleting the claim would make a retry duplicate.
      if(!atomicAcceptance) await this.idempotency.delete(scope,key).catch(()=>{});
      if(this.store&&!atomicAcceptance){try{await this.store.putMessage({...message,status:"failed",metadata:{error:String(error?.message||error)},updated_at:this.clock()}); await this.store.appendEvent({id:this.idFactory(),message_id:messageId,tenant_id:tenantId,type:"mail.failed",data:{stage:"accept",error:String(error?.message||error)},occurred_at:this.clock()});}catch{}}
      return json(503,{error:"queue_unavailable",message:String(error?.message||error)});
    }
    return json(202,response);
  }
}
export class MemoryIdempotencyStore{constructor(){this.store=new Map();} async get(scope,key){return this.store.get(`${scope}:${key}`)||null;} async put(scope,key,value){this.store.set(`${scope}:${key}`,value);} async delete(scope,key){this.store.delete(`${scope}:${key}`);}}
function validateEnvelope(body){const errors=[];if(!body||typeof body!=="object"||Array.isArray(body))errors.push("body must be an object");if(!body?.from)errors.push("from is required");if(!body?.to)errors.push("to is required");if(!body?.subject)errors.push("subject is required");if(!body?.template&&!body?.html&&!body?.text)errors.push("template, html or text is required");const recipients=normalizeRecipients(body?.to);if(!recipients.length)errors.push("to must contain at least one recipient");if(recipients.length>MAX_RECIPIENTS)errors.push(`to may contain at most ${MAX_RECIPIENTS} recipients`);return{ok:errors.length===0,errors};}
function normalizeRecipients(value){return Array.isArray(value)?value.filter(Boolean):value?[value]:[];} function fingerprintRequest(body){return createHash("sha256").update(stableStringify(body)).digest("hex");} function stableStringify(value){if(Array.isArray(value))return`[${value.map(stableStringify).join(",")}]`;if(value&&typeof value==="object"){const pairs=Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${stableStringify(value[key])}`);return`{${pairs.join(",")}}`;}return JSON.stringify(value);}
function getHeader(headers,name){if(!headers)return"";if(typeof headers.get==="function")return headers.get(name)||"";const found=Object.keys(headers).find(key=>key.toLowerCase()===name.toLowerCase());return found?String(headers[found]):"";} async function readJson(request){if(request?.body&&typeof request.body==="object")return request.body;if(typeof request?.json==="function")return request.json();if(typeof request?.body==="string")return JSON.parse(request.body);return{};} function hasScope(scopes,required){return Array.isArray(scopes)&&(scopes.includes(required)||scopes.includes("mail:*")||scopes.includes("*"));} async function defaultAuthorize(){return{allowed:false};} function json(status,body){return{status,headers:{"content-type":"application/json"},body};}
