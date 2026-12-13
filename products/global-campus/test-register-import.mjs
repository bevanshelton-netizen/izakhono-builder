import assert from "node:assert/strict";
import { extractSectionInfo, parseNumberedRows } from "./scripts/stage-dhet-registers.mjs";

const document = [
  "Cover page",
  "\f",
  "1. REGISTERED INSTITUTIONS",
  "1. Example Private Higher Education Institution 2024/HE07/001",
  "CONTACT PERSON: Private Contact Name",
  "Gauteng",
  "\f",
  "2. Example Institute",
  "2024/HE07/002",
  "Western Cape",
  "2. PROVISIONALLY REGISTERED INSTITUTIONS",
  "1. Example Provisional Provider",
  "2025/HE07/003"
].join("\n");

const section = extractSectionInfo(
  document,
  /^\s*1\.\s*REGISTERED INSTITUTIONS\s*$/im,
  /^\s*2\.\s*PROVISIONALLY REGISTERED INSTITUTIONS\s*$/im
);
assert.equal(section.pageOffset, 1);

const parsed = parseNumberedRows(section.text, {
  sourceId: "fixture-register",
  sourceUrl: "https://example.gov.za/register.pdf",
  sourceUpdatedAt: "2026-12-02",
  sourceType: "private-higher-education",
  registrationStatus: "registered",
  expectedCount: 2,
  pageOffset: section.pageOffset,
  requireRegistrationNumber: true
});
assert.equal(parsed.rows.length, 2);
assert.equal(parsed.checks.count_matches, true);
assert.equal(parsed.checks.numbering_sequential_from_one, true);
assert.equal(parsed.checks.all_rows_have_candidate_names, true);
assert.equal(parsed.checks.all_rows_have_registration_numbers, true);
assert.equal(parsed.rows[0].institution_name_candidate, "Example Private Higher Education Institution");
assert.equal(parsed.rows[0].registration_number, "2024/HE07/001");
assert.equal(parsed.rows[0].province_candidate, "Gauteng");
assert.equal(parsed.rows[0].source_page_candidate, 2);
assert.equal(parsed.rows[1].source_page_candidate, 3);
assert.equal(parsed.rows[0].review_status, "needs-review");
assert.equal(parsed.rows[0].discoverable, false);
assert.equal("raw_text" in parsed.rows[0], false);

const privateCollege = parseNumberedRows("1. Example Private College\nGauteng", {
  sourceId: "fixture-private-college",
  sourceUrl: "https://example.gov.za/private-colleges.pdf",
  sourceUpdatedAt: "2026-05-19",
  sourceType: "private-college-ncv-aet",
  registrationStatus: "registered",
  expectedCount: 1
});
assert.equal(privateCollege.rows[0].registration_number, null);
assert.equal(privateCollege.checks.all_rows_have_candidate_names, true);
assert.equal(privateCollege.checks.all_rows_have_registration_numbers, false);
assert.equal(privateCollege.checks.count_matches, true);

const mismatch = parseNumberedRows("1. Only One Row", {
  sourceId: "fixture",
  sourceUrl: "https://example.gov.za/register.pdf",
  sourceUpdatedAt: "2026-12-02",
  sourceType: "private-higher-education",
  registrationStatus: "registered",
  expectedCount: 2
});
assert.equal(mismatch.checks.count_matches, false);

console.log("GLOBAL_CAMPUS_DHET_REGISTER_IMPORT_TESTS=PASS");

const wrappedRegistration = parseNumberedRows("1. Wrapped Number Provider\n2024 / HE07 /\n001\nGauteng", {
  sourceId: "fixture-wrapped-number",
  sourceUrl: "https://example.gov.za/register.pdf",
  sourceUpdatedAt: "2026-12-02",
  sourceType: "private-higher-education",
  registrationStatus: "registered",
  expectedCount: 1,
  requireRegistrationNumber: true
});
assert.equal(wrappedRegistration.rows[0].registration_number, "2024/HE07/001");
assert.equal(wrappedRegistration.checks.all_rows_have_registration_numbers, true);
