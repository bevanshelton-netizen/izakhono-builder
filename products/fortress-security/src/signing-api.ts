import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { loadEd25519SigningService, type FortressSigningPurpose } from './ed25519-signing.js';

const token=process.env.FORTRESS_SIGNING_API_TOKEN||'';
let signer:ReturnType<typeof loadEd25519SigningService>|null=null;
try{signer=loadEd25519SigningService(process.env);}catch{signer=null;}
const allowedPurposes=new Set<FortressSigningPurpose>(['izakhono-edge-dns-zone','izakhono-edge-config']);

function json(res:ServerResponse,status:number,value:unknown){
  const body=JSON.stringify(value);
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','content-length':Buffer.byteLength(body)});
  res.end(body);
}
function authorized(req:IncomingMessage){
  const supplied=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  if(!token||token.length<32||supplied.length!==token.length)return false;
  return timingSafeEqual(Buffer.from(supplied),Buffer.from(token));
}
function readBody(req:IncomingMessage,maxBytes=1024*1024):Promise<any>{
  return new Promise((resolve,reject)=>{
    const chunks:Buffer[]=[];let size=0;let settled=false;
    req.on('data',(chunk:Buffer|string)=>{
      if(settled)return;
      const buffer=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
      size+=buffer.length;
      if(size>maxBytes){settled=true;reject(new Error('request_body_too_large'));req.destroy();return;}
      chunks.push(buffer);
    });
    req.on('end',()=>{
      if(settled)return;
      try{settled=true;resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}
      catch{settled=true;reject(new Error('invalid_json_body'));}
    });
    req.on('error',error=>{if(!settled){settled=true;reject(error);}});
  });
}

const server=createServer(async(req,res)=>{
  const url=new URL(req.url||'/','http://'+(req.headers.host||'localhost'));
  if(req.method==='GET'&&url.pathname==='/health'){
    return json(res,signer&&token.length>=32?200:503,{ok:Boolean(signer&&token.length>=32),service:'FORTRESS signing boundary',keyCustody:'process-local-software'});
  }
  if(!authorized(req))return json(res,401,{ok:false,error:'unauthorized'});
  if(!signer)return json(res,503,{ok:false,error:'signing_key_unavailable'});
  if(req.method==='POST'&&url.pathname==='/v1/sign'){
    let body:any;try{body=await readBody(req);}catch(error){return json(res,413,{ok:false,error:error instanceof Error?error.message:'invalid_body'});}
    const purpose=body?.purpose as FortressSigningPurpose;
    if(!allowedPurposes.has(purpose)||!body.payload||typeof body.payload!=='object'||Array.isArray(body.payload))return json(res,400,{ok:false,error:'invalid_signing_request'});
    try{return json(res,200,{ok:true,...signer.signPayload({payload:body.payload,purpose})});}
    catch(error){return json(res,403,{ok:false,error:error instanceof Error?error.message:'signing_rejected'});}
  }
  const keyMatch=url.pathname.match(/^\/v1\/keys\/([A-Za-z0-9_-]{3,128})$/);
  if(req.method==='GET'&&keyMatch){
    const purpose=url.searchParams.get('purpose') as FortressSigningPurpose;
    if(!allowedPurposes.has(purpose))return json(res,400,{ok:false,error:'invalid_signing_purpose'});
    try{return json(res,200,{ok:true,keyId:keyMatch[1],algorithm:'Ed25519',publicKeyPem:signer.exportPublicKeyPem({keyId:keyMatch[1],purpose})});}
    catch{return json(res,404,{ok:false,error:'signing_key_not_found'});}
  }
  if(req.method==='POST'&&url.pathname==='/v1/verify'){
    let body:any;try{body=await readBody(req);}catch(error){return json(res,413,{ok:false,error:error instanceof Error?error.message:'invalid_body'});}
    const purpose=body?.purpose as FortressSigningPurpose;
    if(!allowedPurposes.has(purpose)||!body.payload||!body.envelope)return json(res,400,{ok:false,error:'invalid_verification_request'});
    return json(res,200,{ok:true,...signer.verifyPayload({payload:body.payload,envelope:body.envelope,purpose})});
  }
  return json(res,404,{ok:false,error:'not_found'});
});
const port=Number(process.env.PORT||8290);
const host=process.env.FORTRESS_SIGNING_BIND_HOST||'127.0.0.1';
server.listen(port,host,()=>process.stdout.write('FORTRESS signing boundary listening on '+host+':'+port+'\n'));
