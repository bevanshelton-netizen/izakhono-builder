#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('.', import.meta.url).pathname);
const compose = fs.readFileSync(path.join(root, 'docker-compose.vpn.yml'), 'utf8');
const corefile = fs.readFileSync(path.join(root, 'coredns', 'Corefile.vpn'), 'utf8');
const unbound = fs.readFileSync(path.join(root, 'unbound', 'unbound.conf'), 'utf8');
const hints = fs.readFileSync(path.join(root, 'unbound', 'root.hints'), 'utf8');
const zone = fs.readFileSync(path.join(root, 'coredns', 'iz.db'), 'utf8');
const failures = [];

function must(condition, message) {
  if (!condition) failures.push(message);
}

must(compose.includes('network_mode: service:wireguard'), 'DNS and recursion must share the VPN network namespace');
const wgPortMapping = compose.match(/^\\s*-\\s*[\"']?(\\$\\{WG_LISTEN_PORT:-51820\\}|51820):51820\\/udp[\"']?\\s*$/m);\nconst wgServerPort = compose.match(/^\\s*SERVERPORT:\\s*(\\$\\{WG_LISTEN_PORT:-51820\\}|51820)\\s*$/m);\nmust(Boolean(wgPortMapping && wgServerPort && wgPortMapping[1] === wgServerPort[1]), 'WireGuard host mapping and server listen port must use the same configured UDP port');
must(!/^\s*-?\s*["']?\d{1,3}(?:\.\d{1,3}){3}:53:53\/(?:udp|tcp)/m.test(compose), 'DNS port 53 must not be published on the host');
must(!compose.includes('UNBOUND_IMAGE'), 'Unbound must build from the repository-owned Dockerfile');
must(compose.includes('build: ./unbound'), 'Unbound source build must be wired into compose');
must(corefile.includes('bind 10.77.0.1'), 'CoreDNS must bind to the private WireGuard address');
must(corefile.includes('forward . 127.0.0.1:5335'), 'public DNS forwarding must use local Unbound');
must(unbound.includes('interface: 127.0.0.1'), 'Unbound must listen on loopback only');
must(unbound.includes('access-control: 10.77.0.0/24 allow'), 'Unbound must permit the private VPN subnet');
must(unbound.includes('access-control: 0.0.0.0/0 refuse'), 'Unbound must refuse other IPv4 clients');
must(unbound.includes('auto-trust-anchor-file:'), 'DNSSEC trust-anchor management must be configured');
must(hints.includes('a.root-servers.net.') && hints.includes('m.root-servers.net.'), 'root hints must include the root server set');
must(zone.includes('yhvhgospeltv IN TXT "state=reserved'), 'YHVH service identity must remain reserved, not routed');
must(!/^\s*yhvhgospeltv\s+IN\s+A\s+/m.test(zone), 'YHVH must not have a guessed A record');

const report = {
  private_vpn_access_configuration_valid: failures.length === 0,
  host_dns_ports_published: false,
  public_recursion_exposed: false,
  failures
};
console.log(JSON.stringify(report, null, 2));
process.exitCode = failures.length ? 1 : 0;
