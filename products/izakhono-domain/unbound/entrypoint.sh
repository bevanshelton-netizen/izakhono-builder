#!/bin/sh
set -eu

TRUST_ANCHOR=/var/lib/unbound/root.key
if ! unbound-anchor -a "$TRUST_ANCHOR"; then
  # unbound-anchor returns 1 when it successfully writes a built-in or
  # certificate-updated trust anchor; accept that only if the file exists.
  test -s "$TRUST_ANCHOR" || {
    echo "Unbound DNSSEC trust-anchor initialisation failed" >&2
    exit 1
  }
fi

test -s "$TRUST_ANCHOR" || {
  echo "Unbound DNSSEC trust-anchor file is missing or empty" >&2
  exit 1
}

exec unbound -d -c /etc/unbound/unbound.conf
