# ALLSPORT TOURS — Experience Surface

**Brand:** ALLSPORT TOURS  
**Tagline:** MORE THAN THE MATCH.  
**Visual direction:** premium editorial sports travel; midnight navy, champagne gold, warm ivory; expressive serif display typography and restrained sans-serif interface copy.

## Pages

- `index.html` — public brand experience, sports, five collections, illustrative destinations and private in-browser journey brief builder.
- `operations.html` — Operations Centre interface preview.
- `customer.html` — customer journey workspace preview.
- `partner.html` — supplier partner workspace preview.

## Design and interaction

- Phone-first responsive layouts, keyboard focus styles, skip links and reduced-motion support.
- Locally available system typography only; no remote font or JavaScript dependencies.
- Original CSS illustration artwork; no external image host dependency.
- Installable PWA manifest and offline public-shell service worker. API routes are explicitly network-only; customer documents and payment data are never cached.
- Public journey brief runs locally in the browser. It does not submit, transmit or persist visitor details.
- The brief is non-binding and cannot create a booking, reservation, supplier commitment or payment.
- Operations metrics are intentionally blank until a real authenticated data source is connected.
- Customer and supplier pages clearly identify themselves as previews; no login credentials or sensitive documents are requested.

## Current activation boundaries

These pages are source previews, not public production routes. Customer, supplier and operations actions require FORTRESS identity, server-side authorization, audit, database service integration, private document storage, production security tests and IZAKHONO HOST acceptance. Payments and bookable inventory remain disabled.

## Local preview

Serve this directory with any local static HTTP server and open `index.html`. The static preview does not require a database or third-party service.
