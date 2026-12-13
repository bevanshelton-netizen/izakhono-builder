# Global Campus Knowledge Network — build status

**Status:** institutional and curriculum foundation in progress  
**Last reviewed:** 13 December 2026

## Existing foundation

- 76 South African public institution seed records: 26 public universities and 50 public TVET colleges.
- The institution catalog requires an authoritative source URL and an explicit verification state.
- Curriculum capture includes 17 module records across UCT and UNISA for the 2026 academic year. All remain `needs-review`.
- Student discovery returns only modules whose institution and module records are explicitly verified.
- Publication/alignment policy keeps independent supplementary resources separate from institution-endorsed curriculum.

## Current official regulatory sources

The earlier source snapshot was superseded by the following official register versions:

| Register | Latest source version captured | Source row counts / sections | Current treatment |
|---|---|---|---|
| DHET private higher education institutions | 2 December 2026 | 85 registered; 58 provisionally registered; separate cancelled, de-registered and regulatory-alert sections | Import into separate registration-status classes; do not merge provisional, cancelled or alert entries into active registered institutions |
| DHET private colleges | 19 May 2026 | Section A: 80 cancelled; Section B: 56 registered | Scope is NC(V) and AET only; retain each qualification and delivery site separately |
| DHET public universities directory | Current official directory captured 13 December 2026 | 26 public universities | Verify current names, legal identity, campuses and official domains |
| DHET public TVET directory | Current official directory captured 13 December 2026 | 50 public TVET colleges | Verify current names, campuses, delivery sites and official domains |

The complete source metadata and status rules are recorded in `data/za-regulatory-register-source-manifest-2026-12.json`.

## Regulatory distinctions that must remain explicit

1. **Institution registration is not programme accreditation.** A private institution's DHET registration does not imply every qualification or campus is currently authorised. Capture qualification-level status and delivery-site scope separately.
2. **Provisional registration is not full registration.** It must remain a distinct status and must never be presented as fully registered.
3. **Cancelled and de-registered providers are not active enrolment options.** Preserve these records for historical and student-protection lookups, but exclude them from active discovery.
4. **Regulatory-alert/fake-provider lists are separate alert records.** Do not silently merge them into the institution catalog or make an accusation beyond the regulator's exact published wording and date.
5. **The DHET private-college register covers NC(V) and AET.** The Department states that occupational qualifications and skills-development programmes are outside this register and require QCTO or delegated SETA accreditation. N1–N3 is phased out and must not be advertised as a current offer.
6. **QCTO/SETA accreditation is a separate provider and programme source family.** Absence from the DHET private-college register is not, by itself, proof that an occupational provider is unregistered.

## Import tooling added

- A review-only PDF staging importer now downloads the two official DHET registers, extracts numbered rows with `pdftotext`, records source-file SHA-256 hashes and absolute page candidates, and checks expected section counts and sequential numbering.
- The importer stores only candidate institution names, registration numbers, province candidates and row hashes; it does not copy contact-person details or raw PDF row text into the staging output.
- All staged records are `needs-review`, `discoverable: false`, with programme accreditation and curriculum verification left `not_assessed`.
- A monthly/manual GitHub Actions workflow uploads the staging JSON as a 30-day artifact. The first real PDF run downloaded both registers and matched all four numbered section counts (85, 58, 80 and 56), sequential numbering and candidate-name checks. It failed closed because the PHEI registration-number column was not matched by the original strict pattern; the artifact was uploaded and no records were published. The parser now normalizes whitespace around registration numbers and logs missing-number examples for the rerun.

## Next execution steps

1. Rerun the official DHET PDF staging workflow after the registration-number parser fix; inspect the artifact and reconcile any remaining row-level mismatches before importing rows.
2. Stage the PHEI cancelled, de-registered and fake-provider alert sections separately; the current importer stages registered/provisional PHEIs and registered/cancelled private colleges only. from the 2 December 2026 DHET private higher education register into a review-only staging dataset, preserving registration number, status section, qualification list, campus/site, source page and source version.
2. Import the 19 May 2026 private-college register into separate registered/cancelled staging sets, preserving all NC(V)/AET qualification scopes and sites.
3. Add QCTO and delegated SETA provider/accreditation sources as separate registers; do not infer their status from DHET private-college data.
4. Reconcile the 26 public universities and 50 TVET colleges against the current DHET directories and institution-owned websites.
5. Expand official curriculum captures across public universities and TVET colleges. Every module/qualification remains `needs-review` until a human reviewer checks the source and record-level accuracy.
6. Keep all student-facing discovery verified-only. Do not publish unverified curriculum, programme equivalencies or institutional endorsement claims.

## Quality gate

No institution or module becomes `verified` merely because it appears in a government register or an institution website. Registration, programme accreditation, campus delivery authority, curriculum currency, and human review are separate evidence checks.
