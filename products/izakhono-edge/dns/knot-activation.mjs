import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { renderZone } from './zone-renderer.mjs';
import { validateZoneBundle, verifyZoneBundle } from './zone-contract.mjs';

const execFileAsync = promisify(execFile);
async function run(command,args) {
  return execFileAsync(command,args,{timeout:15000,windowsHide:true,maxBuffer:1024*1024});
}
async function runTransaction(command,commands) {
  return new Promise((resolve,reject)=>{
    const child=spawn(command,[],{stdio:['pipe','pipe','pipe'],windowsHide:true});
    let stdout='',stderr='';
    const timeout=setTimeout(()=>child.kill('SIGKILL'),15000);
    child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
    child.stdout.on('data',chunk=>{stdout+=chunk;});
    child.stderr.on('data',chunk=>{stderr+=chunk;});
    child.on('error',reject);
    child.on('close',code=>{
      clearTimeout(timeout);
      if(code===0)resolve({stdout,stderr});
      else reject(new Error('knotc transaction failed ('+code+'): '+(stderr||stdout).slice(-2000)));
    });
    child.stdin.end(commands.join('\n')+'\n');
  });
}
async function restore(file,previous) {
  if (previous === null) await fs.rm(file,{force:true});
  else {
    const temp=file+'.rollback.tmp';
    await fs.writeFile(temp,previous,{encoding:'utf8',mode:0o640});
    await fs.rename(temp,file);
  }
}
async function configureZone({runCommand,runTransaction,knotcPath,zone,zoneFile}) {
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
    await runTransaction(knotcPath,['conf-begin','conf-set zone['+zone+']','conf-set zone['+zone+'].file '+zoneFile,'conf-commit']);
    const confirmed=await runCommand(knotcPath,['conf-read','zone['+zone+'].file']);
    const confirmedFile=String(confirmed?.stdout||'').trim().replace(/^['\"]|['\"]$/g,'');
    if(path.resolve(confirmedFile)!==path.resolve(zoneFile))return {ok:false,reason:'zone_configuration_not_persisted'};
    return {ok:true,created:true};
  } catch(error) {
    return {ok:false,reason:'zone_configuration_failed',detail:error instanceof Error?error.message:'unknown error'};
  }
}
async function removeZoneConfig({runTransaction,knotcPath,zone}) {
  await runTransaction(knotcPath,['conf-begin','conf-unset zone['+zone+']','conf-commit']);
}

export async function activateSignedZone({
  zone,envelope,publicKey,zoneFile,knotcPath='knotc',
  runCommand=run,runTransaction:transaction=runTransaction,resolveSoa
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

  const configured=await configureZone({runCommand,runTransaction:transaction,knotcPath,zone:zone.zone,zoneFile});
  if(!configured.ok) return {activated:false,reason:configured.reason,detail:configured.detail};
  const temp=zoneFile+'.'+process.pid+'.tmp';
  try {
    const header = '; IZAKHONO-EDGE tenant='+zone.tenantId+' revision='+zone.revision+' digest='+envelope.digest+'\n';
    await fs.writeFile(temp,header+renderZone(zone),{encoding:'utf8',mode:0o600,flag:'wx'});
    await fs.rename(temp,zoneFile);
    await runCommand(knotcPath,['-b','zone-check',zone.zone]);
    await runCommand(knotcPath,['-b','zone-reload',zone.zone]);
    const answer=await resolveSoa(zone.zone);
    if(!answer || answer.authoritative!==true || Number(answer.serial)!==zone.serial) {
      await restore(zoneFile,previous);
      await runCommand(knotcPath,['zone-reload',zone.zone]).catch(()=>{});
      if(configured.created) await removeZoneConfig({runTransaction:transaction,knotcPath,zone:zone.zone}).catch(()=>{});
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
