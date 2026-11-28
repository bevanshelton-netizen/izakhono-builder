# IZAKHONO Corporate Website

## Route and separation

The corporate public website is served from `public/izakhono/index.html` at the static route `/izakhono/`. It is deliberately separate from the IZAKHONO BUILDER application at `public/index.html` and from all product-specific websites.

The corporate website represents the IZAKHONO company and its two business lines:

1. **IZAKHONO Products** — the distinct portfolio of IZAKHONO-developed products and capabilities.
2. **IZAKHONO Business Solutions** — customer-facing discovery, implementation and support engagements.

The corporate site may describe portfolio capabilities, but it must not collapse product identities, imply that all products are generally available, or substitute for product-specific terms, onboarding or status pages.

## Information architecture

- Home / company positioning
- Two business lines
- Customer solution catalogue
- Product portfolio overview
- Delivery approach
- Operating principles
- Project enquiry brief

## Enquiry behaviour and privacy boundary

The current project enquiry is a **client-side brief generator**, not a connected submission form.

- Required fields validate in the browser.
- The user can optionally select supporting files; only their names are added to the generated brief. File contents are not uploaded.
- Submitting generates a downloadable text brief locally.
- The user reviews the brief and chooses how to share it.
- The page does not send enquiry data to a server, store it in a database, create a CRM lead or trigger an email.
- Do not describe this flow as a live contact form or claim that IZAKHONO has received a lead.
- Do not ask users to include passwords, identity numbers, payment details or confidential customer records.

A future server-backed intake must be separately implemented with explicit privacy notice, lawful processing basis, secure transport, server-side validation, anti-abuse controls, retention rules, access controls, audit trail, attachment scanning/storage and a verified delivery destination. It must provide a clear success/failure result and must not imply receipt until the backend confirms it.

## Content and claims governance

- No fabricated customers, logos, testimonials, case studies, certifications, performance metrics, uptime or 24/7 service claims.
- Product cards use a neutral portfolio-capability label. Availability and maturity must be confirmed separately.
- Business solution services are scoped per engagement. Pricing, timing, support windows and service levels require a written proposal.
- Describe customer ownership, data portability and provider reversibility as design principles; bind specific commitments in each customer agreement.
- Use the smallest coherent solution and assess existing systems before proposing replacement.

## Experience and accessibility

The page is responsive and mobile-first, uses semantic sections and labelled form fields, supports keyboard navigation, includes a skip link and mobile navigation state, and respects reduced-motion preferences. The hero illustration is CSS-based and does not require a third-party image service or WebGL.

## Release status

This is a repository implementation on a review branch. It is not deployed or production-accepted by virtue of being committed. Public availability requires the normal build, security, routing, privacy, accessibility and customer acceptance checks.
