# IZAKHONO MARKETING OS™

Owned-first advertising and marketing operating system for IZAKHONO.

## Product boundary

IZAKHONO MARKETING OS combines:

- AD MAKER — high-conversion creative generation
- AD INTELLIGENCE — positioning, audience, offer and hook strategy
- CREATIVE FACTORY — static, social, video, audio, print and campaign variants
- CAMPAIGN ENGINE — funnel and multi-channel campaign assembly
- SOCIAL COMMAND — scheduling, publishing and analytics through IZAKHONO-owned services
- PAID ADS COMMAND — paid-media workflows and optimisation interfaces
- ANALYTICS — performance, creative scoring and attribution
- BRAND OS — brand rules, assets, offers and approved messaging
- AI MARKETING AGENT — one-workflow execution from product to campaign

## Owned-first rule

The application, identity, data model, campaign records, scheduler, orchestration, analytics, audit trail and customer workflow belong to IZAKHONO infrastructure. Native IZAKHONO adapters are the default. External social networks are destinations, not infrastructure providers. Third-party publishing or analytics connectors are optional, replaceable and separately authorised.

Primary target: IZAKHONO-owned software infrastructure.
Security boundary: FORTRESS.
Backups: IZAKHONO-owned backup infrastructure.

## Publishing and approval

- Distribution plans default to the owned adapter.
- Social publishing requires an explicit approval record.
- A queued or adapter-ready job is not proof that a social network accepted or published it.
- Network credentials must be stored in the server-side secret store and never exposed to the browser.
- Retries must be idempotent and provider responses must be reconciled before a job is marked published.
- Network API permissions, app reviews and account authorisations remain explicit prerequisites for each external destination.

## Native endpoints

- GET /marketing-os/health
- GET /marketing-os/owned
- POST /marketing-os/campaign

The campaign endpoint accepts brand, product, audience, offer, objective, channel and voice and returns a structured campaign package with headline, primary copy, CTA, score, deliverables and funnel.

## Deployment

Deploy through the IZAKHONO infrastructure pipeline. External development or staging services are not architectural dependencies and must not be treated as proof of production readiness.
