# IZAKHONO Universal Command Centre

Shared construction-to-operations governance foundation for IZAKHONO physical and digital projects.

## Implemented in this branch

- Common project taxonomy for physical construction, digital products, hosting, business systems, AI systems and integrations.
- NODE01 software-identity validation that keeps the logical software identity separate from its runtime host.
- Incident lifecycle transitions with explicit assignment, actor attribution, approval-gated resolution and evidence-backed closure.
- Universal project completion gate.
- Read-only command-centre status snapshot aggregation.
- Cloudflare D1-compatible persistence adapter for projects, assets and incidents.
- Framework-neutral Fetch API for authenticated project, asset and incident operations.
- Project listing and supervisor overview endpoints aggregate only project IDs returned by a server-side access-policy adapter, with a second project-level authorization check before data is read.
- Project-scoped authorization before reads and writes, with identity and policy supplied by injected IZAKHONO control-plane adapters.
- Incident transitions use the domain state machine; approval-gated resolution calls an injected approval verifier rather than trusting a caller-supplied approval ID.
- SQL migration with relational constraints, indexes and append-only audit-event triggers.
- Authorization callback boundary: the adapter delegates identity and permission decisions to the existing IZAKHONO control plane; it does not create a competing identity system.
- Entity writes and audit events are submitted together through D1 batch operations.

## Tests

From the repository root:

```bash
npm run command-centre:test
npm run command-centre:typecheck
```

The tests cover domain rules, D1 adapter authorization/audit batching, and API authentication, project-scope denial, project listing, overview aggregation, payload validation and incident-transition guards. The API tests use injected fakes; they do not replace integration tests against the live identity provider or a real D1-compatible database.

## Migration

Apply `products/izakhono-command-centre/migrations/0001_command_centre.sql` to the intended D1 database only after the database binding and deployment environment have been reviewed and approved.

## Security and deployment boundaries

- Supply the authorization callback from the established IZAKHONO identity/control-plane integration. Deny by default.
- The adapter has no login, session, credential issuance or role-management implementation.
- Audit rows are protected from ordinary UPDATE and DELETE operations by database triggers; privileged database administrators remain within the infrastructure trust boundary.
- The API deliberately accepts authentication, project policy, accessible-project enumeration and approval-verification functions as dependencies. The repository's current customer-session module does not establish supervisor roles or project entitlements, and the FORTRESS control-plane module currently aggregates security findings rather than providing an authorization service. Neither is incorrectly treated as a supervisor identity adapter.
- Production integration still requires wiring the established FORTRESS/identity control plane, tenant/project-level policy, migration execution, real-database tests, backup/restore verification, monitoring and deployment approval.
- This package is not a deployed service and does not claim that any live project, host or incident data has been imported.
