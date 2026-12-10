import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const sql = await readFile(new URL("database/proposals/izakhono-one-backend-rpc.sql", root), "utf8");
const api = await readFile(new URL("supabase/functions/izakhono-one-api/index.ts", root), "utf8");

const rpc = sql.slice(sql.indexOf("create or replace function public.iz_one_node_control"), sql.indexOf("create or replace function public.iz_one_owner_recover"));
const eventInsertStart = rpc.indexOf("when 'event_insert' then");
const eventInsertEnd = rpc.indexOf("when 'audit_event_insert' then", eventInsertStart);
const eventInsert = rpc.slice(eventInsertStart, eventInsertEnd);
assert.ok(eventInsert.includes("insert into one.node_events"));
assert.ok(eventInsert.includes("insert into one.audit_events"));
assert.ok(eventInsert.includes("'audit_event_recorded', true"));
assert.ok(eventInsert.includes("nullif(p_payload->>'actor_user_id', '')::uuid"));
assert.ok(eventInsert.includes("'actor_type', coalesce(nullif(p_payload->>'actor_type', ''), 'node_agent')"));
assert.ok(rpc.includes("when 'audit_event_insert' then"));
assert.ok(rpc.includes("insert into one.audit_events"));
assert.ok(rpc.includes("when 'audit_status' then"));
assert.ok(rpc.includes("'persistent', true"));
assert.ok(rpc.includes("'event_count', count(*)"));
assert.ok(rpc.includes("'last_event_at', max(created_at)"));
assert.ok(rpc.includes("if current_user <> 'service_role'"));
assert.ok(sql.includes("revoke all on function public.iz_one_node_control(text, text, jsonb) from public, anon, authenticated"));
assert.ok(sql.includes("grant execute on function public.iz_one_node_control(text, text, jsonb) to service_role"));

assert.ok(api.includes('resource==="audit_events"&&method==="GET")action="audit_status"'));
const eventStart = api.indexOf("async function nodeControlEvent(");
const eventEnd = api.indexOf("async function nodeControlNode(", eventStart);
assert.ok(eventStart >= 0 && eventEnd > eventStart);
const eventHelper = api.slice(eventStart, eventEnd);
assert.ok(eventHelper.includes('nodeDb("node_events","POST"'));
assert.ok(!eventHelper.includes('nodeDb("audit_events","POST"'));
assert.ok(eventHelper.includes("event.data?.audit_event_recorded===true"));
assert.ok(eventHelper.includes("actor_user_id:actorUserId"));
assert.ok(eventHelper.includes("actor_type:actorType"));
assert.ok(api.includes('null,principal.id,"owner"'));
assert.ok(api.includes('payload.correlation_id:null,principal.id,"owner"'));

const overviewStart = api.indexOf('if(action==="command_overview")');
const overviewEnd = api.indexOf('if(action==="setup")', overviewStart);
const overview = api.slice(overviewStart, overviewEnd);
assert.ok(overview.includes('nodeDb("audit_events")'));
assert.ok(overview.includes("persistent:auditAvailable"));
assert.ok(overview.includes("event_count:"));
assert.ok(overview.includes("last_event_at:"));
assert.ok(overview.indexOf('await owner("",req)') < overview.indexOf('nodeDb("audit_events")'));
assert.ok(!api.includes('"Accept-Profile":"one"'), "private schema must remain unexposed through PostgREST");

console.log("IZAKHONO ONE FORTRESS persistent audit contract tests: PASS");
