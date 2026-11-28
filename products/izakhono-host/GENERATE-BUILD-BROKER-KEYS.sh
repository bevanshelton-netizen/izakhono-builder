#!/usr/bin/env bash
set -euo pipefail
umask 077

OUT_DIR=${1:-./secrets/build-broker}
for command in openssl; do
  command -v "$command" >/dev/null 2>&1 || { echo "Missing required command: $command" >&2; exit 1; }
done
if [[ -e "$OUT_DIR/private-key.pem" || -e "$OUT_DIR/public-key.pem" || -e "$OUT_DIR/admin-token" ]]; then
  echo "Refusing to overwrite existing broker key material in $OUT_DIR" >&2
  exit 1
fi
mkdir -p "$OUT_DIR"
chmod 700 "$OUT_DIR"
TMP_DIR="$OUT_DIR/.generate-$$"
mkdir -m 700 "$TMP_DIR"
cleanup(){ rm -rf "$TMP_DIR"; }
trap cleanup EXIT

openssl genpkey -algorithm ED25519 -out "$TMP_DIR/private-key.pem"
openssl pkey -in "$TMP_DIR/private-key.pem" -pubout -out "$TMP_DIR/public-key.pem"
openssl rand -base64 48 | tr -d '\n' > "$TMP_DIR/admin-token"
chmod 600 "$TMP_DIR/private-key.pem" "$TMP_DIR/admin-token"
chmod 644 "$TMP_DIR/public-key.pem"
mv "$TMP_DIR/private-key.pem" "$OUT_DIR/private-key.pem"
mv "$TMP_DIR/public-key.pem" "$OUT_DIR/public-key.pem"
mv "$TMP_DIR/admin-token" "$OUT_DIR/admin-token"
rmdir "$TMP_DIR"
trap - EXIT
chmod 700 "$OUT_DIR"
printf 'Created broker key material in %s\n' "$OUT_DIR"
printf 'Private key and admin token are mode 0600. Keep them outside Git and backups not approved for secrets.\n'
