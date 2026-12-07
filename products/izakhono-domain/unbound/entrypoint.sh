#!/bin/sh
set -eu

TRUST_DIR=/var/lib/unbound
TRUST_ANCHOR="$TRUST_DIR/root.key"

# A pre-existing named volume may obscure the image's directory ownership.
# Fail closed rather than silently disabling DNSSEC anchor persistence.
test -d "$TRUST_DIR"
test -w "$TRUST_DIR" || {
  echo "Unbound state volume is not writable by the unbound runtime user" >&2
  exit 1
}

if ! unbound-anchor -a "$TRUST_ANCHOR"; then
  # Exit 1 can mean the built-in or certificate-updated anchor was written.
  test -s "$TRUST_ANCHOR" || {
    echo "Unbound DNSSEC trust-anchor initialisation failed" >&2
    exit 1
  }
fi

test -s "$TRUST_ANCHOR" || {
  echo "Unbound DNSSEC trust-anchor file is missing or empty" >&2
  exit 1
}
test -w "$TRUST_ANCHOR" || {
  echo "Unbound DNSSEC trust-anchor file is not writable by the runtime user" >&2
  exit 1
}

exec unbound -d -c /etc/unbound/unbound.conf
