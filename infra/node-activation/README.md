# IZAKHONO EXECUTION-HOST PREFLIGHT (OPTIONAL)

This package is an optional preflight for a separately approved execution environment used by the container-cluster implementation. It is not NODE01 activation and is not required for the currently operating software-defined NODE01 runtime.

## Run only on an approved execution environment

```bash
sudo bash NODE01-PREFLIGHT.sh
```

The gate checks:

- root administration
- Ubuntu 24.04 LTS or equivalent
- Docker Engine and reachable daemon
- Docker Compose
- at least 40 GiB free root storage
- global IPv4, with IPv6 preferred
- local availability of TCP 22/80/443
- outbound HTTPS/public IPv4 discovery

A PASS means only that this separate execution environment is suitable for the optional container-runtime path. It does **not** create, identify or activate NODE01, and it does **not** mean IZAKHONO production is live.

## Optional container-runtime activation

1. Run this preflight only against an explicitly approved execution environment, never as a test of NODE01 identity.
2. Install/stage the owned runtime package.
3. Start the production Compose stack.
4. Verify Caddy, PostgreSQL, MinIO and Valkey health.
5. Bind approved domains and TLS.
6. Execute external acceptance tests.
7. Configure independent backups and complete restore rehearsal.
8. Add NODE02/NODE03/NODE04 for resilience.

The active NODE01 software runtime remains independent of this optional host path. Production status for any workload must remain `NOT LIVE` until independent acceptance evidence exists.
