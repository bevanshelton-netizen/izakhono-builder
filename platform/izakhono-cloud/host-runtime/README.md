# IZAKHONO CLOUD — Native HOST runtime

`server.ts` is the Node.js/PostgreSQL runtime entrypoint for the IZAKHONO-owned control plane. It binds to loopback by default and refuses non-loopback binding unless the operator explicitly enables it after private-network and FORTRESS review.

## Prepare

1. Provision an IZAKHONO-authorised Linux execution host and private PostgreSQL database. This directory does not provision infrastructure or create accounts.
2. Apply migrations in order from `../migrations/postgres/`.
3. Copy `.env.example` into the host's protected environment/secret manager and set real values there. Never commit secrets or send them through chat.
4. Install this isolated runtime's dependencies with `npm install --omit=dev` for production; the `tsx` launcher is a production dependency so the start command remains available.
5. Create the dedicated `izakhono-cloud` service account and protected `/etc/izakhono/cloud.env` file; keep the environment file readable only by root and the service group.
6. Review `izakhono-cloud.service`, install it under `/etc/systemd/system/`, then enable/start it only on the verified private host. The unit binds to loopback by default and applies systemd sandboxing.
7. Start manually with `npm start` only for local validation.

## Security defaults

- Loopback-only listener by default; no public hostname or port is configured.
- Production requires verified PostgreSQL TLS.
- Bootstrap secret must be at least 40 characters and is read only from the process environment.
- PostgreSQL pool is bounded and uses a five-second connection timeout.
- No provider adapter is loaded. The API can accept and persist requests, but compute remains queued until a separately reviewed executor is injected into a worker process.
- Never expose the bootstrap endpoint on a public interface. Bootstrap once from a trusted local session, store the owner token securely, then restrict or disable bootstrap access at the network layer.

## Status

Source scaffold only. No execution host, database, process supervisor, secret vault, public endpoint, or production deployment is claimed. The systemd unit is a reviewed template, not an installed service.


Database migrations are applied by `npm run migrate` from this directory after setting `CLOUD_DATABASE_URL`; production also requires verified PostgreSQL TLS (`CLOUD_DATABASE_SSL=true`). The runner does not create a database or provision infrastructure.
