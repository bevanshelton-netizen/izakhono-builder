# IZAKHONO PAY — self-hosted web frontend

This package serves the IZAKHONO PAY homepage and merchant control page from an OCI container using Nginx. It is portable across any Linux host with Docker Engine and the Compose plugin. It does not require Vercel.

## Scope and boundaries

- Serves `index.html` and `merchant.html` from this product directory.
- Binds to loopback on host port `8088` by default; it is not exposed directly to the public internet.
- Expects a separately managed TLS reverse proxy / edge to terminate HTTPS and forward to `127.0.0.1:8088`.
- The merchant page continues to call the existing IZAKHONO PAY Supabase Merchant API. This frontend migration does not migrate Supabase Auth, Postgres, Edge Functions, secrets, DNS, or provider integrations.
- Keep the payment launch gate closed. This package does not enable live payments or claim iKhokha production readiness.

## Build and run

From this directory on the target Linux host:

```bash
docker compose -f compose.yml config
docker compose -f compose.yml up -d --build
docker compose -f compose.yml ps
curl --fail http://127.0.0.1:8088/health
curl --fail http://127.0.0.1:8088/
```

Optional host port override: set `IZAKHONO_PAY_PORT` in the host's protected environment before running Compose.

## Cutover requirements

1. Confirm an existing IZAKHONO-controlled cloud runtime host is available. Do not provision or purchase a new host without explicit cost approval.
2. Verify the host OS, Docker Engine, Compose plugin, firewall and backup/recovery posture.
3. Deploy this container and verify health and both pages over loopback.
4. Configure the approved TLS reverse proxy and DNS at the authoritative DNS provider.
5. Test merchant authentication, API access, error handling, browser security and mobile layouts.
6. Only after all checks pass, change the public DNS target. Keep the previous deployment available for rollback.
7. Re-run the payment launch gates independently; frontend availability is not authorisation to move money.

## Rollback

Keep the previous immutable image or release available. Revert the Compose image/build revision to the last verified release, run `docker compose up -d`, and verify `/health` and the homepage before restoring public traffic.

## Image pinning

The Dockerfile currently references the official Nginx Alpine tag for local build portability. Before production release, resolve and pin the approved Nginx base image by immutable SHA-256 digest, record the digest in the release evidence, and rebuild. Do not treat a mutable tag as a production release identity.
