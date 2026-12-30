import fs from 'node:fs/promises';
import path from 'node:path';
import { isIP } from 'node:net';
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
function validPublicIPv4(value) {
  if(isIP(value)!==4)return false;
  const [a,b,c,d]=value.split('.').map(Number);
  return !(a===0||a===10||a===127||a>=224||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||
    (a===192&&b===168)||(a===100&&b>=64&&b<=127)||(a===192&&b===0&&(c===0||c===2))||
    (a===198&&(b===18||b===19))||(a===198&&b===51&&c===100)||(a===203&&b===0&&c===113)||
    (a===255&&b===255&&c===255&&d===255));
}
async function configureTransfer({runCommand,runTransaction,knotcPath,transfer}) {
  if(!transfer)return {ok:true,enabled:false};
  const {secondaryIp,keyName='izakhono-xfr',secret}=transfer;
  if(!validPublicIPv4(secondaryIp)||!(/^[A-Za-z0-9_-]{3,64}$/.test(keyName))||
     typeof secret!=='string'||!/^[A-Za-z0-9+/=]{32,128}$/.test(secret)) {
    return {ok:false,reason:'invalid_secondary_transfer_configuration'};
  }
  let currentSecret='',currentAddress='',currentKey='';
  try { currentSecret=String((await runCommand(knotcPath,['conf-read','key['+keyName+'].secret']))?.stdout||'').trim().replace(/^["']|["']$/g,''); } catch {}
  try { currentAddress=String((await runCommand(knotcPath,['conf-read','remote[ns2].address']))?.stdout||'').trim().replace(/^["']|["']$/g,''); } catch {}
  try { currentKey=String((await runCommand(knotcPath,['conf-read','remote[ns2].key']))?.stdout||'').trim().replace(/^["']|["']$/g,''); } catch {}
  if(currentSecret&&currentSecret!==secret)return {ok:false,reason:'secondary_tsig_key_mismatch'};
  if(currentAddress&&currentAddress!==secondaryIp)return {ok:false,reason:'secondary_address_mismatch'};
  if(currentKey&&currentKey!==keyName)return {ok:false,reason:'secondary_tsig_reference_mismatch'};
  if(currentSecret===secret&&currentAddress===secondaryIp&&currentKey===keyName)return {ok:true,enabled:true,keyName,secondaryIp,created:false};
  try {
    const commands=['conf-begin','conf-set key['+keyName+']','conf-set key['+keyName+'].algorithm hmac-sha256','conf-set key['+keyName+'].secret '+secret,
      'conf-set remote[ns2]','conf-set remote[ns2].address '+secondaryIp,'conf-set remote[ns2].key '+keyName,'conf-commit'];
    await runTransaction(knotcPath,commands);
    const checkSecret=String((await runCommand(knotcPath,['conf-read','key['+keyName+'].secret']))?.stdout||'').trim().replace(/^["']|["']$/g,'');
    const checkAddress=String((await runCommand(knotcPath,['conf-read','remote[ns2].address']))?.stdout||'').trim().replace(/^["']|["']$/g,'');
    const checkKey=String((await runCommand(knotcPath,['conf-read','remote[ns2].key']))?.stdout||'').trim().replace(/^["']|["']$/g,'');
    if(checkSecret!==secret||checkAddress!==secondaryIp||checkKey!==keyName)return {ok:false,reason:'secondary_transfer_config_not_persisted'};
    return {ok:true,enabled:true,keyName,secondaryIp,created:true};
  } catch(error) {
    return {ok:false,reason:'secondary_transfer_config_failed',detail:error instanceof Error?error.message:'unknown error'};
  }
}
async function configureZone({runCommand,runTransaction,knotcPath,zone,zoneFile,transfer}) {
  try {
    const current=await runCommand(knotcPath,['conf-read','zone['+zone+'].file']);
    const configured=String(current?.stdout||'').trim().replace(/^["']|["']$/g,'');
    if(configured && path.resolve(configured)!==path.resolve(zoneFile)) {
      return {ok:false,reason:'zone_file_binding_mismatch'};
    }
    if(configured) {
      if(transfer){
        let notify='';try{notify=String((await runCommand(knotcPath,['conf-read','zone['+zone+'].notify']))?.stdout||'').trim().replace(/^['\"]|['\"]$/g,'');}catch{}
        if(notify&&notify!=='ns2')return {ok:false,reason:'zone_notify_target_mismatch'};
        if(notify!=='ns2'){
          await runTransaction(knotcPath,['conf-begin','conf-set zone['+zone+'].notify ns2','conf-commit']);
          const check=String((await runCommand(knotcPath,['conf-read','zone['+zone+'].notify']))?.stdout||'').trim().replace(/^['\"]|['\"]$/g,'');
          if(check!=='ns2')return {ok:false,reason:'zone_notify_config_not_persisted'};
        }
      }
      return {ok:true,created:false,transferConfigured:Boolean(transfer)};
    }
  } catch {
    // The zone is not registered in Knot's persistent configuration yet.
  }
  try {
    const commands=['conf-begin','conf-set zone['+zone+']','conf-set zone['+zone+'].file '+zoneFile];
    if(transfer)commands.push('conf-set zone['+zone+'].notify ns2');
    commands.push('conf-commit');
    await runTransaction(knotcPath,commands);
    const confirmed=await runCommand(knotcPath,['conf-read','zone['+zone+'].file']);
    const confirmedFile=String(confirmed?.stdout||'').trim().replace(/^['\"]|['\"]$/g,'');
    if(path.resolve(confirmedFile)!==path.resolve(zoneFile))return {ok:false,reason:'zone_configuration_not_persisted'};
    if(transfer){const notify=String((await runCommand(knotcPath,['conf-read','zone['+zone+'].notify']))?.stdout||'').trim().replace(/^['\"]|['\"]$/g,'');if(notify!=='ns2')return {ok:false,reason:'zone_notify_config_not_persisted'};}
    return {ok:true,created:true,transferConfigured:Boolean(transfer)};
  } catch(error) {
    return {ok:false,reason:'zone_configuration_failed',detail:error instanceof Error?error.message:'unknown error'};
  }
}
async function removeZoneConfig({runTransaction,knotcPath,zone}) {
  await runTransaction(knotcPath,['conf-begin','conf-unset zone['+zone+']','conf-commit']);
}

export async function activateSignedZone({
  zone,envelope,publicKey,zoneFile,knotcPath='knotc',
  runCommand=run,runTransaction:transaction=runTransaction,resolveSoa,transfer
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

  const transferConfig=await configureTransfer({runCommand,runTransaction:transaction,knotcPath,transfer});
  if(!transferConfig.ok)return {activated:false,reason:transferConfig.reason,detail:transferConfig.detail};
  const configured=await configureZone({runCommand,runTransaction:transaction,knotcPath,zone:zone.zone,zoneFile,transfer:transferConfig.enabled});
  if(!configured.ok) return {activated:false,reason:configured.reason,detail:configured.detail};
  const temp=zoneFile+'.'+process.pid+'.tmp';
  try {
    const header = '; IZAKHONO-EDGE tenant='+zone.tenantId+' revision='+zone.revision+' digest='+envelope.digest+'\n';
    await fs.writeFile(temp,header+renderZone(zone),{encoding:'utf8',mode:0o640,flag:'wx'});
    await fs.rename(temp,zoneFile);
    await runCommand(knotcPath,['-b','zone-check',zone.zone]);
    await runCommand(knotcPath,['-b','zone-reload',zone.zone]);
    const answer=await resolveSoa(zone.zone);
    if(!answer || answer.authoritative!==true || Number(answer.serial)!==zone.serial) {
      await restore(zoneFile,previous);
      await runCommand(knotcPath,['-b','zone-reload',zone.zone]).catch(()=>{});
      if(configured.created) await removeZoneConfig({runTransaction:transaction,knotcPath,zone:zone.zone}).catch(()=>{});
      return {activated:false,reason:'local_authoritative_answer_mismatch',expectedSerial:zone.serial,observedSerial:answer?.serial??null,rolledBack:true};
    }
    let secondaryAnswer=null;
    if(transferConfig.enabled){
      for(let attempt=0;attempt<6;attempt++){
        try{secondaryAnswer=await resolveSoa(zone.zone,transferConfig.secondaryIp);}catch{}
        if(secondaryAnswer?.authoritative===true&&Number(secondaryAnswer.serial)===zone.serial)break;
        if(attempt<5)await new Promise(resolve=>setTimeout(resolve,1000));
      }
    }
    const secondaryVerified=Boolean(secondaryAnswer?.authoritative===true&&Number(secondaryAnswer.serial)===zone.serial);
    return {activated:true,scope:'local-authoritative-server',zone:zone.zone,serial:zone.serial,primary:answer.primary||null,zoneConfigured:configured.created,secondaryConfigured:transferConfig.enabled,secondaryAddress:transferConfig.secondaryIp||null,secondarySerial:secondaryAnswer?.serial??null,externalSecondaryVerified:secondaryVerified,externalResolverVerified:false};
  } catch(error) {
    await fs.rm(temp,{force:true}).catch(()=>{});
    await restore(zoneFile,previous).catch(()=>{});
    await runCommand(knotcPath,['-b','zone-reload',zone.zone]).catch(()=>{});
    if(configured.created) await removeZoneConfig({runTransaction:transaction,knotcPath,zone:zone.zone}).catch(()=>{});
    return {activated:false,reason:'knot_activation_failed',detail:error instanceof Error?error.message:'unknown error',rolledBack:true};
  }
}
