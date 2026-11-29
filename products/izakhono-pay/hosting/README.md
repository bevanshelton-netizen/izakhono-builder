# I-Pay — self-hosted web frontend

This package serves the I-Pay public website and merchant entry page from an OCI container using Nginx. It is portable across Linux hosts with Docker Engine and the Compose plugin. It does not require Vercel or a proprietary hosting build system.

## Included public assets

- `index.html` — public homepage
- `merchant.html` — merchant entry/control page
- `benefits.html`, `holiday.html`, `rewards.html` — public product pages
- `privacy.html`, `terms.html` — public legal pages
- `styles.css`, `robots.txt` — public site assets

The operational evidence page (`ops-evidence.html`) is deliberately excluded. It must never be exposed by the public web container.

## Scope and boundaries

- Binds to loopback on host port `8088` by default; it is not exposed directly to the public internet.
- Expects a separately managed TLS reverse proxy / edge to terminate HTTPS and forward to `127.0.0.1:8088`.
- The merchant page continues to call the existing I-Pay Supabase Merchant API. This frontend deployment does not migrate Supabase Auth, Postgres, Edge Functions, secrets, DNS, or provider integrations.
- The existing Supabase project and records remain in place.
- Keep the payment launch gate closed. Frontend availability does not enable live payments or establish iKhokha production readiness.

## Build and run

From this directory on the target Linux host:

```bash
docker compose -f compose.yml config
docker compose -f compose.yml up -d --build
docker compose -f compose.yml ps
curl --fail http://127.0.0.1:8088/health
curl --fail http://127.0.0.1:8088/
curl --fail http://127.0.0.1:8088/merchant.html
curl --fail http://127.0.0.1:8088/privacy.html
curl --fail http://127.0.0.1:8088/terms.html
```

Optional host port override: set `IZAKHONO_PAY_PORT` in the host's protected environment before running Compose.

## Cutover requirements

1. Confirm an existing IZAKHONO-controlled cloud runtime host is available. Do not provision or purchase a new host without explicit cost approval.
2. Verify the host OS, Docker Engine, Compose plugin, firewall and backup/recovery posture.
3. Deploy this container and verify health and every included page over loopback.
4. Configure the approved TLS reverse proxy and DNS at the authoritative DNS provider.
5. Test merchant authentication, API access, error handling, browser security and mobile layouts.
6. Only after all checks pass, change the public DNS target. Keep the previous deployment available for rollback.
7. Re-run the payment launch gates independently; frontend availability is not authorisation to move money.

## Rollback

Keep the previous immutable image or release available. Revert the Compose image/build revision to the last verified release, run `docker compose up -d`, and verify `/health` and the public pages before restoring traffic.

## Image pinning

The Dockerfile pins the Nginx base image by immutable SHA-256 digest. Update it only through a reviewed dependency refresh, rebuild, and the full container acceptance workflow; do not use a mutable tag as a production release identity.
