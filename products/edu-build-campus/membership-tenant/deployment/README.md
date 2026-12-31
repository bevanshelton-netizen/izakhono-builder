# EDU-BUILD preview deployment record

This is the exact self-contained HTML artifact embedded in the deployed IZAKHONO WebStart route. It is generated from `preview/index.html`, `preview/styles.css` and `preview/app.js`.

Public route: https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/webstart-site?slug=edu-build-institute-shelton-campuses

Renderer: IZAKHONO WebStart, Edge Function version 29. The admin console now manages workplace-partner records only; campus-owned student and staff records are not copied into this membership tenant. The admin console now records a signed-consent reference and the public partner directory safely renders only consented public contact channels. The same renderer now serves the institutional admin console at `https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/webstart-site?slug=edu-build-admin`. It uses a passwordless one-time email link and keeps the access token in sessionStorage only. The API also supports draft membership-plan publication for tenants that explicitly enable subscriptions; EDU-BUILD keeps this feature disabled. The one-time FORTRESS-backed institutional admin claim is available only to a verified account at the configured institutional mailbox.

The route is a static institutional preview. It contains no application forms, student authentication, student records, unverified programme claims or payment actions. The workplace-partner directory reads only active, approved and explicitly consenting partner listings through the public read-only Membership API. The tenant remains pending, so the directory currently returns an empty state.
