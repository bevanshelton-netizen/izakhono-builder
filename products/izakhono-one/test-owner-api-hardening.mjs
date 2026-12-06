import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const source = await readFile(new URL("supabase/functions/izakhono-one-api/index.ts", root), "utf8");
const helper = await readFile(new URL("supabase/functions/izakhono-one-api/_shared/owner-auth.mjs", root), "utf8");
const parseableSource = source.replace(/^import .*;\\n/, "");
assert.doesNotThrow(() => new Function(parseableSource), "Edge Function source must parse as JavaScript");
assert.ok(source.includes('import { createOwnerResolver } from "./_shared/owner-auth.mjs"'));
assert.ok(source.includes('const ownerAuth=createOwnerResolver({base,secret,db})'));
assert.ok(source.includes('action==="owner_session"'));
assert.ok(source.includes('ownerAuth.resolve(bearer,claimToken)'));
assert.ok(source.includes('ownerAuth.resolve(token)'));
assert.ok(source.includes('nodeFortress("read","service:node-control:registry",false,principal)'));
assert.ok(helper.includes('/auth/v1/user'));
assert.ok(helper.includes('identity.email_confirmed_at'));
assert.ok(helper.includes('iz_core_vf_one_links'));
assert.ok(helper.includes('owner_account_link_not_found_or_ambiguous'));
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
