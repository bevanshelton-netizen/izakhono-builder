import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { renderZone } from './zone-renderer.mjs';
import { validateZoneBundle, verifyZoneBundle } from './zone-contract.mjs';

const execFileAsync = promisify(execFile);
async function run(command,args) {
  return execFileAsync(command,args,{timeout:15000,windowsHide:true,maxBuffer:1024*1024});
}
async function restore(file,previous) {
  if (previous === null) await fs.rm(file,{force:true});
  else {
    const temp=file+'.rollback.tmp';
    await fs.writeFile(temp,previous,{encoding:'utf8',mode:0o600});
    await fs.rename(temp,file);
  }
}
async function configureZone({runCommand,knotcPath,zone,zoneFile}) {
  try {
    const current=await runCommand(knotcPath,['conf-read','zone['+zone+'].file']);
    const configured=String(current?.stdout||'').trim().replace(/^["']|["']$/g,'');
    if(configured && path.resolve(configured)!==path.resolve(zoneFile)) {
      return {ok:false,reason:'zone_file_binding_mismatch'};
    }
    if(configured) return {ok:true,created:false};
  } catch {
    // The zone is not registered in Knot's persistent configuration yet.
  }
  try {
    await runCommand(knotcPath,['conf-begin']);
    await runCommand(knotcPath,['conf-set','zone['+zone+']']);
    await runCommand(knotcPath,['conf-set','zone['+zone+'].file',zoneFile]);
    await runCommand(knotcPath,['conf-commit']);
    return {ok:true,created:true};
  } catch(error) {
    await runCommand(knotcPath,['conf-abort']).catch(()=>{});
    return {ok:false,reason:'zone_configuration_failed',detail:error instanceof Error?error.message:'unknown error'};
  }
}
async function removeZoneConfig({runCommand,knotcPath,zone}) {
  await runCommand(knotcPath,['conf-begin']);
  await runCommand(knotcPath,['conf-unset','zone['+zone+']']);
  await runCommand(knotcPath,['conf-commit']);
}

export async function activateSignedZone({
  zone,envelope,publicKey,zoneFile,knotcPath='knotc',
  runCommand=run,resolveSoa
}) {
  const validation=validateZoneBundle(zone);
  if(!validation.valid) return {activated:false,reason:'invalid_zone',errors:validation.errors};
  const signature=verifyZoneBundle(zone,envelope,publicKey);
  if(!signature.valid) return {activated:false,reason:'invalid_signature',detail:signature.reason};
  if(typeof zoneFile!=='string'||!path.isAbsolute(zoneFile)) return {activated:false,reason:'absolute_zone_file_required'};
  if(typeof resolveSoa!=='function') return {activated:false,reason:'authoritative_resolver_required'};

  await fs.mkdir(path.dirname(zoneFile),{recursive:true});
  let previous=null;
  try { previous=await fs.readFile(zoneFile,'utf8'); }
  catch(error) { if(error?.code!=='ENOENT') return {activated:false,reason:'zone_file_unreadable'}; }
  if (previous !== null) {
    const marker = previous.match(/^; IZAKHONO-EDGE tenant=([a-z0-9_-]+) revision=(\d+) digest=([a-f0-9]{64})$/m);
    if (marker && (marker[1] !== zone.tenantId || zone.revision <= Number(marker[2]))) {
      return {activated:false,reason:'zone_revision_not_newer',currentRevision:Number(marker[2])};
    }
    let current;
    try { current = await resolveSoa(zone.zone); }
    catch { return {activated:false,reason:'current_authority_unavailable'}; }
    if (!current || current.authoritative !== true || !Number.isSafeInteger(Number(current.serial))) {
      return {activated:false,reason:'current_authority_unverified'};
    }
    if (zone.serial <= Number(current.serial)) return {activated:false,reason:'serial_not_newer',currentSerial:Number(current.serial)};
  }

  const configured=await configureZone({runCommand,knotcPath,zone:zone.zone,zoneFile});
  if(!configured.ok) return {activated:false,reason:configured.reason,detail:configured.detail};
  const temp=zoneFile+'.'+process.pid+'.tmp';
  try {
    const header = '; IZAKHONO-EDGE tenant='+zone.tenantId+' revision='+zone.revision+' digest='+envelope.digest+'\n';
    await fs.writeFile(temp,header+renderZone(zone),{encoding:'utf8',mode:0o600,flag:'wx'});
    await fs.rename(temp,zoneFile);
    await runCommand(knotcPath,['zone-check',zone.zone]);
    await runCommand(knotcPath,['zone-reload',zone.zone]);
    const answer=await resolveSoa(zone.zone);
    if(!answer || answer.authoritative!==true || Number(answer.serial)!==zone.serial) {
      await restore(zoneFile,previous);
      await runCommand(knotcPath,['zone-reload',zone.zone]).catch(()=>{});
      if(configured.created) await removeZoneConfig({runCommand,knotcPath,zone:zone.zone}).catch(()=>{});
      return {activated:false,reason:'local_authoritative_answer_mismatch',expectedSerial:zone.serial,observedSerial:answer?.serial??null,rolledBack:true};
    }
    return {activated:true,scope:'local-authoritative-server',zone:zone.zone,serial:zone.serial,primary:answer.primary||null,zoneConfigured:configured.created,externalSecondaryVerified:false,externalResolverVerified:false};
  } catch(error) {
    await fs.rm(temp,{force:true}).catch(()=>{});
    await restore(zoneFile,previous).catch(()=>{});
    await runCommand(knotcPath,['zone-reload',zone.zone]).catch(()=>{});
    if(configured.created) await removeZoneConfig({runCommand,knotcPath,zone:zone.zone}).catch(()=>{});
    return {activated:false,reason:'knot_activation_failed',detail:error instanceof Error?error.message:'unknown error',rolledBack:true};
  }
}
