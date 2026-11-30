#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
umask 077

fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
echo_disabled=0
restore_echo() {
  if [ "$echo_disabled" -eq 1 ]; then
    stty echo </dev/tty 2>/dev/null || true
    echo_disabled=0
  fi
}
trap restore_echo EXIT
trap 'restore_echo; exit 1' HUP INT TERM
command -v openssl >/dev/null 2>&1 || fail "OpenSSL is required to generate secrets."
command -v docker >/dev/null 2>&1 || fail "Docker is required."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 is required."
command -v htpasswd >/dev/null 2>&1 || fail "htpasswd is required (Apache httpd tools). Install it before bootstrapping."

if [ ! -f .env ]; then
  admin="$(openssl rand -hex 32)"
  node="$(openssl rand -hex 32)"
  {
    printf 'PORT=8080\n'
    printf 'IZ_DATA_DIR=/var/lib/izakhono-containers\n'
    printf 'IZ_ADMIN_TOKEN=%s\n' "$admin"
    printf 'IZ_NODE_ENROLL_TOKEN=%s\n' "$node"
  } > .env
  chmod 600 .env
  printf 'Created .env with unique 256-bit operator and node-enrollment secrets. Store it securely; never commit it.\n'
else
  printf 'Existing .env preserved. Review it and ensure both secrets are unique, random values of at least 32 bytes.\n'
fi

mkdir -p registry/auth
chmod 700 registry/auth
if [ ! -f registry/auth/htpasswd ]; then
  printf 'Registry username: '
  IFS= read -r registry_user
  [ -n "$registry_user" ] || fail "Registry username cannot be empty."
  [ -t 0 ] || fail "Run bootstrap from an interactive terminal to enter registry credentials safely."
  printf 'Registry password (input hidden): '
  stty -echo </dev/tty
  echo_disabled=1
  IFS= read -r registry_password </dev/tty
  restore_echo
  printf '\n'
  [ "${#registry_password}" -ge 20 ] || fail "Use a registry password of at least 20 characters."
  printf '%s\n' "$registry_password" | htpasswd -iB -c registry/auth/htpasswd "$registry_user"
  chmod 600 registry/auth/htpasswd
  unset registry_password
  printf 'Created bcrypt registry credentials. Keep them private.\n'
else
  printf 'Existing registry credentials preserved.\n'
fi

docker compose config >/dev/null || fail "Docker Compose configuration validation failed."
printf '\nBootstrap checks passed. No containers have been started.\n'
printf 'Next: docker compose up -d --build\n'
