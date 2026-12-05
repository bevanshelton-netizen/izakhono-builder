import assert from 'node:assert/strict';
import { MockCloudProvider } from './mock-provider';
import { ProviderAdapterError } from './provider-contract';

async function main(){
 const provider=new MockCloudProvider();
 const images=await provider.listImages();assert.equal(images.length,2);assert.ok(images.every(i=>i.immutable));
 const network=await provider.createNetwork({projectId:'prj-test',name:'private-net',cidr:'10.20.0.0/24'});assert.equal(network.state,'available');
 await assert.rejects(()=>provider.createNetwork({projectId:'prj-test',name:'duplicate-net',cidr:'10.20.0.0/24'}),(e:unknown)=>e instanceof ProviderAdapterError&&e.code==='cidr_conflict');
 await provider.setFirewall(network.id,[{direction:'ingress',protocol:'tcp',portStart:443,portEnd:443,cidr:'203.0.113.0/24',action:'allow'}]);assert.equal(provider.firewalls.get(network.id)?.length,1);
 await assert.rejects(()=>provider.setFirewall(network.id,[{direction:'ingress',protocol:'tcp',portStart:70000,cidr:'0.0.0.0/0',action:'allow'}]),(e:unknown)=>e instanceof ProviderAdapterError&&e.code==='invalid_port');
 const volume=await provider.createVolume({projectId:'prj-test',name:'data-01',sizeGb:100,type:'ssd'});const snapshot=await provider.createSnapshot(volume.id);assert.equal(snapshot.volumeId,volume.id);
 await provider.deleteVolume(volume.id);assert.equal(provider.volumes.get(volume.id)?.state,'deleted');
 assert.equal(provider.capabilities.publicIPv4,false);assert.equal(provider.capabilities.publicIPv6,false);
 console.log('IZAKHONO CLOUD provider capability tests passed');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
