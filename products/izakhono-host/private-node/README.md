# IZAKHONO Private Software Node — Bootstrap v1

This is the first software-first local runtime bundle for IZAKHONO HOST. It uses the existing HOST control-plane code on the owner's computer, without purchasing hardware or renting a cloud server.

## Security posture

- Services bind only to `127.0.0.1`; they are not listening on the LAN or public interfaces.
- Containers share an internal Docker network with no external routing.
- The bootstrap generates random credentials locally and writes them to `.env` with restrictive permissions.
- `.env` is not part of this repository. Never commit it, send it in chat, or put secrets in screenshots.
- No remote admin account, tunnel, public DNS, public TLS, or external hosting is configured.
- This is a development/private node, not a production deployment. Keep the computer physically secured and encrypted.

## Start

From this directory, after Docker Engine/Compose and OpenSSL are installed:

```bash
chmod +x bootstrap-private-node.sh
./bootstrap-private-node.sh
```

The script validates Docker/Compose, creates local secrets only if `.env` does not already exist, validates Compose, and starts the stack. It does not install software on the host or make purchases.

## Local endpoints

- HOST runtime health: http://127.0.0.1:18080/health
- PostgreSQL: 127.0.0.1:15432
- MinIO console: http://127.0.0.1:19001
- Valkey: 127.0.0.1:16379

These endpoints are reachable only from the same computer by default.

## Stop and remove

```bash
docker compose --env-file .env -f compose.private.yml down
```

To remove containers but preserve data, do not add `-v`. Removing volumes destroys local data; back it up first.

## Important

The enrolled owner laptop `LAPTOP-EM9PHP6R` was last observed offline by the remote management agent. This package is committed to the software repository; it has not yet been run on that laptop. Reconnect the laptop and execute the bootstrap locally when ready. Do not mark NODE01 or any physical host as live until runtime health, local access, backup/restore, and security checks are evidenced.
