IzaBusiness — Global Venture Readiness & Investor Outreach module

Route: /izabusiness

This is a separate module inside the existing IZAKHONO Business Engine. It reuses the existing Next.js, React and lucide-react dependencies and does not replace the Business Engine home page.

Current boundaries:
- FX rates are requested from a replaceable same-origin adapter. Fallback rates are explicitly marked indicative and not live.
- Investor records are illustrative sample data, not verified prospects.
- Outreach is draft-only. Local approval does not send email; a server-side sender and audit trail are not configured.
- Fundraising kit generation uses deterministic local templates. No Gemini or other external AI model is called.
- Data remains in browser memory; authentication, tenant isolation and database persistence are production gates.
- Readiness is profile completeness only, not an investment rating, due-diligence opinion or funding guarantee.

Production gates: authenticated roles; approved IZAKHONO persistence layer and row-level access; FX source/timestamp/staleness; IZAKHONO AI adapter; investor provenance and verification; recipient consent; server-side email dispatch with per-message approval, idempotency and immutable audit events; encrypted data room; security, accessibility and end-to-end acceptance.

## Native IZAKHONO workflow connection

Generating the fundraising kit also requests a preview from the existing `/api/venture-plan` endpoint. The response is displayed as the Business Creation Workflow task sequence and its guardrails. This is preview-only: it does not create a workspace, write to the database, submit filings, configure payments, publish content or contact providers. Persisted workspace creation remains behind the existing verified-owner endpoint and is not enabled from this unauthenticated screen.

## Verification

The Business Engine verification workflow runs the venture workflow tests, installs the app dependencies and builds the Next.js application, including the `/izabusiness` route.
