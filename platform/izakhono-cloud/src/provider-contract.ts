export interface ProviderCapabilities { compute:boolean; privateNetworks:boolean; firewall:boolean; blockStorage:boolean; snapshots:boolean; images:boolean; publicIPv4:boolean; publicIPv6:boolean; loadBalancers:boolean; managedKubernetes:boolean; }
export interface ImageRecord { id:string; name:string; os:string; version:string; architecture:'x86_64'|'arm64'; immutable:boolean; }
export interface NetworkSpec { projectId:string; name:string; cidr:string; }
export interface NetworkRecord extends NetworkSpec { id:string; state:'available'|'deleting'|'deleted'; adapter:string; createdAt:string; }
export interface FirewallRule { direction:'ingress'|'egress'; protocol:'tcp'|'udp'|'icmp'|'any'; portStart?:number; portEnd?:number; cidr:string; action:'allow'|'deny'; }
export interface VolumeSpec { projectId:string; name:string; sizeGb:number; type:'standard'|'ssd'; }
export interface VolumeRecord extends VolumeSpec { id:string; state:'available'|'attached'|'deleting'|'deleted'; adapter:string; createdAt:string; }
export interface SnapshotRecord { id:string; volumeId:string; projectId:string; state:'available'|'failed'; createdAt:string; }
export interface CloudProviderAdapter { readonly name:string; readonly capabilities:ProviderCapabilities; listImages():Promise<ImageRecord[]>; createNetwork(spec:NetworkSpec):Promise<NetworkRecord>; deleteNetwork(networkId:string):Promise<void>; setFirewall(networkId:string,rules:FirewallRule[]):Promise<void>; createVolume(spec:VolumeSpec):Promise<VolumeRecord>; createSnapshot(volumeId:string):Promise<SnapshotRecord>; deleteVolume(volumeId:string):Promise<void>; }
export class ProviderAdapterError extends Error { constructor(public code:string,message:string){super(message);this.name='ProviderAdapterError';} }
