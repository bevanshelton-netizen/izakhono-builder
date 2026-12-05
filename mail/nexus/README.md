# IZAKHONO NEXUS MAIL — Foundation

Status: FOUNDATION / NOT PRODUCTION MAIL

NEXUS MAIL is an IZAKHONO-owned communications layer governed by the NODE01 software identity. NODE01 is software; execution environments are replaceable capacity and are never the identity of NODE01.

## Design boundary
- NEXUS identities and routing policy are owned by IZAKHONO.
- Internal NEXUS messages are designed for end-to-end encryption. This foundation does not yet implement or claim that encryption.
- External email interoperability is a separately bounded adapter. SMTP delivery, where required, is transport security (normally STARTTLS), not end-to-end encryption.
- No external provider is the system of record for identity, policy, message state or key authority.
- Message payloads are opaque to routing components. Key custody and message encryption must be implemented and independently reviewed before production.
- Delivery adapters must be replaceable and must not redefine NODE01 identity.

## Implemented
- Typed identity configuration with explicit proposed/legacy status.
- Address validation and duplicate detection.
- Deterministic route classification: internal NEXUS, external-email adapter, or reject.
- Message-envelope structural validation and idempotency key generation.
- Fail-closed behaviour when an external adapter is absent.

## Production blockers
1. NODE01 control-plane API integration and authenticated workload identity.
2. User/device key registration, recovery, revocation and rotation.
3. Reviewed E2E cryptographic protocol implementation using established libraries/protocols.
4. Durable encrypted message/attachment storage, replication and backup-restore verification.
5. Inbound/outbound external email adapter, domain verification and DNS records.
6. Abuse controls, spam/malware scanning boundaries, audit, rate limits and monitoring.
7. Independent security review and end-to-end acceptance tests.
8. Domain ownership/DNS authority and mail deliverability verification.

The identity manifest records proposed @izakhono.africa executive addresses and legacy @izakhonoafrica.co.za addresses. A configured identity is not a mailbox and does not prove domain ownership, DNS delegation, or mail delivery.

Run tests with: node --test mail/nexus/nexus-core.test.mjs

No DNS changes, provider provisioning, production secrets, or external charges are performed by this foundation.
