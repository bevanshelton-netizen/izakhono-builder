import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { renderZone } from './zone-renderer.mjs';
import { validateZoneBundle, verifyZoneBundle } from './zone-contract.mjs';

const execFileAsync = promisify(execFile);
async function run(command,args) {
  await execFileAsync(command,args,{timeout:15000,windowsHide:true,maxBuffer:1024*1024});
}
async function restore(file,previous) {
  if (previous === null) await fs.rm(file,{force:true});
  else {
    const temp=file+'.rollback.tmp';
    await fs.writeFile(temp,previous,{encoding:'utf8',mode:0o600});
    await fs.rename(temp,file);
  }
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

  const temp=zoneFile+'.'+process.pid+'.tmp';
  try {
    await fs.writeFile(temp,renderZone(zone),{encoding:'utf8',mode:0o600,flag:'wx'});
    await fs.rename(temp,zoneFile);
    await runCommand(knotcPath,['zone-check',zone.zone]);
    await runCommand(knotcPath,['zone-reload',zone.zone]);
    const answer=await resolveSoa(zone.zone);
    if(!answer || answer.authoritative!==true || Number(answer.serial)!==zone.serial) {
      await restore(zoneFile,previous);
      await runCommand(knotcPath,['zone-reload',zone.zone]).catch(()=>{});
      return {activated:false,reason:'local_authoritative_answer_mismatch',expectedSerial:zone.serial,observedSerial:answer?.serial??null};
    }
    return {activated:true,scope:'local-authoritative-server',zone:zone.zone,serial:zone.serial,primary:answer.primary||null,externalSecondaryVerified:false,externalResolverVerified:false};
  } catch(error) {
    await fs.rm(temp,{force:true}).catch(()=>{});
    await restore(zoneFile,previous).catch(()=>{});
    await runCommand(knotcPath,['zone-reload',zone.zone]).catch(()=>{});
    return {activated:false,reason:'knot_activation_failed',detail:error instanceof Error?error.message:'unknown error',rolledBack:true};
  }
}
