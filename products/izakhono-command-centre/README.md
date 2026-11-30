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
- A deny-by-default role policy for platform administrators, chief supervisors, project supervisors, project members and auditors.
- A verified-principal adapter that bridges a trusted FORTRESS/identity verifier into API authentication, role checks and project enumeration. It does not parse or trust client-supplied role claims.
- A D1-store authorization resolver that re-resolves the actor's principal from a trusted identity/membership source and enforces the same project-scoped role policy on persistence operations.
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

The tests cover domain rules, D1 adapter authorization/audit batching, API authentication and scope enforcement, project listing, overview aggregation, payload validation, incident-transition guards, role permissions, D1 store authorization and rejection of forged actor objects. The API tests use injected fakes; they do not replace integration tests against the live identity provider or a real D1-compatible database.

## Migration

Apply `products/izakhono-command-centre/migrations/0001_command_centre.sql` to the intended D1 database only after the database binding and deployment environment have been reviewed and approved.

## Security and deployment boundaries

- Supply the authorization callback from the established IZAKHONO identity/control-plane integration. Deny by default.
- The adapter has no login, session, credential issuance or role-management implementation.
- Audit rows are protected from ordinary UPDATE and DELETE operations by database triggers; privileged database administrators remain within the infrastructure trust boundary.
- The repository's current customer-session module does not establish supervisor roles or project entitlements, and the FORTRESS control-plane module currently aggregates security findings rather than providing an authorization service. The new adapter therefore requires a trusted `verifyRequest` implementation from the eventual identity service; it is not yet wired to a production issuer, session verifier, revocation source or approval workflow.
- Global supervisor roles require an explicit server-side project enumerator. Without one, the policy returns no project IDs rather than performing an unbounded scan.
- Production integration still requires wiring the established FORTRESS/identity control plane, tenant/project-level policy, migration execution, real-database tests, backup/restore verification, monitoring and deployment approval.
- This package is not a deployed service and does not claim that any live project, host or incident data has been imported.
