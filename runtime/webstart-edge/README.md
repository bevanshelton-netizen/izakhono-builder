# IZAKHONO WebStart Edge Runtime

The active WebStart application-serving path is implemented by three existing server-side Edge Functions; it does not require a developer computer or a dedicated SentinelX host.

- `webstart-site`: public HTML renderer for published site slugs. It supports `?slug=<slug>` and a path suffix. Unpublished or missing sites return a 404 page.
- `webstart-generate`: generates and quality-gates site HTML, then returns the IZAKHONO renderer URL.
- `webstart-publish`: checks authentication, quality score, payment/subscription status, publishes the site record, verifies the public renderer response and rolls back if verification fails.

The runtime uses the existing `public.sites` PostgreSQL table. Published site HTML remains in `generated_html`; only rows with `status='published'` are exposed through the renderer's public-select policy.

## Public URL

`https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/webstart-site?slug=<site-slug>`

## Current acceptance

- Edge Functions deployed: renderer v10, publisher v9, generator v6.
- Public HTTP smoke test: missing slug returned expected 404 HTML.
- No Vercel renderer reference remains in the publisher or generator source.
- No real site record exists in `public.sites` at the time of this deployment, so successful site publication is not yet proven.
- Custom-domain ingress, DNS delegation, trusted TLS and disaster recovery remain separate pending gates.

This is the active online software runtime path. It does not establish that a separately owned container cluster or physical server fleet is deployed.
