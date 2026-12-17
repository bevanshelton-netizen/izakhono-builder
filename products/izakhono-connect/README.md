# IZAKHONO CONNECT

Cross-platform communication foundation for Android, iPhone/iPad, web/PWA and future desktop clients.

## Current foundation

- Supabase authentication and profile bootstrap
- Direct and group-ready conversation model
- Realtime messaging
- Offline outbox and reconnect flush
- Delivery/read receipts
- Browser voice/video calling via WebRTC
- Realtime call signaling
- PWA manifest, icon and service worker
- Row-level security for conversations, members, messages, profiles, presence, receipts and calls

## Security boundary

The browser uses the Supabase publishable key only. Authorization is enforced by Postgres RLS and authenticated RPCs. Private-message end-to-end encryption is not claimed until an audited protocol/library is integrated and verified.

## Production hardening still required before claiming full telecom-grade readiness

- TURN infrastructure for restrictive NATs
- Push notification credentials and delivery verification
- Media upload/storage policy and attachment UX
- Native Android/iOS signing and store release credentials
- Automated integration tests across real devices/networks

The architecture is deliberately provider-reversible so these dependencies can be replaced by IZAKHONO-owned infrastructure as it matures.

## Contact privacy and abuse controls

The CONNECT contact flow uses an opt-in email-discovery model. Profiles are not discoverable by email unless the account holder enables the setting in the application. Lookup responses are intentionally generic to avoid confirming whether an undiscoverable account exists.

- First-time contact creates a pending request; it does not create a conversation.
- Only the recipient can accept or decline a pending request.
- A direct conversation is created only after acceptance.
- Users can block and unblock other accounts, and submit a user report.
- Direct-message, profile, presence, membership and conversation RLS checks enforce block relationships.
- Email lookup is rate-limited to 10 attempts per user per hour; report submission is limited to 5 per user per day.
- Contact request, block, report and rate-event tables are RLS-enabled and have no direct anon/authenticated table grants. The client uses authenticated RPCs.
- Internal block/membership helpers live in the non-public `connect_private` schema. They are not intended as client-facing endpoints.
- The legacy `connect_find_user` and `connect_create_direct` RPCs have had authenticated execution revoked.

Migration files:
- `supabase/migrations/20261217050000_contact_request_privacy.sql`
- `supabase/migrations/20261217053000_connect_rls_recursion_guard.sql`

The UI adds email discoverability controls, incoming/outgoing request management, accept/decline, block/report actions, and unblock management. The service-worker cache is versioned to include the new script.

## Verification boundary

The database migration is applied to the connected Supabase project and its grants, RLS flags, helper permissions and legacy RPC revocations were checked. JavaScript syntax checks passed for `app.js` and `contact-privacy.js`.

A complete authenticated two-account integration test (request → recipient acceptance → messaging → block → message denial → unblock) remains required before this feature is described as fully production-certified. The current project had zero CONNECT profiles at the time of the migration, so no real user-to-user test accounts were available. This project does not claim end-to-end encryption.
