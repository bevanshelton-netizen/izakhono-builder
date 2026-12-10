import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const sql = await readFile(new URL("database/proposals/izakhono-one-backend-rpc.sql", root), "utf8");
const api = await readFile(new URL("supabase/functions/izakhono-one-api/index.ts", root), "utf8");

const nodeRpc = sql.slice(sql.indexOf("create or replace function public.iz_one_node_control"), sql.indexOf("create or replace function public.iz_one_owner_recover"));
const ownerRpc = sql.slice(sql.indexOf("create or replace function public.iz_one_owner_recover"));

assert.ok(nodeRpc.includes("security invoker"));
assert.ok(nodeRpc.includes("set search_path = ''"));
assert.ok(nodeRpc.includes("if current_user <> 'service_role'"));
assert.ok(nodeRpc.includes("raise insufficient_privilege"));
assert.ok(nodeRpc.includes("when 'event_insert'"));
assert.ok(nodeRpc.includes("insert into one.node_events"));
assert.ok(nodeRpc.includes("when 'registry_list_ready'"));
assert.ok(nodeRpc.includes("n.state = 'ready' and n.health = 'healthy' and n.security_posture = 'ready'"));

const serviceStart = nodeRpc.indexOf("when 'service_overview' then");
const serviceEnd = nodeRpc.indexOf("when 'health_probe' then", serviceStart);
assert.ok(serviceStart >= 0 && serviceEnd > serviceStart, "service overview RPC branch must exist");
const serviceOverview = nodeRpc.slice(serviceStart, serviceEnd);
for (const field of ["'contracts'", "'runtime'", "'service_slug'", "'api_version'", "'enabled'", "'state'", "'health'", "'last_check_at'"]) {
  assert.ok(serviceOverview.includes(field), "service overview must return " + field);
}
for (const slug of ["search", "connecta", "ai", "cloud", "commerce", "nav", "fortress"]) {
  assert.ok(serviceOverview.includes("'" + slug + "'"), "service overview whitelist missing " + slug);
}
assert.ok(!serviceOverview.includes("'healthy'"), "overview must not manufacture healthy runtime status");
assert.ok(!serviceOverview.includes("'ready'"), "overview must not manufacture ready runtime state");

assert.ok(sql.includes("revoke all on function public.iz_one_node_control(text, text, jsonb) from public, anon, authenticated"));
assert.ok(sql.includes("grant execute on function public.iz_one_node_control(text, text, jsonb) to service_role"));
assert.ok(sql.includes("revoke all on function public.iz_one_owner_recover(uuid, uuid, text, text, text) from public, anon, authenticated"));
assert.ok(sql.includes("grant execute on function public.iz_one_owner_recover(uuid, uuid, text, text, text) to service_role"));

assert.ok(ownerRpc.includes("security invoker"));
assert.ok(ownerRpc.includes("set search_path = ''"));
assert.ok(ownerRpc.includes("if current_user <> 'service_role'"));
assert.ok(ownerRpc.includes("a.status = 'active'"));
assert.ok(ownerRpc.includes("a.access_token_hash = p_expected_hash for update"));
assert.ok(ownerRpc.includes("lower(trim(a.owner_email)) = lower(trim(p_email))"));
assert.ok(ownerRpc.includes("update public.vf_one_accounts set access_token_hash = p_new_hash"));
assert.ok(ownerRpc.includes("insert into public.iz_core_vf_one_links"));
assert.ok(ownerRpc.includes("on conflict (user_id) do nothing"));
for (const table of ["vf_cashforge_accounts", "vf_marginforge_accounts", "vf_proofforge_accounts"]) {
  assert.ok(ownerRpc.includes("update public." + table + " set access_token_hash = p_new_hash"), "owner token rotation must include " + table);
}

assert.ok(api.includes('resource==="service_overview"&&method==="GET"'));
assert.ok(api.includes('resource==="node_events"&&method==="POST"'));
assert.ok(api.includes('/rest/v1/rpc/iz_one_node_control'));
assert.ok(!api.includes('"Accept-Profile":"one"'), "private one schema must remain unexposed through PostgREST");
const overviewAction = api.slice(api.indexOf('if(action==="command_overview")'), api.indexOf('if(action==="setup")'));
assert.ok(overviewAction.indexOf('await owner("",req)') >= 0);
assert.ok(overviewAction.indexOf('await owner("",req)') < overviewAction.indexOf('nodeDb("service_overview")'), "overview data must only be read after owner authentication");
assert.ok(overviewAction.includes('audit:{persistent:false}'), "overview must report that FORTRESS audit persistence is not yet operational");

console.log("IZAKHONO ONE backend RPC security + runtime contract tests: PASS");
