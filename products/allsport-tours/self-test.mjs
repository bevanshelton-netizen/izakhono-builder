import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.dirname(new URL(import.meta.url).pathname);
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const brief = JSON.parse(read('business/brief.json'));
const schema = read('schema.sql');
const architecture = read('business/architecture.md');
const migration = read('migrations/0002_operational_security.sql');
const html = read('public/index.html');

assert.equal(brief.product, 'ALLSPORT TOURS');
assert.equal(brief.tagline, 'MORE THAN THE MATCH.');
assert.equal(brief.status, 'FOUNDATION_IN_PROGRESS');
assert.equal(brief.productionReady, false);
for (const tier of ['DISCOVERY','COMFORT','PREMIUM','LUXURY','BESPOKE']) assert.ok(brief.tiers.some(x => x.name === tier));
for (const table of ['tenants','app_users','suppliers','supplier_evidence','supplier_terms','events','packages','package_components','package_quotes','customers','travel_groups','bookings','group_contributions','payment_ledger','visa_cases','traveller_incidents','consents','audit_log']) {
  assert.match(schema, new RegExp('CREATE TABLE ' + table + '\\b'));
}
assert.match(schema, /CREATE TYPE supplier_status/);
assert.match(schema, /CREATE TYPE package_status/);
assert.match(schema, /CHECK \(\(status <> 'BOOKABLE'\)/);
assert.match(schema, /UNIQUE\(provider,provider_reference\)/);
assert.match(architecture, /No package reaches BOOKABLE/);
assert.match(architecture, /Cross-tenant reads\/writes are denied/);
assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
assert.match(migration, /FORCE ROW LEVEL SECURITY/);
assert.doesNotMatch(migration, /CREATE POLICY tenant_enquiry_read/);
assert.match(html, /ALLSPORT TOURS/);
assert.match(html, /expression of interest/i);
assert.match(html, /No booking is created and no payment is collected/);
assert.doesNotMatch(html, /ikhokha|payment intent|checkout/i);
console.log('ALLSPORT TOURS foundation checks passed.');
