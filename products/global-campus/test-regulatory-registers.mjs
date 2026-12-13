import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateRegulatoryRegisterRecord } from "./catalog.mjs";

const manifest = JSON.parse(await readFile(
  new URL("./data/za-regulatory-register-source-manifest-2026-12.json", import.meta.url),
  "utf8"
));

const phei = manifest.sources.find(source => source.source_id === "za-dhet-private-higher-education-register-2026-12-02");
assert.equal(phei.updated_at, "2026-12-02");
assert.equal(phei.sections.find(section => section.name === "registered").last_numbered_entry, 85);
assert.equal(phei.sections.find(section => section.name === "provisionally_registered").last_numbered_entry, 58);
assert.notEqual(
  phei.sections.find(section => section.name === "registered").registration_status,
  phei.sections.find(section => section.name === "provisionally_registered").registration_status
);

const privateColleges = manifest.sources.find(source => source.source_id === "za-dhet-private-colleges-register-2026-05-19");
assert.equal(privateColleges.sections.find(section => section.name === "A_cancelled").last_numbered_entry, 80);
assert.equal(privateColleges.sections.find(section => section.name === "B_registered").last_numbered_entry, 56);
assert.deepEqual(privateColleges.scope, ["National Certificate: Vocational (NC(V))", "Adult Education and Training (AET)"]);
assert.match(privateColleges.excluded_scope_note, /QCTO or delegated SETA/);

const source = {
  url: phei.url,
  updated_at: phei.updated_at,
  accessed_at: manifest.captured_at
};
const base = {
  source_id: phei.source_id,
  authority: "DHET",
  institution_name: "Example Private Higher Education Institution",
  source,
  registration_status: "registered"
};
assert.deepEqual(validateRegulatoryRegisterRecord(base), []);
assert.deepEqual(validateRegulatoryRegisterRecord({ ...base, registration_status: "provisionally_registered" }), []);
assert.deepEqual(validateRegulatoryRegisterRecord({
  ...base,
  discoverable: true,
  review_status: "verified",
  programme_accreditation_status: "verified"
}), []);
assert.ok(validateRegulatoryRegisterRecord({ ...base, registration_status: "provisionally_registered", discoverable: true }).includes("non-registered status records cannot be discoverable as active institutions"));
assert.ok(validateRegulatoryRegisterRecord({ ...base, discoverable: true }).includes("regulatory register records require human verification before discovery"));
assert.ok(validateRegulatoryRegisterRecord({ ...base, discoverable: true }).includes("programme accreditation must be verified before discovery"));
assert.ok(validateRegulatoryRegisterRecord({ ...base, registration_status: "cancelled", discoverable: true }).includes("non-registered status records cannot be discoverable as active institutions"));
assert.ok(validateRegulatoryRegisterRecord({ ...base, registration_status: "unregistered_alert", discoverable: true }).includes("non-registered status records cannot be discoverable as active institutions"));
assert.ok(validateRegulatoryRegisterRecord({ ...base, registration_status: "unknown" }).includes("invalid registration_status"));
assert.ok(validateRegulatoryRegisterRecord({ ...base, source: { url: phei.url, accessed_at: manifest.captured_at } }).includes("missing source register update date"));
assert.ok(validateRegulatoryRegisterRecord({
  ...base,
  authority: "DHET",
  register_scope: "private-college-ncv-aet",
  registration_status: "provisionally_registered"
}).includes("private-college NC(V)/AET register status must be registered or cancelled"));

console.log("GLOBAL_CAMPUS_REGULATORY_REGISTER_TESTS=PASS");
