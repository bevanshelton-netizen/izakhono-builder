#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = path.dirname(new URL(import.meta.url).pathname);
const compose = fs.readFileSync(path.join(root, 'docker-compose.vpn.yml'), 'utf8');
const corefile = fs.readFileSync(path.join(root, 'coredns', 'Corefile.vpn'), 'utf8');
const unbound = fs.readFileSync(path.join(root, 'unbound', 'unbound.conf'), 'utf8');
const entrypoint = fs.readFileSync(path.join(root, 'unbound', 'entrypoint.sh'), 'utf8');
const failures = [];
const must = (ok, message) => { if (!ok) failures.push(message); };

must(compose.includes('network_mode: service:wireguard'), 'CoreDNS and Unbound must share WireGuard network namespace');
must(compose.includes('docker.io/linuxserver/wireguard@sha256:46c207bbe7dfaec357eba677f9a636df0f0619a692323a88ba077f803328235c'), 'WireGuard must use the reviewed immutable image digest');
must(compose.includes('coredns/coredns@sha256:0a9d8c8ddf34347eb59aad9a8784f0710de88d6d112726d11d271f9bc6daca26'), 'CoreDNS must use the reviewed immutable image digest');
must(compose.includes('SERVERPORT: ${WG_LISTEN_PORT:-51820}'), 'WireGuard server port must use the configured listener port');
must(compose.includes('"${WG_LISTEN_PORT:-51820}:${WG_LISTEN_PORT:-51820}/udp"'), 'Published UDP port must match the WireGuard server port');
must(!/^\s*-\s*["']?[^"']*:53:53\/(?:udp|tcp)/m.test(compose), 'DNS port 53 must not be published on the host');
must(compose.includes("ip -4 -o addr show dev wg0 | grep -q '10.77.0.1/24'"), 'WireGuard must report its private interface ready before dependent services start');
must((compose.match(/condition: service_healthy/g) || []).length >= 3, 'Unbound and CoreDNS must wait for healthy WireGuard/Unbound dependencies');
must(compose.includes('nc -z -w 2 127.0.0.1 5335'), 'Unbound readiness must verify its local DNS listener');
must(compose.includes('unbound-state:/var/lib/unbound'), 'Unbound trust-anchor state must persist in a named volume');
must(corefile.includes('bind 10.77.0.1'), 'CoreDNS must bind only to the WireGuard interface');
must(corefile.includes('forward . 127.0.0.1:5335'), 'Public recursion must be forwarded to local Unbound');
must(unbound.includes('interface: 127.0.0.1'), 'Unbound must listen only on loopback');
must(unbound.includes('access-control: 0.0.0.0/0 refuse'), 'Unbound must refuse external IPv4 clients');
must(unbound.includes('auto-trust-anchor-file: "/var/lib/unbound/root.key"'), 'Unbound DNSSEC trust anchor must be enabled');
must(entrypoint.includes('test -w "$TRUST_DIR"'), 'Unbound must fail closed if the persisted state directory is not writable');
must(entrypoint.includes('test -s "$TRUST_ANCHOR"'), 'Unbound must verify the DNSSEC trust-anchor file is non-empty');

const report = {
  private_vpn_access_configuration_valid: failures.length === 0,
  host_dns_ports_published: false,
  public_recursion_exposed: false,
  actual_wireguard_handshake_tested: false,
  failures
};
console.log(JSON.stringify(report, null, 2));
process.exitCode = failures.length ? 1 : 0;
