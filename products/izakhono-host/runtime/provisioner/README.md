# IZAKHONO Provisioner State Machine

This module is the native contract for customer provisioning. It prevents a customer from being marked `LIVE` merely because a ledger record exists.

## Required progression

`PLANNED → PAYMENT_VERIFIED → DOMAIN_READY → DNS_READY → SITE_READY → TLS_READY → MAIL_READY → INTEGRATIONS_READY → ACCEPTANCE_PENDING → LIVE`

`FAILED` and `PAUSED` are explicit non-live states.

## Safety rules

- Every provisioning request must have an idempotency key.
- Transitions are dependency-aware.
- Retries are bounded to five attempts with increasing delays.
- Audit events are appended for creation, attempts and state transitions.
- `LIVE` requires verified HTTPS, DNS, content and mail acceptance evidence.
- Each acceptance signal must carry a distinct evidence reference and a valid verification timestamp.
- Before the `LIVE` transition, the trusted server-side caller must resolve every reference through the authoritative FORTRESS evidence service using the exact provisioning ID and domain scope.
- The state machine accepts only an in-process authorization token returned by `createLiveEvidenceAuthorizer()`; tokens are bound to one provisioning record and cannot be replayed for another record.
- HOST verifies a short-lived Ed25519-signed FORTRESS proof against a pinned FORTRESS public key. The production key must be managed by FORTRESS (preferably through a managed signing service/HSM), and the public key must be delivered through an authenticated configuration/release process. A production transactional repository, issuer-key lifecycle and authenticated service transport must be deployed and independently verified before customer activation.
- No module in this state machine claims public availability without acceptance evidence.

The state machine is deliberately provider-neutral. Domain registration, DNS, TLS, mail, CRM, WhatsApp, forms and payment-link adapters can be replaced without changing the provisioning contract.
