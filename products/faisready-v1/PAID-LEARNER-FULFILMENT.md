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

A portable PostgreSQL migration has been added at `products/izakhono-super-engine/sql/008_faisready_learner_entitlements.sql`. It defines payment-linked entitlements, notification state, activation rate limits, audit events, and atomic create/activate/revoke/notification-state functions. A `PostgresFaisReadyLearnerStore` adapter now calls those functions through an injected PostgreSQL query pool; no external database vendor is hardwired. The migration and adapter have NOT been applied or connected to any live database. Review, backup, migration, database-role grants and restore testing are still required.

Implement the store adapter on the IZAKHONO-owned authoritative runtime/database. It must provide:

- atomic unique constraint on `paymentReference`;
- `createPendingEntitlement` that is idempotent and never overwrites an existing entitlement;
- durable states for pending activation, notification sent, notification failed, active, and revoked;
- `consumeActivationCode` as one atomic operation: match email + digest, enforce expiry and attempt limit, consume exactly once, and activate only the course recorded on the entitlement;
- `revokeByPaymentReference` to immediately block the relevant course entitlement after a confirmed refund/reversal;
- audit timestamps and immutable payment/order references;
- backups and tested restore.

The store must not be implemented with browser localStorage, process memory, or an ephemeral filesystem.

### iKhokha payment adapter

The official iK Pay API guide documents a signed webhook containing `paylinkID`, `status`, `externalTransactionID` and `responseCode`. It also documents server-side payment-status lookup endpoints whose response includes the payment-link ID, status and amount in minor units. The webhook alone does not contain amount or currency.

The integration must verify the callback signature using the exact callback path and raw payload rules in the merchant's current documentation, match both the external transaction reference and paylink ID to the server-created order, then perform an authenticated server-to-server status lookup and verify the returned amount against the immutable order. The published status response schema does not list a currency field; currency must therefore be established through an independently available merchant/settlement record before the `currencyMatched` evidence flag can be set. If that evidence is unavailable, fulfilment remains blocked. Never trust client-side success redirects or a browser-submitted "paid" value.

Official reference: https://developer.ikhokha.com/overview

### IZAKHONO mail transport

A safe HTML + plain-text learner access email template now exists at `learner-access-email.mjs`; it escapes course labels, requires an HTTPS activation URL, and includes the one-time code and expiry. It is a template only, not an outbound mail sender.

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

The activation-code digest now uses HMAC-SHA-256 with the server-only pepper, and the fulfilment boundary requires the approved iKhokha provider plus an exact paylink ID match. The automated test fixture covers those additional checks.

`AUTOMATED_ENTITLEMENT=false` remains in force until the production adapters, protected learner portal, real iKhokha transaction verification, mail delivery, refund path, and end-to-end tests are all complete. No production deployment or payment-route change is made by this change.


## Notification recovery and owner exceptions

A failed learner email is recorded as an owner exception. The exception queue is stored in PostgreSQL and can be read through the bounded `faisready_list_open_owner_exceptions` function by the trusted owner service. It records only the exception class and payment/entitlement references, never the activation code.

A controlled retry is allowed only while the entitlement is pending activation and its notification state is failed. The database atomically replaces the old activation-code digest, resets its attempt counter and increments a recovery version. The recovery message carries an idempotency key; the production mail adapter must enforce idempotency for that key and return a provider message identifier. The owner exception is resolved only after the notification is marked sent.

Important limitation: a provider's idempotency behaviour and its delivery receipts must be verified against the actual mail service contract before production use. A successful API acceptance is not proof of inbox delivery. If the database cannot confirm the sent transition, the exception must remain visible for owner reconciliation; do not silently mark it delivered.


## IZAKHONO Mail API adapter boundary

FAISReady now has a notifier adapter that submits the rendered learner message to the IZAKHONO Mail API with the entitlement-specific idempotency key. A queued (HTTP 202) response is not treated as sent. The adapter polls the tenant- and app-scoped message-status endpoint and returns success only after the durable mail worker records SMTP acceptance by the receiving mail server. Permanent SMTP rejection is definitive and can enter the controlled code-rotation recovery path; a timeout, missing status receipt or idempotency conflict remains ambiguous and must not rotate the code automatically.

The Mail API status endpoint requires the `mail:read` scope in addition to `mail:transactional`. It returns only message ID, lifecycle status and event timestamps; it never returns message bodies, activation codes, recipients or raw provider responses.

Required FAISReady runtime configuration (secrets supplied only through the authorised secret manager):
- `FAISREADY_MAIL_API_URL` — HTTPS IZAKHONO Mail API origin.
- `FAISREADY_MAIL_API_TOKEN` — app-scoped token with `mail:transactional` and `mail:read`.
- `FAISREADY_MAIL_FROM` — verified FAISReady sender identity.
- `FAISREADY_ACTIVATION_URL` — public HTTPS learner activation URL.

