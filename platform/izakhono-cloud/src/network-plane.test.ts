import assert from 'node:assert/strict';
import { NetworkPlaneError, SoftwareDefinedNetworkPlane, parseIPv4Cidr } from './network-plane.js';
let id = 0;
const plane = new SoftwareDefinedNetworkPlane(() => 'id-' + (++id), () => new Date('2026-12-04T00:00:00Z'));
const net = plane.createNetwork({ organizationId: 'org', projectId: 'p1', region: 'za-north', name: 'private-app', cidr: '10.40.0.0/29' });
assert.equal(parseIPv4Cidr('10.40.0.0/29').broadcast, 0x0a280007);
assert.throws(() => plane.createNetwork({ organizationId: 'org', projectId: 'p2', region: 'za-north', name: 'overlap', cidr: '10.40.0.4/30' }), (e: unknown) => e instanceof NetworkPlaneError && e.code === 'overlap');
const a = plane.allocateAddress({ organizationId: 'org', projectId: 'p1', networkId: net.id, ownerId: 'vm-a' });
const b = plane.allocateAddress({ organizationId: 'org', projectId: 'p1', networkId: net.id, ownerId: 'vm-b' });
assert.notEqual(a.address, b.address);
const policy = plane.setPolicy({ organizationId: 'org', projectId: 'p1', networkId: net.id, rules: [
  { id: 'ssh', direction: 'ingress', action: 'allow', protocol: 'tcp', cidr: '192.0.2.0/24', portStart: 22, portEnd: 22, priority: 10 },
  { id: 'block-admin', direction: 'ingress', action: 'deny', protocol: 'any', cidr: '198.51.100.0/24', priority: 20 }
] });
assert.equal(plane.evaluate(policy.id, { direction: 'ingress', protocol: 'tcp', sourceIp: '192.0.2.5', destinationIp: a.address, destinationPort: 22 }), 'allow');
assert.equal(plane.evaluate(policy.id, { direction: 'ingress', protocol: 'tcp', sourceIp: '192.0.2.5', destinationIp: a.address, destinationPort: 23 }), 'deny');
assert.equal(plane.evaluate(policy.id, { direction: 'ingress', protocol: 'udp', sourceIp: '198.51.100.8', destinationIp: a.address, destinationPort: 53 }), 'deny');
plane.releaseAddress('org', 'p1', a.id);
assert.equal(plane.allocateAddress({ organizationId: 'org', projectId: 'p1', networkId: net.id, ownerId: 'vm-c' }).address, a.address);
assert.throws(() => plane.allocateAddress({ organizationId: 'org', projectId: 'p2', networkId: net.id, ownerId: 'vm-x' }), (e: unknown) => e instanceof NetworkPlaneError && e.code === 'network_not_found');
console.log('IZAKHONO software-defined network tests passed');
