# ALLSPORT TOURS — Experience Design System

## Brand position

**ALLSPORT TOURS — MORE THAN THE MATCH.**

The brand is a premium, international sports-travel curator. It should feel like a considered travel journal with the confidence of a global hospitality brand: atmospheric, editorial, precise and welcoming. It must not look like a generic ticket reseller or a sports betting interface.

## Visual language

- Midnight navy and deep ocean blue establish confidence and travel atmosphere.
- Champagne gold is an accent for navigation, hierarchy, highlights and premium details, not a blanket fill.
- Warm ivory provides editorial contrast and readability.
- Serif display typography adds destination-magazine character; locally available system sans-serif typography keeps interfaces fast and dependency-free.
- Large typography, quiet metadata, strong negative space, hairline dividers and restrained motion.
- Original CSS illustrations are used for the stadium, globe/orbit, destination architecture and collection artwork. No remote image host or font service is required.
- All visual art is illustrative and does not imply live event access, venue inventory or supplier contracts.

## Public experience

The home page tells the brand story, introduces the sports, explains the five collections, evokes global destinations and offers a private in-browser journey brief. The brief collects only travel preferences (sport, destination, collection, party size, timing and optional notes), creates a text summary locally and lets the visitor copy it. It has no network submission, analytics payload, account creation or browser persistence.

The five collections retain their intended position:
- Discovery — accessible, shared journeys.
- Comfort — convenience and considered quality.
- Premium — upgraded access and curated experiences.
- Luxury — exceptional hospitality and personal service.
- Bespoke — individually designed journeys.

The experience must always include the city, local culture and destination, regardless of collection.

## Operations Centre

The Operations Centre interface is structured as a command view, not a public marketing page. Its modules cover journey pipeline, owner approvals, suppliers, commercial costing, event/destination research, group travel, traveller readiness, finance, safety and compliance. Until the API and identity boundary are connected, metrics remain blank, records are not fabricated and write actions are not offered.

## Customer workspace

The customer workspace presents the intended journey areas: enquiries and quotes, itineraries, traveller profiles, document readiness, group membership, personal contribution history, support, safety and privacy. It remains closed until FORTRESS login, tenant/record authorization, consent, secure document storage and mobile acceptance pass.

## Supplier workspace

The partner workspace explains the supplier lifecycle: organisation profile, credentials, evidence, rates, availability, quote responses, event rights and performance. It must not imply appointment or ticketing authority. Supplier users may only access their own organisation and assigned requests after server-side scope enforcement is delivered.

## Interaction and accessibility

- Responsive layouts support narrow phone screens through desktop.
- Keyboard-visible focus, skip links, semantic headings and form labels are required.
- Reduced-motion preferences disable non-essential motion.
- Navigation collapses on mobile and closes after link selection.
- The local journey brief announces its result to assistive technology.
- No customer passwords, passport numbers, payment details or sensitive identity documents are requested on preview pages.

## Release boundaries

All four pages are source previews. Public production release requires visual/browser testing, approved content and policy pages, legal/commercial readiness, IZAKHONO HOST deployment, DNS/TLS verification, security review and backup/restore acceptance. Customer and supplier login require FORTRESS integration and negative tenant-isolation tests. Payment initiation and bookable inventory remain disabled until all applicable gates pass.