SMTP acceptance means the receiving mail server accepted the message; it does not prove inbox placement or that the customer read it. The adapter and status endpoint are code-level integration only until configured and tested against the authorised owned mail runtime.


## iKhokha + settlement release adapter

`faisready-payment-release.mjs` is the strict boundary between the verified iKhokha event/status adapter, the deterministic IZAKHONO PAY settlement matcher and learner fulfilment. It requires a signed event, authoritative PAID status, exact order/paylink/reference/amount matches, and a uniquely matched FAISReady settlement record with the exact amount, ZAR currency, settlement timestamp and deterministic fingerprint. The documented iKhokha status response does not contain currency; the matched settlement record supplies that independent currency evidence.

This module does not ingest or verify a raw iKhokha webhook, import a merchant settlement statement, or create settlement evidence. It can release an entitlement only after those upstream systems supply their verified records. The current iKhokha webhook still reports settlement reconciliation pending and `fulfilment_released=false`; therefore this adapter is not yet connected to a live release path.


## Learner identity and protected course materials

The learner identity is isolated in the dedicated IZAKHONO Core project `faisready-learners`; the existing FAISReady owner project remains signup-disabled. The provisioning script stores a separate learner project key in the protected runtime environment. Learners can create/sign in to a Core account, but signup alone grants no course access.

Activation now requires the authenticated Core learner ID and the email address returned by Core Auth. The activation transaction binds that identity to the entitlement. The protected course gate checks the active entitlement against that exact learner ID and course ID; refunds revoke the entitlement and therefore remove access. Course files are read only from a private, manifest-listed directory outside the public web root. Path traversal and symlink escape are rejected.

The auth client, learner portal service, private file-store boundary and PostgreSQL learner binding are covered by tests. The static site now includes the learner portal page and relative API calls, but the public edge has not yet been configured to route `/api/learner/*` to the private API container. The API container is not deployed, the learner Core project has not been provisioned in production, and no course-material manifest/files have been installed in the private content root. Do not expose course PDFs or downloads in the public static asset directory.


## Learner API deployment boundary

The learner API is a separate Node 22 service image (`Dockerfile.learner`) with its own pinned PostgreSQL client dependency. It uses IZAKHONO Core Auth for learner sign-up/sign-in and stores access/refresh tokens only in Secure, HttpOnly, SameSite cookies. The browser portal does not place credentials in localStorage or sessionStorage. The API exposes activation, course listing, sign-out and protected content download routes.

The static site links to `/learner.html`; the authorised edge must route `/api/learner/*` to the private learner API service over the internal network. The learner API must not be exposed directly without HTTPS termination, exact-origin allowlisting and the private PostgreSQL/Core Auth network path. The course manifest and files must be mounted read-only outside the public static asset root. No reverse-proxy route, container, secret, database grant, course file or public API deployment has been activated by this code change.


The sample private content manifest is `course-manifest.example.json`. It is a schema example only; the referenced PDF is not included. Replace the relative path with the approved course file installed under the private content root before enabling downloads.


## SMTP acceptance persistence failure

The IZAKHONO mail worker now distinguishes a transport acceptance from subsequent event-store/queue bookkeeping. If the receiving MX has accepted a message but the acceptance event cannot be durably recorded, the worker archives the job (or acknowledges it as a fallback), does not mark it definitively failed, and does not intentionally retry it. FAISReady's status poll then remains ambiguous if no durable acceptance receipt exists, creating an owner-review exception without rotating the activation code. If the acceptance event was persisted but the later `mail.delivered` event write fails, the durable acceptance remains authoritative. This avoids invalidating a code that may already have reached the learner.


A cross-module simulated RE5 journey test now exercises the strict payment-release adapter, fulfilment engine, SMTP acceptance contract, Core learner identity, one-time activation, protected course download and refund revocation as one sequence. It uses test doubles and is not a live merchant or customer transaction.


The learner API now runs a bounded background reconciliation every 60 seconds. If a message initially times out but later receives durable SMTP acceptance, the service marks the notification sent and resolves the corresponding exception without rotating the learner code. A later definitive bounce/failure marks the notification failed and updates the owner exception detail, leaving controlled recovery to an owner. The job never treats a queued message as sent and never generates a replacement code.


If transient SMTP/network retries are exhausted, IZAKHONO Mail records a deferred/unknown outcome rather than a definitive failure. A timeout after a remote server may have accepted the message is not safe evidence for rotating the activation code. Such cases remain in the owner-review queue until a durable acceptance or definitive bounce/failure event can be established.


The owner portal now displays open learner email-delivery exceptions without exposing activation codes or customer message bodies. A retry button is enabled only for a confirmed failed/bounced outcome and requires an owner-authenticated confirmation. The static web runtime proxies the owner exception API to the private learner API over the internal service network.
