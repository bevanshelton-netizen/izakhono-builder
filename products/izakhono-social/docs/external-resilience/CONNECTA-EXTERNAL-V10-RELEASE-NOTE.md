# CONNECTA external bridge — deployed snapshot v10

This file records the exact Edge Function source retrieved from the active Supabase deployment on 2026-12-17.

- Supabase project: `yfawrenhudjomhnglfhq`
- Function: `connecta-external`
- Deployment version: `10`
- Deployment status: `ACTIVE`
- Deployment source SHA-256: `6744ceae72aa75731e6d9cbf716b0a9348724b18ee33cf5071d757073690d8cf`
- JWT verification: `false` (existing configuration; function performs its own authentication)

## Security change recorded in v10

- Registration and login responses no longer return the session token in JSON.
- Browser code no longer stores the session token in `sessionStorage`.
- Browser requests use same-origin credentials so the existing HTTP-only session cookie is used.
- Logout no longer attempts to remove a browser-stored token.

This is an audit snapshot of the deployed transition bridge, not a declaration that the canonical IZAKHONO-owned runtime is deployed or production-certified. External registration/login/`me`/logout testing, public HTTPS verification, four-node runtime certification, DNS/TLS/EDGE evidence and rollback proof remain separate release gates.

The prior `connecta-external-v8.ts.txt` snapshot is intentionally retained as historical evidence.
