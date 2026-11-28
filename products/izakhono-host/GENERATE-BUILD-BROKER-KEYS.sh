#!/usr/bin/env bash
set -euo pipefail
umask 077

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
OUT_DIR=${1:-"$SCRIPT_DIR/secrets/build-broker"}
PARENT_DIR=$(dirname "$OUT_DIR")
command -v openssl >/dev/null 2>&1 || { echo "Missing required command: openssl" >&2; exit 1; }
if [[ -e "$OUT_DIR" ]]; then
  echo "Refusing to overwrite existing broker key directory: $OUT_DIR" >&2
  exit 1
fi
mkdir -p "$PARENT_DIR"
TMP_DIR="$PARENT_DIR/.build-broker-keys-$$"
mkdir -m 700 "$TMP_DIR"
cleanup(){ rm -rf "$TMP_DIR"; }
trap cleanup EXIT

openssl genpkey -algorithm ED25519 -out "$TMP_DIR/private-key.pem"
openssl pkey -in "$TMP_DIR/private-key.pem" -pubout -out "$TMP_DIR/public-key.pem"
openssl rand -base64 48 | tr -d '\n' > "$TMP_DIR/admin-token"
chmod 600 "$TMP_DIR/private-key.pem" "$TMP_DIR/admin-token"
chmod 644 "$TMP_DIR/public-key.pem"
mv -T "$TMP_DIR" "$OUT_DIR"
trap - EXIT
chmod 700 "$OUT_DIR"
printf 'Created broker key material in %s\n' "$OUT_DIR"
printf 'Private key and admin token are mode 0600. Keep them outside Git and backups not approved for secrets.\n'
