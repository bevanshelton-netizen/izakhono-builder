# EDU-BUILD preview deployment record

This is the exact self-contained HTML artifact embedded in the deployed IZAKHONO WebStart route. It is generated from `preview/index.html`, `preview/styles.css` and `preview/app.js`.

Public route: https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/webstart-site?slug=edu-build-institute-shelton-campuses

Renderer: IZAKHONO WebStart, Edge Function version 27. The same renderer now serves an institutional admin console at https://yfawrenhudjomhnglfhq.supabase.co/functions/v1/webstart-site?slug=edu-build-admin. The console uses a passwordless one-time email link, stores the access token only in sessionStorage, and requires the verified institutional mailbox claim. The API also supports draft membership-plan publication for tenants that explicitly enable subscriptions; EDU-BUILD keeps this feature disabled. The one-time FORTRESS-backed institutional admin claim is available only to a verified account at the configured institutional mailbox.

The route is a static institutional preview. It contains no application forms, student authentication, student records, unverified programme claims or payment actions. The workplace-partner directory reads only active, approved and explicitly consenting partner listings through the public read-only Membership API. The tenant remains pending, so the directory currently returns an empty state.
