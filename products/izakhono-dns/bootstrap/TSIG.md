# Authenticated zone transfer gate

NS1 and NS2 must not use unauthenticated AXFR/IXFR in production. The current NS1 bootstrap intentionally sets `allow-transfer { none; }` and the NS2 bootstrap documents that authenticated transfer is still required.

Before enabling a secondary in production, provision a TSIG key out-of-band and configure matching `key`/`allow-transfer`/`masters` statements on both hosts. Never commit the shared secret to Git, environment examples, CI logs, or activation receipts.

## Existing BIND secondary installer

The secondary bootstrap now fails closed unless the operator supplies:
- `IZAKHONO_DNS_TSIG_KEY_NAME` (defaults to `izakhono-xfr`);
- `IZAKHONO_DNS_TSIG_SECRET` (base64-encoded HMAC-SHA256 secret, supplied out-of-band);
- `IZAKHONO_DNS_MASTER_IP` (the actual primary address).

The installer writes the key into a root-owned, bind-group-readable file under `/etc/bind`, configures the master reference with the matching key, and never writes the secret into its activation receipt. The primary must be configured with the exact same key and permitted secondary address before transfers can succeed. This installer does not itself prove that a transfer has occurred.
