import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { renderZone } from './zone-renderer.mjs';
import { validateZoneBundle, verifyZoneBundle } from './zone-contract.mjs';

export async function publishSignedZone({ zone, envelope, publicKey, outputDir }) {
  const validation = validateZoneBundle(zone);
  if (!validation.valid) return { rendered:false, activated:false, reason:'invalid_zone', errors:validation.errors };
  const signature = verifyZoneBundle(zone,envelope,publicKey);
  if (!signature.valid) return { rendered:false, activated:false, reason:'invalid_signature', detail:signature.reason };
  if (typeof outputDir !== 'string' || !outputDir.trim()) return { rendered:false, activated:false, reason:'output_directory_required' };

  const root = path.resolve(outputDir);
  const zoneDir = path.join(root,zone.zone);
  const revisionsDir = path.join(zoneDir,'revisions');
  await fs.mkdir(revisionsDir,{recursive:true,mode:0o700});
  const currentManifest = path.join(zoneDir,'current.json');
  let currentRevision = 0;
  let currentSerial = 0;
  try {
    const current = JSON.parse(await fs.readFile(currentManifest,'utf8'));
    currentRevision = Number(current.revision || 0);
    currentSerial = Number(current.serial || 0);
    if (!Number.isSafeInteger(currentRevision) || currentRevision < 0 || !Number.isSafeInteger(currentSerial) || currentSerial < 0) return {rendered:false,activated:false,reason:'current_state_invalid'};
  } catch(error) {
    if (error?.code !== 'ENOENT') return {rendered:false,activated:false,reason:'current_state_unreadable'};
  }
  if (zone.revision <= currentRevision) return {rendered:false,activated:false,reason:'revision_not_newer',currentRevision};
  if (currentSerial > 0 && zone.serial <= currentSerial) return {rendered:false,activated:false,reason:'serial_not_newer',currentSerial};

  const zoneText = renderZone(zone);
  const revisionName = String(zone.revision).padStart(12,'0');
  const revisionFile = path.join(revisionsDir,revisionName+'.zone');
  const revisionManifest = path.join(revisionsDir,revisionName+'.json');
  const bundle = {schemaVersion:1,tenantId:zone.tenantId,revision:zone.revision,zone:zone.zone,serial:zone.serial,digest:envelope.digest,signature:envelope,publishedAt:new Date().toISOString()};
  const tempZone = revisionFile+'.'+randomUUID()+'.tmp';
  const tempManifest = revisionManifest+'.'+randomUUID()+'.tmp';
  const tempCurrent = currentManifest+'.'+randomUUID()+'.tmp';
  try {
    await fs.writeFile(tempZone,zoneText,{encoding:'utf8',mode:0o600,flag:'wx'});
    await fs.rename(tempZone,revisionFile);
    await fs.writeFile(tempManifest,JSON.stringify(bundle)+'\n',{encoding:'utf8',mode:0o600,flag:'wx'});
    await fs.rename(tempManifest,revisionManifest);
    await fs.writeFile(tempCurrent,JSON.stringify({zone:zone.zone,revision:zone.revision,serial:zone.serial,zoneFile:revisionFile,digest:envelope.digest})+'\n',{encoding:'utf8',mode:0o600,flag:'wx'});
    await fs.rename(tempCurrent,currentManifest);
    return {rendered:true,activated:false,tenantId:zone.tenantId,zone:zone.zone,revision:zone.revision,zoneFile:revisionFile,manifest:revisionManifest,reason:'awaiting-authoritative-reload-and-external-verification'};
  } catch(error) {
    await Promise.all([tempZone,tempManifest,tempCurrent].map(file=>fs.rm(file,{force:true}).catch(()=>{})));
    return {rendered:false,activated:false,reason:'atomic_zone_publish_failed',detail:error instanceof Error?error.message:'unknown error'};
  }
}
