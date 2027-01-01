# FounderOS — Discovery Baseline

**Assessment date:** 2027-01-01  
**Scope:** Read-only inspection of accessible IZAKHONO repositories and connected project metadata.  
**Change policy:** No production database schema or customer data was changed during this assessment.

## 1. Source repository

The IZAKHONO Builder repository is accessible at the authenticated source-control connection. Its README establishes the following existing platform direction:

- IZAKHONO-native Builder is the Hercules replacement and the built-in application execution provider.
- IZAKHONO owns source-of-truth state, validated source snapshots, provisioning workflows and preferred runtime.
- IZAKHONO HOST and a native runtime baseline are defined.
- FORTRESS, owner-gated operations, private source history and evidence-gated production status are existing principles.
- GitHub is described as an optional mirror/export target, not the canonical source of truth.
- NODE01 is explicitly a logical software identity, not physical infrastructure.

FounderOS is therefore specified as a capability on top of the existing IZAKHONO control-plane direction, not as a new externally hosted platform.

## 2. Connected project metadata

The connected project inventory returned these relevant projects:

| Project | Reported status | Discovery result |
|---|---|---|
| IZAKHONO WebStart | ACTIVE_HEALTHY | Project metadata is visible; SQL/schema inspection timed out repeatedly. |
| I-CONNECT | ACTIVE_HEALTHY | Read-only schema inspection succeeded. |
| FAISReady | INACTIVE | Not selected for FounderOS foundation. |
| Edu-Build Institute 360 | INACTIVE | Not selected for FounderOS foundation; separate ownership boundary must be respected. |

Project status is the status reported by the project inventory, not an independent end-to-end application acceptance test.

## 3. I-CONNECT schema observations

I-CONNECT already contains an organisation-scoped application model, including:

- ic_organizations
- ic_memberships
- ic_profiles
- ic_service_entitlements
- ic_audit_events
- ic_workflows and ic_workflow_runs
- customer, channel, provisioning, billing and service-domain tables

The inspected core tables have row-level security enabled. The schema includes organisation membership roles and an application audit-event table. The observed organisation table reported one row; the membership and I-CONNECT audit-event tables reported zero rows at inspection time.

The current RLS policy inventory includes policies for organisation access, membership management and audit-event insertion/selection. These policies have not yet been independently reviewed against FounderOS's wider portfolio threat model.

**Conclusion:** I-CONNECT demonstrates reusable organisation-scoping, workflow and audit patterns. It is a separate application/service domain and must not be repurposed as the canonical FounderOS portfolio database without a deliberate architecture decision. Its customer/contact and operational data must remain isolated.

## 4. IZAKHONO WebStart inspection blocker

The IZAKHONO WebStart project is reported ACTIVE_HEALTHY by project inventory, but both table-listing and a minimal read-only SQL query failed with connection timeouts during this assessment.

No conclusion is drawn about its schema, RLS, migration history, identity model or existing FounderOS-ready modules. Do not create tables, alter policies or write data there until the connection is restored and the schema has been inspected.

## 5. Decisions

1. Keep FounderOS architecture and source documentation in the IZAKHONO Builder repository.
2. Treat IZAKHONO WebStart as the preferred next discovery target because it is the named IZAKHONO platform project, but first restore read-only schema visibility.
3. Reuse existing IZAKHONO identity, FORTRESS, audit, workflow, Builder and HOST capabilities where they are verified to meet the required controls.
4. Do not reuse I-CONNECT customer records or its organisation tables as a shortcut for portfolio-wide governance.
5. Do not create a parallel identity system or duplicate audit/workflow engines before the existing platform is assessed.
6. No production migrations, table creation, policy changes, data imports or venture integrations were performed.

## 6. Next execution gates

- Restore and verify read-only access to IZAKHONO WebStart.
- Inspect its schemas, table definitions, foreign keys, RLS policies, functions, migrations and existing control-plane APIs.
- Inspect the Builder repository's relevant runtime/control-plane source modules and existing tests.
- Produce a reuse-versus-build matrix and a data-boundary diagram.
- Design additive migrations in the native IZAKHONO development path, then test tenant isolation and privilege boundaries before any production rollout.

**Status:** Architecture baseline committed; initial discovery completed with a WebStart database-inspection blocker. FounderOS implementation is not yet deployed or production-active.
