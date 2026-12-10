# FAISReady paid-learner fulfilment — implementation contract

## Scope delivered in this change

`fulfillment-engine.mjs` is a fail-closed application service for the first approved product, RE5 Complete Preparation at R299. It does not create a checkout, accept a raw iKhokha callback, provision a learner account, expose course files, or claim production readiness.

It accepts only a normalized payment record after upstream verification has independently established all of the following:

- provider signature is valid;
- external transaction reference matches the server-created order;
- amount matches the server-side RE5 price (R299 / 29,900 minor units);
- currency is ZAR;
- settlement/reconciliation evidence is confirmed;
- the payment state is paid.

The service creates one pending entitlement per payment reference, generates a 12-digit one-time activation code, stores only its peppered SHA-256 digest, and sends the code to the customer's checkout email address. The code expires after 15 minutes. The activation adapter must enforce single use and a maximum of five attempts atomically. Duplicate payment events do not issue a second entitlement or a second email. Refund/reversal handling calls the store's revocation operation.

## Required production adapters — not yet connected

The interfaces below are deliberately required rather than simulated:

### Durable learner store

Implement on the IZAKHONO-owned authoritative runtime/database. It must provide:

- atomic unique constraint on `paymentReference`;
- `createPendingEntitlement` that is idempotent and never overwrites an existing entitlement;
- durable states for pending activation, notification sent, notification failed, active, and revoked;
- `consumeActivationCode` as one atomic operation: match email + digest, enforce expiry and attempt limit, consume exactly once, and activate only the course recorded on the entitlement;
- `revokeByPaymentReference` to immediately block the relevant course entitlement after a confirmed refund/reversal;
- audit timestamps and immutable payment/order references;
- backups and tested restore.

The store must not be implemented with browser localStorage, process memory, or an ephemeral filesystem.

### iKhokha payment adapter

The current FAISReady page links to a recorded iKhokha Buy Button. That link alone does not supply a verified order-to-payment callback.

Before wiring this service, confirm the merchant's actual callback/ITN contract and signature rules against the merchant's current iKhokha documentation/account. The existing shared payment adapter's normalized webhook type does not itself carry the observed amount and currency, so the integration must obtain independently verifiable transaction details and reconcile them before setting the evidence flags accepted by this service. Never trust client-side success redirects or a browser-submitted "paid" value.

### IZAKHONO mail transport

The current NODE01 mail engine is a planning/identity tool and reports `PLAN_ONLY`; it is not proof of an operational outbound SMTP service. Connect an authenticated, monitored mail transport under the owned-first mail architecture. Use a FAISReady-branded sender identity only after its mailbox/domain authentication and outbound delivery have been tested. Do not place activation codes in logs, analytics, CRM notes, or support alerts.

### Learner access gate

Course materials must be stored outside the public static web root. Add authenticated learner routes that check an active entitlement on every protected content request. A valid activation code must create/activate a learner account or bind the entitlement to an authenticated account; it must not itself become a permanent course password. The current static-file server does not provide this protection.

### Owner exception alert

A notification failure must create an owner-visible exception and retry/recovery workflow. Do not mark the order fulfilled until email delivery is accepted by the mail transport and the entitlement is active. Recovery must issue a new code and invalidate the old one; it must not replay a code that may have leaked.

## Required end-to-end acceptance tests

1. Valid RE5 R299 ZAR payment → one entitlement → email accepted → learner activates → RE5 content access succeeds.
2. Invalid signature, wrong reference, wrong amount, wrong currency, pending, failed or cancelled payment → no entitlement.
3. Duplicate callback → no duplicate entitlement or email.
4. Email transport failure → pending entitlement, owner exception, no false delivery-success state.
5. Expired, malformed, reused, or over-attempt activation code → rejected.
6. Confirmed refund/reversal → entitlement revoked and protected content blocked.
7. Database restart/failover and backup restore preserve payment, entitlement and audit state.
8. Customer email and one-time code are not exposed in public logs or browser storage.

## Release status

`AUTOMATED_ENTITLEMENT=false` remains in force until the production adapters, protected learner portal, real iKhokha transaction verification, mail delivery, refund path, and end-to-end tests are all complete. No production deployment or payment-route change is made by this change.
