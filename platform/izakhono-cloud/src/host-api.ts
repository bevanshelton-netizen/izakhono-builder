import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { RepositoryError, type CloudPermission, type PgPrincipal, type PostgresCloudRepository } from './postgres-repository.js';

export interface CloudHostApiOptions {
  repository:PostgresCloudRepository;
  bootstrapSecret:string;
  allowedOrigin?:string;
  maxBodyBytes?:number;
}
const securityHeaders={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'};
function respond(res:ServerResponse,status:number,value:unknown,origin:string|null,allowedOrigin:string){
  res.writeHead(status,{'content-type':'application/json; charset=utf-8',...securityHeaders,...(origin===allowedOrigin?{'access-control-allow-origin':allowedOrigin,'vary':'Origin'}:{})});
  res.end(JSON.stringify(value));
}
async function readJson(req:IncomingMessage,maxBytes:number):Promise<any>{
  let raw='';for await(const chunk of req){raw+=Buffer.isBuffer(chunk)?chunk.toString('utf8'):String(chunk);if(Buffer.byteLength(raw,'utf8')>maxBytes)throw new RepositoryError('body_too_large','Request body exceeds the permitted size',413);}
  try{return JSON.parse(raw||'{}');}catch{throw new RepositoryError('invalid_json','Request body must be valid JSON',400);}
}
function idempotency(req:IncomingMessage){return String(req.headers['idempotency-key']||'');}
function bearer(req:IncomingMessage){const value=String(req.headers.authorization||'');const match=value.match(/^Bearer (izk_live_[A-Za-z0-9_-]{32,})$/);return match?.[1]||'';}
function errorResponse(error:unknown){if(error instanceof RepositoryError)return{status:error.status,body:{error:error.code,message:error.message}};return{status:500,body:{error:'internal_error',message:'The request could not be completed'}};}

export function createCloudHostApi(options:CloudHostApiOptions):Server{
  if(!options.bootstrapSecret||options.bootstrapSecret.length<32)throw new Error('A bootstrap secret of at least 32 characters is required');
  const allowedOrigin=options.allowedOrigin||'http://127.0.0.1:8787';
  const maxBodyBytes=options.maxBodyBytes??65536;
  const server=createServer(async(req,res)=>{
    const origin=typeof req.headers.origin==='string'?req.headers.origin:null;
    try{
      if(origin&&origin!==allowedOrigin){respond(res,403,{error:'origin_not_allowed'},origin,allowedOrigin);return;}
      if(req.method==='OPTIONS'){
        res.writeHead(204,{...securityHeaders,'access-control-allow-origin':origin===allowedOrigin?allowedOrigin:'null','access-control-allow-methods':'GET,POST,DELETE,OPTIONS','access-control-allow-headers':'authorization,content-type,idempotency-key,x-izk-confirm-destruction,x-izk-bootstrap-secret','access-control-max-age':'600','vary':'Origin'});res.end();return;
      }
      const url=new URL(req.url||'/', 'http://127.0.0.1');
      if(url.pathname==='/v1/health'&&req.method==='GET'){
        const healthy=await options.repository.health();respond(res,healthy?200:503,{status:healthy?'ok':'degraded',service:'izakhono-cloud-control-plane',version:'0.2.0',adapter:'disabled'},origin,allowedOrigin);return;
      }
      if(url.pathname==='/v1/admin/bootstrap'&&req.method==='POST'){
        const result=await options.repository.bootstrapOwner(String(req.headers['x-izk-bootstrap-secret']||''),options.bootstrapSecret);
        respond(res,201,{token:result.token,token_id:result.tokenId,warning:'Store this token securely. It is shown once and cannot be retrieved again.'},origin,allowedOrigin);return;
      }
      const rawToken=bearer(req);const principal:PgPrincipal|null=rawToken?await options.repository.authenticate(rawToken):null;
      if(!principal){respond(res,401,{error:'unauthorized'},origin,allowedOrigin);return;}
      if(url.pathname==='/v1/admin/tokens'&&req.method==='POST'){
        const body=await readJson(req,maxBodyBytes);
        const result=await options.repository.issueProjectToken(principal,{projectId:typeof body.project_id==='string'?body.project_id:'',subject:typeof body.subject==='string'?body.subject:'',permissions:Array.isArray(body.permissions)?body.permissions:[],expiresInDays:typeof body.expires_in_days==='number'?body.expires_in_days:undefined});
        respond(res,201,{token:result.token,token_id:result.tokenId,expires_at:result.expiresAt,warning:'Store this token securely. It is shown once and cannot be retrieved again.'},origin,allowedOrigin);return;
      }
      const tokenMatch=url.pathname.match(/^\\/v1\\/admin\\/tokens\\/([^/]+)$/);
      if(tokenMatch&&req.method==='DELETE'){
        await options.repository.revokeProjectToken(principal,decodeURIComponent(tokenMatch[1]));
        respond(res,200,{revoked:true},origin,allowedOrigin);return;
      }
      if(url.pathname==='/v1/admin/tokens'&&req.method==='POST'){
        const body=await readJson(req,maxBodyBytes);
        const permissions=Array.isArray(body.permissions)?body.permissions as CloudPermission[]:[];
        const projectIds=Array.isArray(body.project_ids)?body.project_ids.filter((value:unknown):value is string=>typeof value==='string'):[];
        const issued=await options.repository.issueToken(principal,{subject:typeof body.subject==='string'?body.subject:'',permissions,projectIds,expiresAt:typeof body.expires_at==='string'?body.expires_at:undefined});
        respond(res,201,{token:issued.token,token_id:issued.tokenId,expires_at:issued.expiresAt,warning:'Store this token securely. It is shown once and cannot be retrieved again.'},origin,allowedOrigin);return;
      }
      const tokenMatch=url.pathname.match(/^\\/v1\\/admin\\/tokens\\/([^/]+)$/);
      if(tokenMatch&&req.method==='DELETE'){
        await options.repository.revokeToken(principal,decodeURIComponent(tokenMatch[1]));
        respond(res,200,{ok:true,revoked:true},origin,allowedOrigin);return;
      }
      if(url.pathname==='/v1/organizations'&&req.method==='GET'){
        respond(res,200,{items:[{id:principal.organizationId,name:'IZAKHONO'}]},origin,allowedOrigin);return;
      }
      if(url.pathname==='/v1/projects'&&req.method==='GET'){
        respond(res,200,{items:await options.repository.listProjects(principal)},origin,allowedOrigin);return;
      }
      if(url.pathname==='/v1/projects'&&req.method==='POST'){
        const body=await readJson(req,maxBodyBytes);const project=await options.repository.createProject(principal,{name:typeof body.name==='string'?body.name:'',region:typeof body.region==='string'?body.region:undefined},idempotency(req));
        respond(res,201,{project},origin,allowedOrigin);return;
      }
      if(url.pathname==='/v1/compute/instances'&&req.method==='GET'){
        const projectId=url.searchParams.get('project_id')||'';respond(res,200,{items:await options.repository.listInstances(principal,projectId)},origin,allowedOrigin);return;
      }
      if(url.pathname==='/v1/compute/instances'&&req.method==='POST'){
        const body=await readJson(req,maxBodyBytes);
        const result=await options.repository.createInstance(principal,{projectId:typeof body.project_id==='string'?body.project_id:'',name:typeof body.name==='string'?body.name:'',profileId:typeof body.profile_id==='string'?body.profile_id:'',image:typeof body.image==='string'?body.image:''},idempotency(req));
        respond(res,202,result,origin,allowedOrigin);return;
      }
      const instanceMatch=url.pathname.match(/^\\/v1\\/compute\\/instances\\/([^/]+)$/);
      if(instanceMatch&&req.method==='GET'){
        const instance=await options.repository.getInstance(principal,decodeURIComponent(instanceMatch[1]));respond(res,200,{instance},origin,allowedOrigin);return;
      }
      if(instanceMatch&&req.method==='DELETE'){
        const confirmation=String(req.headers['x-izk-confirm-destruction']||'');
        const operation=await options.repository.requestDeleteInstance(principal,decodeURIComponent(instanceMatch[1]),confirmation);
        respond(res,202,{operation},origin,allowedOrigin);return;
      }
      const operationMatch=url.pathname.match(/^\\/v1\\/operations\\/([^/]+)$/);
      if(operationMatch&&req.method==='GET'){
        const operation=await options.repository.getOperation(principal,decodeURIComponent(operationMatch[1]));respond(res,200,{operation},origin,allowedOrigin);return;
      }
      if(url.pathname==='/v1/usage'&&req.method==='GET'){
        const projectId=url.searchParams.get('project_id')||'';respond(res,200,await options.repository.getUsage(principal,projectId),origin,allowedOrigin);return;
      }
      respond(res,404,{error:'not_found'},origin,allowedOrigin);
    }catch(error){const result=errorResponse(error);respond(res,result.status,result.body,origin,allowedOrigin);}
  });
  server.requestTimeout=15_000;
  server.headersTimeout=10_000;
  server.keepAliveTimeout=5_000;
  server.maxRequestsPerSocket=1_000;
  return server;
}
