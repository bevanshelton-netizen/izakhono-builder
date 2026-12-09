import { readFile } from "node:fs/promises";
import { strict as assert } from "node:assert";

const root = new URL("./", import.meta.url);
const read = path => readFile(new URL(path, root), "utf8");
const [catalogText, html, js, css, api, migration, sw, nav] = await Promise.all([
  read("modules/edubuild-events/catalog.json"),
  read("public/edubuild-events.html"),
  read("public/edubuild-events.js"),
  read("public/edubuild-events.css"),
  read("supabase/functions/edubuild-events-api/index.ts"),
  read("modules/edubuild-events/migrations/0001_edubuild_events.sql"),
  read("public/sw.js"),
  read("public/command.html")
]);
const catalog = JSON.parse(catalogText);
assert.equal(catalog.events.length, 11, "all eleven proposal records must exist");
assert.equal(new Set(catalog.events.map(e => e.id)).size, 11, "event IDs must be unique");
assert.equal(new Set(catalog.events.map(e => e.title)).size, 11, "event titles must be unique");
for (const event of catalog.events) {
  for (const key of ["concept","audience","format","revenue","costs","delivery","risks","measures","recommendation"]) {
    assert.ok(event[key], event.id + " missing " + key);
  }
}
new Function(js);
assert.ok(js.includes("create_user:false"), "sign-in must not create accounts");
assert.ok(html.includes("frame-ancestors 'none'"), "workspace must prevent framing");
assert.ok(html.includes("edubuild-events.js"), "workspace client script missing");
assert.ok(css.includes("@media print"), "print stylesheet missing");
assert.ok(js.includes("Print / Save PDF") || html.includes("Print / Save PDF"), "individual PDF print flow missing");
assert.ok(js.includes("approved_for_delivery") && js.includes("delivery_gate"), "delivery approval gate missing");
assert.ok(api.includes("auth.getUser(token)"), "server must verify the Supabase user");
assert.ok(api.includes("edubuild_workspace_members"), "server must check workspace membership");
assert.ok(api.includes('identity.role !== "owner"'), "owner-only decisions must be enforced server-side");
assert.ok(api.includes("cash_funding_confirmed"), "delivery gate must require cash-backed funding");
assert.ok(api.includes('"revision_required"'), "editing an approved proposal must revoke its approval");
assert.ok(api.includes("previous_proposal: current.proposal_json"), "audit must preserve the prior proposal version");
assert.ok(migration.toLowerCase().includes("enable row level security"), "RLS must be enabled");
assert.ok(migration.includes("revoke all on public.edubuild_event_proposals from anon, authenticated"), "direct Data API access must be revoked");
assert.ok(migration.includes("on conflict (workspace_id, id) do nothing"), "seed must be idempotent");
assert.ok(sw.includes("./edubuild-events.html") && sw.includes("./edubuild-events.js"), "workspace shell assets must be cached");
assert.ok(nav.includes("./edubuild-events.html"), "ONE navigation entry missing");
console.log("EDU-BUILD Events workspace source tests: PASS");
console.log("11 proposals · unique IDs · JS syntax · tenant auth gates · RLS/revokes · delivery controls · print export · navigation");
