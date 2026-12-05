# IZAKHONO HOST — Domain Registration & Transfer Boundary

## Purpose

This document defines how IZAKHONO HOST manages customer domain names without claiming registrar authority that IZAKHONO has not yet established.

## Ownership model

- The customer or documented rights-holding entity is the registrant.
- IZAKHONO HOST is the lifecycle control plane and DNS/hosting operator when authorised.
- A registrar or accredited registrar partner performs domain registration, renewal, transfer and registry-facing operations until IZAKHONO has the required accreditation and registry relationships.
- Registrar credentials and registry access tokens are stored only in an approved server-side secret manager.
- Domain registration, transfer, renewal and deletion are separate, explicitly authorised actions. Creating a customer or domain record is not a purchase order.

## Required lifecycle states

requested → availability_checked → registrant_verified → awaiting_authorisation → registration_pending → registered → dns_configured → delegation_verified → hosting_provisioned → https_verified → accepted.

Terminal or exception states include unavailable, registrant_action_required, payment_required, transfer_pending, expired, suspended, failed and cancelled.

A state transition must carry an audit event, actor, timestamp, provider reference and evidence appropriate to the action. Do not mark a domain registered from an availability lookup or a pending registrar request.

## Registrar adapter contract

A production registrar adapter must provide:

- availability/eligibility lookup for the requested TLD;
- registrant/contact validation and required local-presence checks;
- price, currency, registration term and renewal quote;
- registration and transfer initiation;
- authoritative registration status and registry/registrar reference;
- expiry, renewal, grace-period and redemption status;
- nameserver updates and DNSSEC/DS record operations where supported;
- transfer lock, auth-code and privacy controls;
- webhook or reconciliation support for asynchronous operations.

Adapters must be idempotent, retry-safe, rate-limited and auditable. They must never accept arbitrary registrant data or initiate a charge without an authorised owner/customer action.

## DNS and hosting

Domain registration does not itself make a website live. DNS zone creation, nameserver delegation, A/AAAA/CNAME records, DNSSEC, TLS certificate issuance, site content and public reachability are independently verified. The owned authoritative DNS service must have independent secondary capacity and public resolver evidence before being used as the production nameserver service.

External DNS providers may be used as reversible adapters while the IZAKHONO authoritative DNS service is not yet independently accepted.

## International TLD support

The control plane must treat each TLD's registry policy independently. .com, .net, .org, .tv, .africa, .co.za and other extensions can have different eligibility, contact, pricing, renewal, transfer and dispute rules. Never promise universal availability or a single flat registration price.

## Launch gate

Before selling domain registration to customers, verify:

1. Registrar partner agreement and authority to resell/submit registrations.
2. API credentials and sandbox/live environment separation.
3. TLD coverage, current wholesale/retail pricing and renewal terms.
4. Customer terms, registrant consent, refund/cancellation and dispute processes.
5. POPIA and applicable cross-border data handling for registrant data.
6. Payment reconciliation and renewal-failure notifications.
7. Registrar outage, transfer-out and account recovery procedures.

Until all gates pass, the UI may record requested domains and track externally completed registrations, but it must clearly show registrar actions as pending/manual and must not claim to sell or register domains automatically.
