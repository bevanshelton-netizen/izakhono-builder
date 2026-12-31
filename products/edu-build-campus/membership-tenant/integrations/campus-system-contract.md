# EDU-BUILD Digital Campus integration contract

## Current state

The existing Supabase project **Edu-Build Institute 360** (`tzjnhmrvqbisiegpgxcg`) is currently inactive. This build does not reactivate it, create a replacement academic database, or copy student records into IZAKHONO WebStart. The campus integration is therefore **deferred**, not live.

The EDU-BUILD membership tenant is active as a code/runtime test environment, but its institutional status remains pending until the verified institutional administrator claims it. It is restricted to workplace-partner directory records only.

## Systems of record

| Domain | System of record | Membership engine responsibility |
|---|---|---|
| Applicant applications and documents | EDU-BUILD Digital Campus | No application records; link to the institution's verified application destination only |
| Student identity, registration and status | EDU-BUILD Digital Campus | No duplicate student profiles |
| Programme and course allocation | EDU-BUILD Digital Campus | No programme publication until an institutionally approved catalogue is supplied |
| Online classroom, assignments and released results | EDU-BUILD Digital Campus | No academic records or learning content |
| AI tutor context and student learning history | EDU-BUILD Digital Campus | No independent student learning store |
| Student fees, instalments and finance ledger | EDU-BUILD student-finance system | No generic membership subscription or tuition billing |
| Student workplace placements, logbooks and assessed evidence | EDU-BUILD Digital Campus | May identify an approved partner; does not own student evidence or assessment outcomes |
| Workplace-partner directory profile and public listing | IZAKHONO Membership & Directory Engine | Owns partner-only records, consent references, moderation and public directory output |
| Institutional identity and tenant roles | IZAKHONO FORTRESS | Verifies identity and applies tenant-scoped administrative/partner roles |
| Signed partner directory consent document | EDU-BUILD's authorised private document store | Stores only the consent reference, version and timestamp; not the signed student or partner document itself |

## Integration contract to implement after campus project reactivation

The following are required capabilities, not claims that endpoints already exist. Do not invent URLs, table names or API routes. Inspect the active Edu-Build Institute 360 schema and API contract first, then map its verified operations to these logical capabilities:

1. Resolve a verified applicant/student identity and return only the minimum status needed by the requesting portal.
2. Retrieve an applicant's own application status and outstanding document requirements.
3. Retrieve a registered student's authorised programme, course and class access.
4. Retrieve assignments and submit assignment evidence to the campus-owned academic record.
5. Retrieve released results only for the authenticated student.
6. Retrieve the student's finance balance and instalment status from the institutional finance ledger.
7. Retrieve the student's assigned workplace placement and logbook requirements.
8. Record partner supervision/evidence against the assigned placement, with the campus system retaining ownership of assessment and student progress.
9. Supply course-scoped, permission-checked learning context to the AI tutor without exposing other students' records.
10. Read the institutionally approved public programme catalogue for the website.

Every integration must use verified FORTRESS identity, tenant and record ownership checks, least-privilege service credentials, audit events, explicit consent where applicable, and server-side validation. Student endpoints must enforce student-owned-record access; partner endpoints must be placement-scoped; staff endpoints must enforce assigned institutional roles.

## Application and QR destination rule

Marketing QR codes are adverts and discovery entry points. They must lead to the institution's official application destination; they must not become a substitute application form or encode student application data in the QR itself. The official application URL must be verified from EDU-BUILD before it is published.

## Release gates

- The existing campus project must be active and accessible without creating an unapproved paid resource.
- Its actual schema, API contract, authentication model, storage and existing data must be inspected.
- A field-by-field mapping and data-protection review must be approved before any synchronisation.
- Student records must remain in EDU-BUILD Digital Campus; no shadow student database may be created in the membership engine.
- The institutional administrator must claim the membership tenant using the verified institutional mailbox.
- Partner records must be approved; partner-owned listings require a signed-consent reference and institutional moderation.
- Student, applicant, staff, classroom, finance, placement and assessment portals must not be described as live until each is implemented and end-to-end verified.

## Non-negotiable isolation

The Membership & Directory Engine is not EDU-BUILD's student information system. Its current EDU-BUILD tenant may store only workplace-partner directory records. The campus-owned categories (applicant, student, staff and alumnus) remain outside this engine until an explicit, verified integration contract requires a minimal reference—not a duplicate academic record.
