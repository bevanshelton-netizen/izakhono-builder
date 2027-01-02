#!/bin/sh
set -eu
mkdir -p /run/knot /var/lib/knot /var/lib/knot/zones /var/log/knot
chown -R knot:knot /run/knot /var/lib/knot /var/log/knot
chmod 2770 /run/knot
chmod 2775 /var/lib/knot /var/lib/knot/zones
if [ ! -d /var/lib/knot/confdb ]; then
  runuser -u knot -- knotc -c /etc/knot/knot.conf conf-init
  runuser -u knot -- knotc -c /etc/knot/knot.conf conf-import /etc/knot/knot.conf
fi
exec "$@"
