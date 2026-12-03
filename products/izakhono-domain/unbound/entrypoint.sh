#!/bin/sh
set -eu

TRUST_ANCHOR=/var/lib/unbound/root.key
if [ ! -s "$TRUST_ANCHOR" ]; then
  unbound-anchor -a "$TRUST_ANCHOR"
fi

exec unbound -d -c /etc/unbound/unbound.conf
