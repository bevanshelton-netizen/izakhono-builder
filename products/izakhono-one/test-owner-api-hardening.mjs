import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const source = await readFile(new URL("supabase/functions/izakhono-one-api/index.ts", root), "utf8");
const helper = await readFile(new URL("supabase/functions/izakhono-one-api/_shared/owner-auth.mjs", root), "utf8");
const sql = await readFile(new URL("database/proposals/izakhono-one-backend-rpc.sql", root), "utf8");
assert.ok(source.startsWith('import { createOwnerResolver } from "./_shared/owner-auth.mjs";'));
assert.ok(source.includes("Deno.serve(async req=>"));
assert.ok(source.includes('const ownerAuth=createOwnerResolver({base,secret,db})'));
assert.ok(source.includes('const rateLimiter=createRateLimiter({db,hash:rateHash})'));
assert.ok(source.includes('function serviceKeyHeaders(extra={})') && source.includes('headers.authorization="Bearer "+secret'), "server-key headers must conditionally support legacy service_role JWTs");
assert.ok(source.includes('headers:serviceKeyHeaders({"Content-Type":"application/json","Accept":"application/json"})'));
assert.ok(source.includes('headers:serviceKeyHeaders({"Content-Type":"application/json"})'));
assert.ok(source.includes('async function rateHash(v)') && source.includes('name:"HMAC"'), "rate buckets must use a server-keyed digest");
assert.ok(source.includes('await readJsonBody(req)'));
assert.ok(!source.includes("req.json()"), "API request bodies must use the bounded streaming parser");
assert.ok(source.includes('owner("",req,txt(b.claim_token,512),"one_owner_session")'));
assert.ok(source.includes('rateLimiter.consume("setup-email:"+email,"one_setup")'));
assert.ok(source.includes('rateLimiter.consume("adopt-token:"+h,"one_adopt")'));
assert.ok(source.includes('action==="owner_session"'));
assert.ok(source.includes("GOODLIFE_CONTROL_ROOM_HTML") && source.includes('u.searchParams.get("goodlife_control_room")==="1"'), "deployed GOODLIFE control room must remain available");
assert.ok(source.includes('action==="goodlife_dashboard"'), "deployed GOODLIFE dashboard action must remain available");
assert.ok(source.includes("APP_ICON_PNG_192") && source.includes("APP_ICON_PNG_512"), "deployed ONE PWA icons must remain available");

assert.ok(source.includes('ownerAuth.resolve(bearer,claimToken,user=>rateLimiter.consume(user.id,rateAction))'));
assert.ok(source.includes('ownerAuth.resolve(token,"",user=>rateLimiter.consume(user.id,"one_owner_api"))'));
assert.ok(source.includes('if(error instanceof RateLimitError||error instanceof RateLimitUnavailableError)throw error'));
assert.ok(source.includes('nodeFortress("read","service:node-control:registry",false,principal)'));
assert.ok(helper.includes('/auth/v1/user'));
assert.ok(helper.includes('onVerifiedIdentity'));
assert.ok(helper.includes('identity.email_confirmed_at'));
assert.ok(helper.includes('iz_core_vf_one_links'));
assert.ok(helper.includes('owner_account_link_requires_existing_owner_credential'));
assert.ok(helper.includes('rpc/iz_one_owner_recover'), "first owner link must use atomic recovery/rotation RPC");
assert.ok(helper.includes('p_expected_hash') && helper.includes('p_new_hash'));
assert.ok(!helper.includes('db("iz_core_vf_one_links", "POST"'), "owner linking must not be a separate non-transactional write");
assert.ok(source.includes('/rest/v1/rpc/iz_one_node_control'), "NODE access must use the backend-only public RPC bridge");
assert.ok(source.includes('action==="command_overview"'), "static owner shell must use the authenticated serverless overview");
assert.ok(source.includes('nodeDb("service_overview")'));
assert.ok(sql.includes("when 'service_overview' then"));

assert.ok(!source.includes('"Accept-Profile":"one"'), "private one schema must not be exposed directly through PostgREST");
assert.equal((sql.match(/create or replace function/g) || []).length, 2);
assert.ok(sql.toLowerCase().includes("security invoker"));
assert.ok(!sql.toLowerCase().includes("security definer"));
assert.ok(sql.includes("revoke all on function public.iz_one_node_control"));
assert.ok(sql.includes("revoke all on function public.iz_one_owner_recover"));
assert.ok(sql.includes("grant execute on function public.iz_one_node_control(text, text, jsonb) to service_role"));
assert.ok(sql.includes("grant execute on function public.iz_one_owner_recover(uuid, uuid, text, text, text) to service_role"));
assert.ok(sql.includes("update public.vf_one_accounts set access_token_hash = p_new_hash"));
assert.ok(sql.includes("update public.vf_cashforge_accounts set access_token_hash = p_new_hash"));
assert.ok(sql.includes("update public.vf_marginforge_accounts set access_token_hash = p_new_hash"));
assert.ok(sql.includes("update public.vf_proofforge_accounts set access_token_hash = p_new_hash"));


assert.ok(!source.includes('owner(txt(b.access_token,120))'), "all owner-protected actions must receive request identity");

const node = source.slice(source.indexOf("async function nodeControl(req,b)"), source.indexOf("Deno.serve("));
const ordered = [
  ['node.register.requested', 'nodeControlSave(node)'],
  ['node.heartbeat.received', 'nodeControlSave({...current.node,health,security_posture:security,state,revision,last_seen_at:new Date().toISOString()})'],
  ['workload.authorization.requested', 'nodeControlSave({...current.node,desired_workload:'],
  ['deployment.reported', 'nodeControlSave({...current.node,revision,last_seen_at:'],
  ['node.drain.requested', 'nodeControlSave({...current.node,state:"draining"})']
];
for (const [event, mutation] of ordered) {
  const eventAt = node.indexOf(event);
  const mutationAt = node.indexOf(mutation);
  assert.ok(eventAt >= 0 && mutationAt > eventAt, event + " must be persisted before state mutation");
}
assert.ok(node.includes('if(!audit_event_recorded)return json({ok:false,reason:"audit_persistence_failed"},503)'));
assert.ok(node.includes('deployment_verified:false,node_reported_deployment:true'));
assert.ok(!node.includes('deployment_verified:true'), "node-reported deployment must not be called independently verified");
console.log("IZAKHONO ONE owner API hardening tests: PASS");
