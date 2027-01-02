import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { timingSafeEqual, createPublicKey } from 'node:crypto';
import { isIP } from 'node:net';
import { activateSignedZone } from './knot-activation.mjs';

const execFileAsync=promisify(execFile);
const MAX_BODY=1024*1024;
function json(res,status,data){
  const body=JSON.stringify(data);
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','content-length':Buffer.byteLength(body)});
  res.end(body);
}
function tokenMatches(header,expected){
  if(typeof expected!=='string'||expected.length<32||typeof header!=='string')return false;
  const match=header.match(/^Bearer\s+(.+)$/i);
  if(!match)return false;
  const supplied=Buffer.from(match[1]);
  const actual=Buffer.from(expected);
  return supplied.length===actual.length&&timingSafeEqual(supplied,actual);
}
async function readBody(req){
  const chunks=[];let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>MAX_BODY)throw Object.assign(new Error('request body too large'),{status:413});
    chunks.push(chunk);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
  catch{throw Object.assign(new Error('invalid JSON body'),{status:400});}
}
export function parseKdigSoa(output){
  const lines=String(output||'').split(/\r?\n/);
  const flagsLine=lines.find(line=>/flags:/i.test(line))||'';
  const authoritative=/\baa\b/i.test(flagsLine);
  const soaLine=lines.find(line=>/\sIN\s+SOA\s+/i.test(line))||'';
  const match=soaLine.match(/\sIN\s+SOA\s+\S+\s+\S+\s+(\d+)\s+/i);
  if(!match)return {authoritative,serial:null};
  return {authoritative,serial:Number(match[1])};
}
export function createAuthorityServer({env=process.env,activate=activateSignedZone,runCommand,resolveSoa}={}){
  const command=runCommand||((cmd,args)=>execFileAsync(cmd,args,{timeout:15000,windowsHide:true,maxBuffer:1024*1024}));
  let activationQueue=Promise.resolve();
  let pendingActivations=0;
  const query=resolveSoa||(async (zone,server=env.EDGE_DNS_QUERY_SERVER||'knot-authority')=>{
    const result=await command(env.KDIG_PATH||'kdig',['+norecurse','@'+server,zone,'SOA']);
    return parseKdigSoa(result?.stdout||result);
  });
  return http.createServer(async(req,res)=>{
    const url=new URL(req.url||'/', 'http://127.0.0.1');
    if(req.method==='GET'&&url.pathname==='/health'){
      let keyReady=false;try{keyReady=createPublicKey(Buffer.from(env.EDGE_DNS_PUBLIC_KEY_B64||'','base64').toString('utf8')).asymmetricKeyType==='ed25519';}catch{}
      const configured=Boolean(typeof env.EDGE_DNS_ADMIN_TOKEN==='string'&&env.EDGE_DNS_ADMIN_TOKEN.length>=32&&keyReady&&env.EDGE_DNS_ZONE_DIR);
      return json(res,configured?200:503,{ok:configured,service:'IZAKHONO EDGE DNS Authority Agent',configured});
    }
    if(req.method==='POST'&&url.pathname==='/v1/zones/verify-ownership'){
      if(!tokenMatches(req.headers.authorization,env.EDGE_DNS_ADMIN_TOKEN))return json(res,401,{ok:false,error:'unauthorized'});
      let payload;try{payload=await readBody(req);}catch(error){return json(res,413,{ok:false,error:'invalid_body',detail:error.message});}
      const recordName=String(payload.recordName||'').trim().toLowerCase();
      const expectedValue=String(payload.expectedValue||'');
      if(!recordName.startsWith('_izakhono-verification.')||recordName.length>253||!/^[a-z0-9._-]+$/.test(recordName)||
         !expectedValue.startsWith('izakhono-verification=')||expectedValue.length>256)return json(res,400,{ok:false,error:'invalid_challenge'});
      const resolvers=String(env.EDGE_DNS_VERIFICATION_RESOLVERS||'1.1.1.1,8.8.8.8').split(',').map(x=>x.trim()).filter(x=>isIP(x)>0);
      if(resolvers.length<2)return json(res,503,{ok:false,error:'independent_resolvers_not_configured'});
      const checks=await Promise.all(resolvers.map(async resolver=>{
        try{
          const result=await command(env.KDIG_PATH||'kdig',['+short','+time=2','+retry=1','@'+resolver,recordName,'TXT']);
          const answers=String(result.stdout||'').split(/\r?\n/).map(line=>[...line.matchAll(/"([^"]*)"/g)].map(match=>match[1]).join('')).filter(Boolean);
          return {resolver,verified:answers.includes(expectedValue),answers};
        }catch{return {resolver,verified:false,answers:[]};}
      }));
      const verified=checks.length>=2&&checks.every(check=>check.verified);
      return json(res,200,{ok:true,verified,recordName,resolvers:checks.map(({resolver,verified})=>({resolver,verified}))});
    }
    if(req.method!=='POST'||url.pathname!=='/v1/zones/activate')return json(res,404,{ok:false,error:'not_found'});
    if(!tokenMatches(req.headers.authorization,env.EDGE_DNS_ADMIN_TOKEN))return json(res,401,{ok:false,error:'unauthorized'});
    if(!env.EDGE_DNS_PUBLIC_KEY_B64||!env.EDGE_DNS_ZONE_DIR)return json(res,503,{ok:false,error:'authority_not_configured'});
    let payload;
    try{payload=await readBody(req);}catch(error){return json(res,error.status||400,{ok:false,error:error.message});}
    if(!payload||typeof payload!=='object'||!payload.zone||!payload.envelope)return json(res,400,{ok:false,error:'zone_and_signature_required'});
    const zoneName=String(payload.zone.zone||'').toLowerCase();
    if(!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(zoneName))return json(res,400,{ok:false,error:'invalid_zone_name'});
    const root=path.resolve(env.EDGE_DNS_ZONE_DIR);
    const zoneFile=path.resolve(root,zoneName+'.zone');
    if(!zoneFile.startsWith(root+path.sep))return json(res,400,{ok:false,error:'invalid_zone_path'});
    let publicKey;
    try{publicKey=createPublicKey(Buffer.from(env.EDGE_DNS_PUBLIC_KEY_B64,'base64').toString('utf8'));if(publicKey.asymmetricKeyType!=='ed25519')throw new Error('Ed25519 public key required');}
    catch{return json(res,503,{ok:false,error:'invalid_public_key_configuration'});}
    if(pendingActivations>=100)return json(res,429,{ok:false,error:'activation_queue_full'});
    pendingActivations++;
    let result;
    const transfer=(env.EDGE_DNS_SECONDARY_IP||env.EDGE_DNS_TSIG_SECRET_B64)?{secondaryIp:env.EDGE_DNS_SECONDARY_IP,keyName:env.EDGE_DNS_TSIG_KEY_NAME||'izakhono-xfr',secret:env.EDGE_DNS_TSIG_SECRET_B64}:undefined;
    const operation=activationQueue.then(()=>activate({zone:payload.zone,envelope:payload.envelope,publicKey,zoneFile,knotcPath:env.KNOTC_PATH||'knotc',runCommand:command,resolveSoa:query,transfer}));
    activationQueue=operation.then(()=>undefined,()=>undefined);
    try{result=await operation;}
    catch(error){result={activated:false,reason:'authority_activation_error',detail:error instanceof Error?error.message:'unknown error'};}
    finally{pendingActivations--;}
    const audit={at:new Date().toISOString(),zone:zoneName,tenantId:payload.zone.tenantId||null,revision:payload.zone.revision||null,serial:payload.zone.serial||null,result};
    try{
      await fs.mkdir(root,{recursive:true,mode:0o700});
      await fs.appendFile(env.EDGE_DNS_AUDIT_FILE||path.join(root,'activation-audit.jsonl'),JSON.stringify(audit)+'\n',{encoding:'utf8',mode:0o600});
    }catch{return json(res,500,{ok:false,error:'audit_write_failed',activation:result});}
    return json(res,result.activated?200:409,{ok:result.activated,...result});
  });
}

if(process.argv[1]&&new URL(import.meta.url).pathname===path.resolve(process.argv[1])){
  const server=createAuthorityServer();
  const port=Number(process.env.PORT||8288);
  server.listen(port,process.env.EDGE_DNS_BIND_HOST||'127.0.0.1',()=>process.stdout.write('IZAKHONO DNS Authority Agent listening on '+(process.env.EDGE_DNS_BIND_HOST||'127.0.0.1')+':'+port+'\n'));
  const stop=()=>server.close(()=>process.exit(0));
  process.on('SIGTERM',stop);process.on('SIGINT',stop);
}
