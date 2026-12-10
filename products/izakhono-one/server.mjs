import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serviceContracts, resolveService, supports } from './services/contracts.mjs';
import { prepareAction } from './services/action.mjs';
import { prepareServiceDispatch } from './services/dispatcher.mjs';
import { adapterRegistry, prepareAdapter } from './services/adapters.mjs';
import { supportedNotificationChannels } from './services/notifications.mjs';
import { publicRuntimeView } from './services/runtime.mjs';
import { listPillars, pillarDescriptor, preparePillarRequest } from './services/pillars.mjs';
import { authorizeRequest, evaluateAuthorization, fortressPermissions, fortressRoles, fortressResourceScopes } from './services/fortress.mjs';
import { prepareSearchRequest, searchModes, searchProviders } from './services/search.mjs';
import { createSearchApi } from './services/search-api.mjs';
import { createOneAIChat } from './services/chat.mjs';
import { createNodeControlApi } from './services/node-control-api.mjs';
import { createNodeAttestationApi } from './services/node-attestation-api.mjs';
import { createHttpNodeEvidenceProvider } from './services/http-node-evidence-provider.mjs';
import { createSupabaseOwnerAuthenticator } from './services/supabase-owner-auth.mjs';

const root = fileURLToPath(new URL('./public/', import.meta.url));
const port = Number(process.env.PORT || 8781);
const registry = JSON.parse(await readFile(join(root, 'registry.json'), 'utf8'));
const parallel = [
  {slug:'search',name:'IZAKHONO SEARCH',category:'Discovery',icon:'⌕',description:'African-first web, local, business, product and content discovery with AI answers and private search.',status:'foundation',publicUrl:'/search'},
  {slug:'connecta',name:'CONNECTA',category:'Community',icon:'◉',description:'Social network, communities, messaging, creators, business pages, jobs and marketplace connections.',status:'foundation',publicUrl:'/connecta'},
  {slug:'ai',name:'ONE AI',category:'Intelligence',icon:'✦',description:'Personal, business, school and developer intelligence with creation, analysis and automation.',status:'foundation',publicUrl:'/ai'},
  {slug:'cloud',name:'ONE CLOUD',category:'Workspace',icon:'☁',description:'Files, documents, sheets, presentations, mail, calendar and team collaboration.',status:'foundation',publicUrl:'/cloud'},
  {slug:'commerce',name:'ONE COMMERCE',category:'Commerce',icon:'◇',description:'Marketplace, storefronts, payments, invoicing, digital products and controlled advertising.',status:'foundation',publicUrl:'/commerce'},
  {slug:'nav',name:'IZAKHONO NAV',category:'Mobility & Safety',icon:'⌖',description:'Navigation, driver safety, emergency response, fleet intelligence and African road intelligence.',status:'foundation',publicUrl:'/nav'},
  {slug:'fortress',name:'FORTRESS',category:'Security',icon:'◆',description:'Identity protection, fraud signals, device intelligence, permissions and security audit.',status:'foundation',publicUrl:'/fortress'}
];
const contracts = Object.fromEntries(Object.entries(serviceContracts).map(([slug,c])=>[slug,{...c,dependencies:slug==='fortress'?['one']:['one','fortress'],api_version:'v1',policy_class:'foundation',enabled:true}]));
const services = [...parallel, ...registry.services.filter(service => !parallel.some(p => p.name === service.name))];
const bySlug = new Map(services.map(service => [service.slug, service]));
const runtime = new Map(parallel.map(service => [service.slug, {service_slug:service.slug,state:'foundation',health:'unknown',version:'v1',last_check_at:null}]));
const searchApi = createSearchApi();
const oneAIChat = createOneAIChat({env:process.env});
const nodeControlApi = createNodeControlApi({ url:process.env.SUPABASE_URL, key:process.env.SUPABASE_SERVICE_ROLE_KEY, schema:process.env.SUPABASE_SCHEMA || 'one', controlToken:process.env.IZAKHONO_CONTROL_TOKEN, nodeTokens:process.env.IZAKHONO_NODE_TOKENS_JSON });
const nodeControl = nodeControlApi.control;
const nodeEvidenceProvider = createHttpNodeEvidenceProvider();
const nodeOwnerAuthenticator = createSupabaseOwnerAuthenticator({ url:process.env.SUPABASE_URL, serviceRoleKey:process.env.SUPABASE_SERVICE_ROLE_KEY, allowedOwnerIds:process.env.IZAKHONO_OWNER_USER_IDS });
const nodeAttestationApi = createNodeAttestationApi({ url:process.env.SUPABASE_URL, key:process.env.SUPABASE_SERVICE_ROLE_KEY, schema:process.env.SUPABASE_SCHEMA || 'one', evidenceVerifier:nodeEvidenceProvider, authenticateOwner:nodeOwnerAuthenticator.contract.configured ? headers => nodeOwnerAuthenticator.authenticate(headers) : undefined, authorizeOwner:(principal,action) => evaluateAuthorization({ principal, action, resource:'security:node01', sensitive:true }) });
const hasControlAuth = headers => Boolean(String(process.env.IZAKHONO_CONTROL_TOKEN || '').trim()) && String(headers.authorization || '') === `Bearer ${String(process.env.IZAKHONO_CONTROL_TOKEN).trim()}`;
const builderInternalUrl = String(process.env.IZAKHONO_BUILDER_INTERNAL_URL || '').trim().replace(/\/+$/, '');
const flowInternalUrl = String(process.env.IZAKHONO_FLOW_INTERNAL_URL || '').trim().replace(/\/+$/, '');
const json = (res, status, body) => { res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); res.end(JSON.stringify(body)); };
async function readJsonRequest(req, maxBytes = 65536) { const chunks=[]; let size=0; let tooLarge=false; for await (const chunk of req) { size+=chunk.length; if (size>maxBytes) { tooLarge=true; chunks.length=0; continue; } if (!tooLarge) chunks.push(chunk); } if (tooLarge) return {ok:false,status:413,error:'payload_too_large'}; const body=Buffer.concat(chunks).toString('utf8'); try { return {ok:true,value:JSON.parse(body||'{}')}; } catch { return {ok:false,status:400,error:'invalid_json'}; } }
const mime = path => ({'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8','.svg':'image/svg+xml'}[extname(path)] || 'application/octet-stream');
function search(query) { const q=String(query||'').trim().toLowerCase(); if(!q)return services; return services.filter(service=>[service.name,service.slug,service.category,service.description].join(' ').toLowerCase().includes(q)); }
function builderDescriptor() { return {integrated:true,superApp:'IZAKHONO ONE',service:'IZAKHONO BUILDER',bridge:'owned-service-bridge',engineIndependent:true,sourceOfTruth:'izakhono-builder',internalHealthConfigured:Boolean(builderInternalUrl),publicRoute:'gated-until-independently-verified',promises:['describe-once','responsive-web-pwa','desktop-mobile-ready','owned-source','validation','controlled-publish'],privacy:{tracking:false,profiling:false,advertisingIdentifiers:false}}; }
function flowDescriptor() { return {integrated:true,superApp:'IZAKHONO ONE',service:'IZAKHONO FLOW',bridge:'owned-service-bridge',engineIndependent:true,sourceOfTruth:'products/izakhono-flow',internalHealthConfigured:Boolean(flowInternalUrl),publicRoute:'gated-until-independently-verified',workflow:['lead','qualify','quote','pay','fulfil','invoice','support','retain','report'],boundaries:['entity-and-platform-scoped','verified-payment-only','advisory-ai','replaceable-adapters'],privacy:{tracking:false,profiling:false,advertisingIdentifiers:false}}; }
async function proxyHealth(res,baseUrl,path,descriptor,errorPrefix){ if(!baseUrl)return json(res,503,{ok:false,error:errorPrefix+'_internal_route_not_configured',...descriptor}); try { const upstream=await fetch(baseUrl+path,{headers:{accept:'application/json'},signal:AbortSignal.timeout(3000)}); let body={}; try{body=await upstream.json();}catch{} return json(res,upstream.ok?200:502,{ok:upstream.ok&&body?.ok!==false,configured:true,engineIndependent:true,upstreamStatus:upstream.status,service:body}); } catch { return json(res,502,{ok:false,error:errorPrefix+'_internal_health_unreachable',configured:true,engineIndependent:true}); } }
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url||'/','http://localhost');
  if(url.pathname==='/health')return json(res,200,{status:'ok',platform:'IZAKHONO ONE',engine:registry.engine,services:services.length,parallelPillars:parallel.length,serviceContracts:Object.keys(contracts).length,pillarAdapters:7,adapterRegistry:adapterRegistry().length,noTracking:true,policyGate:true,actionGate:true,fortressGate:true,notificationChannels:supportedNotificationChannels(),runtimeState:true,dispatcher:true,searchAdapter:true,searchStore:searchApi.contract(),builderIntegration:{integrated:true,configured:Boolean(builderInternalUrl),engineIndependent:true},flowIntegration:{integrated:true,configured:Boolean(flowInternalUrl),engineIndependent:true}});
  if(url.pathname==='/api/nodes' && req.method==='GET'){
    if(!hasControlAuth(req.headers))return json(res,401,{ok:false,error:'control_authentication_required'});
    const result=await nodeControl.listReady();return json(res,result.ok?200:503,result);
  }
  if(url.pathname==='/api/nodes' && req.method==='POST'){
    const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});
    const result=await nodeControl.register(req.headers,parsed.value);return json(res,result.ok?201:(result.status||503),result);
  }
  if(url.pathname.startsWith('/api/nodes/')){
    const parts=url.pathname.split('/').filter(Boolean);
    const nodeId=parts[2]?decodeURIComponent(parts[2]):'';
    const action=parts[3]||'';
    if(!nodeId)return json(res,404,{ok:false,error:'node_route_not_found'});
    if(action==='attestation-keys'&&parts.length===4&&req.method==='POST'){
      const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});
      const result=await nodeAttestationApi.enrollKey(req.headers,nodeId,parsed.value);
      return json(res,result.ok?201:(result.status||503),result);
    }
    if(action==='attestation-keys'&&parts.length===6&&parts[5]==='rotate'&&req.method==='POST'){
      const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});
      const result=await nodeAttestationApi.rotateKey(req.headers,nodeId,decodeURIComponent(parts[4]),parsed.value);
      return json(res,result.ok?200:(result.status||503),result);
    }
    if(action==='attestation-keys'&&parts.length===6&&parts[5]==='revoke'&&req.method==='POST'){
      const result=await nodeAttestationApi.revokeKey(req.headers,nodeId,decodeURIComponent(parts[4]));
      return json(res,result.ok?200:(result.status||503),result);
    }
    if(action==='attestation-challenges'&&req.method==='POST'){
      const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});
      const result=await nodeAttestationApi.createChallenge(req.headers,{...parsed.value,node_id:nodeId});
      return json(res,result.ok?201:(result.status||503),result);
    }
    if(action==='attestations'&&req.method==='POST'){
      const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});
      const result=await nodeAttestationApi.submitAttestation(nodeId,parsed.value);
      return json(res,result.ok?200:(result.status||503),result);
    }
  }
  if(url.pathname.startsWith('/api/nodes/')){
    const parts=url.pathname.split('/').filter(Boolean);const nodeId=parts[2]?decodeURIComponent(parts[2]):'';const action=parts[3]||'';
    if(!nodeId||!action)return json(res,404,{ok:false,error:'node_route_not_found'});
    const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});
    const input={...parsed.value,node_id:nodeId};let result;
    if(action==='heartbeat'&&req.method==='POST')result=await nodeControl.heartbeat(req.headers,input);
    else if(action==='workload'&&req.method==='POST')result=await nodeControl.authorizeWorkload(req.headers,input);
    else if(action==='drain'&&req.method==='POST')result=await nodeControl.drain(req.headers,input);
    else if(action==='deploy'&&req.method==='POST'){
      if(!hasControlAuth(req.headers))return json(res,401,{ok:false,error:'control_authentication_required'});
      return json(res,409,{ok:false,error:'independent_node_attestation_required',deployment_verified:false});
    } else return json(res,404,{ok:false,error:'node_route_not_found'});
    return json(res,result.ok?200:(result.status||503),result);
  }
  if(url.pathname==='/api/chat/health'&&req.method==='GET'){const health=await oneAIChat.health();return json(res,health.ok?200:503,health);}
  if(url.pathname==='/api/chat'&&req.method==='POST'){const parsed=await readJsonRequest(req,32768);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});try{return json(res,200,await oneAIChat.chat(parsed.value.messages));}catch(error){const status=Number.isInteger(error.statusCode)?error.statusCode:503;return json(res,status,{ok:false,error:error.code||'one_ai_unavailable',message:error.publicMessage||'ONE AI is not available right now.'});}}
  if(url.pathname==='/api/fortress'&&req.method==='GET')return json(res,200,{ok:true,version:'v1',mode:'prepare_only',gate:'FORTRESS',decisions:['allow','deny','review'],roles:fortressRoles(),permissions:fortressPermissions(),resourceScopes:fortressResourceScopes(),audit:{enabled:true,persistent:false,mode:'foundation'},sideEffects:false});
  if(url.pathname==='/api/fortress/authorize'&&req.method==='POST'){const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});const input=parsed.value;const normalized={...input,action:String(input.action||'').trim()==='read'?'read':'execute'};const decision=authorizeRequest(normalized);return json(res,decision.decision==='deny'?403:decision.decision==='review'?202:200,{ok:decision.decision==='allow',mode:'prepare_only',...decision});}
  if(url.pathname==='/api/adapters')return json(res,200,{ok:true,version:'v1',mode:'prepare_only',adapters:adapterRegistry()});
  if(url.pathname.startsWith('/api/adapters/')){const slug=decodeURIComponent(url.pathname.slice('/api/adapters/'.length));const adapter=adapterRegistry().find(item=>item.service===slug);return adapter?json(res,200,{ok:true,adapter}):json(res,404,{ok:false,error:'adapter_not_found'});}
  if(url.pathname==='/api/pillars')return json(res,200,{ok:true,version:'v1',pillars:listPillars()});
  if(url.pathname.startsWith('/api/pillars/')){const slug=decodeURIComponent(url.pathname.slice('/api/pillars/'.length));const pillar=pillarDescriptor(slug);return pillar?json(res,200,{ok:true,pillar}):json(res,404,{ok:false,error:'pillar_not_found'});}
  if(url.pathname==='/api/contracts')return json(res,200,{ok:true,version:'v1',contracts:parallel.map(service=>({service_slug:service.slug,...contracts[service.slug]}))});
  if(url.pathname==='/api/runtime')return json(res,200,{ok:true,version:'v1',runtime:parallel.map(service=>publicRuntimeView(runtime.get(service.slug)))});
  if(url.pathname.startsWith('/api/runtime/')){const slug=decodeURIComponent(url.pathname.slice('/api/runtime/'.length));if(!runtime.has(slug))return json(res,404,{ok:false,error:'runtime_service_not_found'});return json(res,200,{ok:true,runtime:publicRuntimeView(runtime.get(slug))});}
  if(url.pathname==='/api/notifications/capabilities')return json(res,200,{ok:true,channels:supportedNotificationChannels()});
  if(url.pathname==='/api/action'&&req.method==='POST'){const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});const input=parsed.value;const service=bySlug.get(String(input.service||''));if(!service||!contracts[service.slug])return json(res,404,{ok:false,error:'service_not_found'});const prepared=prepareAction({...input,service:service.slug});return json(res,prepared.policy.decision==='deny'?403:200,{...prepared,mode:'prepare_only',sideEffects:false});}
  if(url.pathname==='/api/dispatch'&&req.method==='POST'){const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});const input=parsed.value;const service=bySlug.get(String(input.service||''));if(!service||!contracts[service.slug])return json(res,404,{ok:false,error:'service_not_found'});const prepared=prepareServiceDispatch({...input,service:service.slug,runtime:runtime.get(service.slug)});return json(res,prepared.reason==='fortress_authorization_denied'?403:prepared.reason==='fortress_review_required'?202:200,prepared);}
  if(url.pathname==='/api/adapter-request'&&req.method==='POST'){const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});const input=parsed.value;const service=bySlug.get(String(input.service||''));if(!service||!contracts[service.slug])return json(res,404,{ok:false,error:'service_not_found'});return json(res,200,prepareAdapter({...input,service:service.slug,runtime:runtime.get(service.slug)}));}
  if(url.pathname==='/api/search/request'&&req.method==='POST'){const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});const prepared=prepareSearchRequest({...parsed.value,runtime:runtime.get('search')});return json(res,prepared.reason==='fortress_authorization_denied'?403:prepared.reason==='fortress_review_required'?202:200,prepared);}
  if(url.pathname==='/api/search/capabilities'&&req.method==='GET')return json(res,200,{ok:true,version:'v1',modes:searchModes(),providers:searchProviders(),mode:'prepare_only',tracking:false});
  if(url.pathname==='/api/search/index'&&req.method==='GET'){const result=await searchApi.read();return json(res,result.ok?200:503,result);}
  if(url.pathname==='/api/search/index/prepare'&&req.method==='POST'){const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});const input=parsed.value||{};const result=await searchApi.prepare({principal:input.principal,records:Array.isArray(input.records)?input.records:[],expectedVersion:input.expectedVersion??null,correlationId:input.correlationId,generatedAt:input.generatedAt});return json(res,result.reason==='fortress_authorization_denied'?403:result.reason==='fortress_review_required'?202:result.reason==='search_store_unavailable'?503:200,result);}
  if(url.pathname==='/api/pillar-request'&&req.method==='POST'){const parsed=await readJsonRequest(req);if(!parsed.ok)return json(res,parsed.status,{ok:false,error:parsed.error});const input=parsed.value;return json(res,200,preparePillarRequest(input));}
  if(url.pathname.startsWith('/api/policy/')){const slug=decodeURIComponent(url.pathname.slice('/api/policy/'.length));const action=String(url.searchParams.get('action')||'').trim();const service=bySlug.get(slug);if(!service||!contracts[slug])return json(res,404,{error:'service_not_found'});if(!action)return json(res,400,{error:'action_required',service:slug});const known=action==='read'||supports(slug,action);const decision=known?'review':'deny';return json(res,200,{ok:true,service:slug,action,policy_class:contracts[slug].policy_class,decision,reason:known?'foundation_action_requires_service_policy':'unsupported_capability'});}
  if(url.pathname==='/api/builder')return json(res,200,builderDescriptor());
  if(url.pathname==='/api/builder/health')return proxyHealth(res,builderInternalUrl,'/api/health',builderDescriptor(),'builder');
  if(url.pathname==='/api/flow')return json(res,200,flowDescriptor());
  if(url.pathname==='/api/flow/health')return proxyHealth(res,flowInternalUrl,'/health',flowDescriptor(),'flow');
  if(url.pathname==='/api/search')return json(res,200,{query:url.searchParams.get('q')||'',results:search(url.searchParams.get('q')),count:search(url.searchParams.get('q')).length});
  if(url.pathname.startsWith('/api/resolve/')){const slug=decodeURIComponent(url.pathname.slice('/api/resolve/'.length));const service=bySlug.get(slug);return service?json(res,200,{...service,contract:contracts[slug]||null,pillar:pillarDescriptor(slug),runtime:runtime.has(slug)?publicRuntimeView(runtime.get(slug)):null}):json(res,404,{error:'service_not_found'});}
  if(url.pathname.startsWith('/api/route/')){const slug=decodeURIComponent(url.pathname.slice('/api/route/'.length));const service=bySlug.get(slug);if(!service)return json(res,404,{error:'service_not_found'});if(!service.publicUrl||!['verified','external-resilience','foundation'].includes(service.status))return json(res,409,{error:'route_not_publicly_verified',service});return json(res,200,{slug,route:service.publicUrl,status:service.status,runtime:runtime.has(slug)?publicRuntimeView(runtime.get(slug)):null});}
  let pathname=url.pathname==='/'?'/index.html':url.pathname;pathname=normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');const filePath=join(root,pathname);if(!filePath.startsWith(root))return json(res,403,{error:'forbidden'});try{const body=await readFile(filePath);res.writeHead(200,{'content-type':mime(filePath),'cache-control':pathname.endsWith('.html')?'no-cache':'public, max-age=300','x-content-type-options':'nosniff','referrer-policy':'no-referrer'});res.end(body);}catch{json(res,404,{error:'not_found'});}
});
const host=String(process.env.HOST||'127.0.0.1').trim();
server.listen(port,host,()=>{console.log('IZAKHONO_ONE_ENGINE=READY');console.log('PARALLEL_PILLARS='+parallel.length);console.log('SERVICE_CONTRACTS='+Object.keys(contracts).length);console.log('PILLAR_ADAPTERS=7');console.log('ADAPTER_REGISTRY='+adapterRegistry().length);console.log('POLICY_GATE=READY');console.log('ACTION_GATE=READY');console.log('FORTRESS_GATE=READY');console.log('DISPATCHER=READY');console.log('SEARCH_ADAPTER=READY');console.log('SEARCH_STORE=READY');console.log('NOTIFICATION_CHANNELS='+supportedNotificationChannels().length);console.log('RUNTIME_STATE=READY');console.log('BUILDER_INTEGRATION=READY');console.log('FLOW_INTEGRATION=READY');console.log('PORT='+port);});
