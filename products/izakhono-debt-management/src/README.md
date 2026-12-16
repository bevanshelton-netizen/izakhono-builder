# DEBT OS domain logic

`collection-gate.ts` is a pure server-side policy function. It fails closed unless registration, mandate scope, evidence, ledger reconciliation, human prescription review, dispute/identity/vulnerability checks, actor authorisation and audit availability all pass. It does not itself initiate contact or collection activity. A production API must call it inside a trusted server transaction, persist the decision and evidence to the append-only audit log, and require a separate human authorisation step.
