export interface IPv4Cidr { address: string; prefix: number; network: number; broadcast: number; }
export interface VirtualNetwork { id: string; organizationId: string; projectId: string; region: string; name: string; cidr: string; createdAt: string; }
export interface IpLease { id: string; networkId: string; projectId: string; address: string; ownerId: string; state: 'allocated' | 'released'; createdAt: string; }
export interface NetworkPolicyRule { id: string; direction: 'ingress' | 'egress'; action: 'allow' | 'deny'; protocol: 'tcp' | 'udp' | 'icmp' | 'any'; cidr: string; portStart?: number; portEnd?: number; priority: number; }
export interface NetworkPolicy { id: string; organizationId: string; projectId: string; networkId: string; defaultAction: 'deny'; rules: NetworkPolicyRule[]; updatedAt: string; }
export interface PacketIntent { direction: 'ingress' | 'egress'; protocol: 'tcp' | 'udp' | 'icmp'; sourceIp: string; destinationIp: string; destinationPort?: number; }
export class NetworkPlaneError extends Error {
  constructor(readonly code: 'invalid_cidr' | 'overlap' | 'network_not_found' | 'address_exhausted' | 'invalid_rule' | 'policy_not_found' | 'lease_not_found', message: string) { super(message); this.name = 'NetworkPlaneError'; }
}
function ipv4ToInt(ip: string): number {
  const parts = ip.split('.');
  if (parts.length !== 4 || parts.some(p => !/^(0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255)) throw new NetworkPlaneError('invalid_cidr', 'A canonical IPv4 address is required');
  return parts.reduce((n, part) => ((n * 256) + Number(part)) >>> 0, 0);
}
function intToIpv4(n: number): string { return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'); }
export function parseIPv4Cidr(cidr: string): IPv4Cidr {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d|[12]\d|3[0-2])$/.exec(cidr);
  if (!match) throw new NetworkPlaneError('invalid_cidr', 'CIDR must be a valid IPv4 network with prefix 0–32');
  const address = ipv4ToInt(match[1]), prefix = Number(match[2]);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (address & mask) >>> 0;
  const hostMask = (~mask) >>> 0;
  return { address: intToIpv4(address), prefix, network, broadcast: (network | hostMask) >>> 0 };
}
function overlaps(a: IPv4Cidr, b: IPv4Cidr): boolean { return a.network <= b.broadcast && b.network <= a.broadcast; }
function inCidr(ip: string, cidr: string): boolean {
  const parsed = parseIPv4Cidr(cidr), address = ipv4ToInt(ip);
  const mask = parsed.prefix === 0 ? 0 : (0xffffffff << (32 - parsed.prefix)) >>> 0;
  return ((address & mask) >>> 0) === parsed.network;
}
export class SoftwareDefinedNetworkPlane {
  private networks = new Map<string, VirtualNetwork>();
  private leases = new Map<string, IpLease>();
  private policies = new Map<string, NetworkPolicy>();
  constructor(private readonly id: () => string = () => crypto.randomUUID(), private readonly now: () => Date = () => new Date()) {}
  createNetwork(input: { organizationId: string; projectId: string; region: string; name: string; cidr: string }): VirtualNetwork {
    if (!input.organizationId || !input.projectId || !input.region || !input.name.trim()) throw new NetworkPlaneError('invalid_cidr', 'Organization, project, region and network name are required');
    const parsed = parseIPv4Cidr(input.cidr);
    if (parsed.prefix < 16 || parsed.prefix > 30) throw new NetworkPlaneError('invalid_cidr', 'Tenant networks must use IPv4 prefixes between /16 and /30');
    for (const existing of this.networks.values()) if (existing.region === input.region && overlaps(parsed, parseIPv4Cidr(existing.cidr))) throw new NetworkPlaneError('overlap', 'The requested network overlaps an existing network in this region');
    const network = { id: this.id(), ...input, name: input.name.trim(), createdAt: this.now().toISOString() };
    this.networks.set(network.id, network); return { ...network };
  }
  listNetworks(organizationId: string, projectId: string): VirtualNetwork[] {
    return [...this.networks.values()].filter(n => n.organizationId === organizationId && n.projectId === projectId).map(n => ({ ...n }));
  }
  allocateAddress(input: { organizationId: string; projectId: string; networkId: string; ownerId: string }): IpLease {
    const network = this.networks.get(input.networkId);
    if (!network || network.organizationId !== input.organizationId || network.projectId !== input.projectId) throw new NetworkPlaneError('network_not_found', 'Network not found in the caller project scope');
    const cidr = parseIPv4Cidr(network.cidr);
    const used = new Set([...this.leases.values()].filter(l => l.networkId === network.id && l.state === 'allocated').map(l => l.address));
    const first = cidr.network + 1, last = cidr.broadcast - 1;
    for (let address = first; address <= last; address++) {
      const value = intToIpv4(address >>> 0);
      if (!used.has(value)) {
        const lease: IpLease = { id: this.id(), networkId: network.id, projectId: network.projectId, address: value, ownerId: input.ownerId, state: 'allocated', createdAt: this.now().toISOString() };
        this.leases.set(lease.id, lease); return { ...lease };
      }
    }
    throw new NetworkPlaneError('address_exhausted', 'No unallocated tenant IPv4 addresses remain');
  }
  releaseAddress(organizationId: string, projectId: string, leaseId: string): IpLease {
    const lease = this.leases.get(leaseId), network = lease ? this.networks.get(lease.networkId) : undefined;
    if (!lease || !network || network.organizationId !== organizationId || network.projectId !== projectId) throw new NetworkPlaneError('lease_not_found', 'IP lease not found in the caller project scope');
    if (lease.state === 'allocated') lease.state = 'released';
    return { ...lease };
  }
  setPolicy(input: { organizationId: string; projectId: string; networkId: string; rules: NetworkPolicyRule[] }): NetworkPolicy {
    const network = this.networks.get(input.networkId);
    if (!network || network.organizationId !== input.organizationId || network.projectId !== input.projectId) throw new NetworkPlaneError('network_not_found', 'Network not found in the caller project scope');
    const ids = new Set<string>();
    for (const rule of input.rules) {
      if (!rule.id || ids.has(rule.id) || !Number.isSafeInteger(rule.priority) || rule.priority < 0 || !['ingress', 'egress'].includes(rule.direction) || !['allow', 'deny'].includes(rule.action) || !['tcp', 'udp', 'icmp', 'any'].includes(rule.protocol)) throw new NetworkPlaneError('invalid_rule', 'Firewall rule identity, priority, direction, action or protocol is invalid');
      ids.add(rule.id); parseIPv4Cidr(rule.cidr);
      if (rule.protocol === 'tcp' || rule.protocol === 'udp') {
        if (!Number.isInteger(rule.portStart) || !Number.isInteger(rule.portEnd) || rule.portStart! < 1 || rule.portEnd! > 65535 || rule.portStart! > rule.portEnd!) throw new NetworkPlaneError('invalid_rule', 'TCP/UDP rules require a valid inclusive port range');
      } else if (rule.portStart !== undefined || rule.portEnd !== undefined) throw new NetworkPlaneError('invalid_rule', 'Port ranges are not valid for ICMP or any-protocol rules');
    }
    const policy: NetworkPolicy = { id: this.id(), organizationId: input.organizationId, projectId: input.projectId, networkId: network.id, defaultAction: 'deny', rules: [...input.rules].sort((a, b) => a.priority - b.priority).map(r => ({ ...r })), updatedAt: this.now().toISOString() };
    this.policies.set(network.id, policy); return { ...policy, rules: policy.rules.map(r => ({ ...r })) };
  }
  evaluate(policyId: string, packet: PacketIntent): 'allow' | 'deny' {
    const policy = [...this.policies.values()].find(p => p.id === policyId);
    if (!policy) throw new NetworkPlaneError('policy_not_found', 'Network policy does not exist');
    const remoteIp = packet.direction === 'ingress' ? packet.sourceIp : packet.destinationIp;
    for (const rule of policy.rules) {
      if (rule.direction !== packet.direction || (rule.protocol !== 'any' && rule.protocol !== packet.protocol) || !inCidr(remoteIp, rule.cidr)) continue;
      if ((packet.protocol === 'tcp' || packet.protocol === 'udp') && rule.protocol !== 'any' && (packet.destinationPort === undefined || packet.destinationPort < rule.portStart! || packet.destinationPort > rule.portEnd!)) continue;
      return rule.action;
    }
    return policy.defaultAction;
  }
}
