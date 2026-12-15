# IZAKHONO ONE deployment acceptance

## Published control-plane releases

- ONE HUB: `izakhono-one-hub`, version 25.
- IZAKHONO Gateway: `izakhono-gateway`, version 21.
- ONE ecosystem service registry entry: `one-ecosystem`, contract v1.
- Git source: `products/izakhono-one-ecosystem/`.

## Public smoke tests

Run from an Internet-connected environment:

```bash
BASE='https://yfawrenhudjomhnglfhq.supabase.co/functions/v1'
curl -fsS "$BASE/izakhono-one-hub/health"
curl -fsS "$BASE/izakhono-one-hub/manifest"
curl -fsS "$BASE/izakhono-one-hub/api/market-position"
curl -fsSI "$BASE/izakhono-one-hub/ecosystem"
curl -fsSI "$BASE/izakhono-gateway?app=one"
```

Expected outcomes:
- health JSON identifies ONE HUB version 25 and explicitly leaves full production acceptance unverified;
- manifest includes Super Account, Growth Exchange, Business AI, FORTRESS, Merchant and Global;
- market-position JSON returns the SME and institutional audiences, differentiators and launch order;
- ecosystem route returns HTTP 200 with HTML;
- gateway route returns HTTP 302 to the ecosystem page.

## NODE01 software runtime gate

NODE01 is a logical software identity. It must be bound to a separately managed, reachable execution environment. The database currently records a control-plane heartbeat but `worker_status=not-attached`, `execution_status=control-plane-only`, and `public_status=not-live`.

Production promotion remains blocked until:
1. a software worker is registered in the ONE node registry;
2. a separate execution environment is bound and reports a fresh authenticated heartbeat;
3. the worker can claim and complete a harmless, idempotent test job;
4. build, test, artifact-signing and release evidence is recorded;
5. DNS, TLS, backup/restore, security and end-to-end acceptance pass.

Do not treat a repository commit, an active Edge Function deployment, or a control-plane heartbeat as proof of a production workload or public custom-domain deployment.

## Security and regulatory gates

- Keep all funds with authorised financial institutions/payment providers.
- Do not enable deposit-taking, lending, regulated FX or insurance decisions without the required authorisations.
- FORTRESS high-impact actions require documented policies, human review and appeal.
- Review existing Supabase security warnings before production promotion, especially SECURITY DEFINER execution grants and leaked-password protection.
- No behavioural profiling, advertising IDs or cross-site tracking.