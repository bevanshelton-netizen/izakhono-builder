import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
const publicHtml = await readFile(new URL('./public/index.html', import.meta.url), 'utf8');
const registry = JSON.parse(await readFile(new URL('./public/registry.json', import.meta.url), 'utf8'));
const appJs = await readFile(new URL('./public/app.js', import.meta.url), 'utf8');
const serviceWorker = await readFile(new URL('./public/sw.js', import.meta.url), 'utf8');
if (!['search','connecta','ai','cloud','commerce','nav','fortress'].every(slug => publicHtml.includes('data-pillar="' + slug + '"'))) throw new Error('seven-pillar navigation missing');
if (!publicHtml.includes('id="pillar-view"') || !publicHtml.includes('id="pillar-search-area"')) throw new Error('pillar workspace shell missing');
if (!appJs.includes('function renderPillarRoute()') || !appJs.includes("fetch('/api/pillars'") || !appJs.includes("fetch('/api/runtime'") || !appJs.includes("fetch('/api/search?q='")) throw new Error('pillar workspace API integration missing');
if (!serviceWorker.includes('izakhono-one-v2')) throw new Error('pillar workspace PWA cache version missing');
const deviceAI = registry.services.find(service => service.slug === 'one-ai-device');
if (!publicHtml.includes('ONE AI · Device Mode') || !publicHtml.includes('Use ONE AI on this device')) throw new Error('device-local AI entry point missing');
if (!deviceAI || deviceAI.status !== 'external-resilience' || !deviceAI.publicUrl.includes('izakhono-one-device-ai') || deviceAI.integration?.privacy?.promptProcessing !== 'device-local') throw new Error('device-local AI registry contract failed');
const port=8899;
const child=spawn(process.execPath,['server-entry.mjs'],{cwd:new URL('.',import.meta.url),env:{...process.env,PORT:String(port),SUPABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:'',IZAKHONO_ONE_RUNTIME_STATUS_RPC_URL:'',IZAKHONO_ONE_RUNTIME_STATUS_URL:'',IZAKHONO_SUPABASE_ANON_KEY:''},stdio:['ignore','pipe','pipe']});
const waitForServer=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('server start timeout')),5000);const onData=chunk=>{if(String(chunk).includes('IZAKHONO_ONE_ENGINE=READY')){clearTimeout(timer);child.stdout.off('data',onData);resolve();}};child.stdout.on('data',onData);child.stderr.on('data',chunk=>process.stderr.write(chunk));child.once('error',reject);child.once('exit',(code,signal)=>{clearTimeout(timer);reject(new Error(`server exited before ready: code=${code} signal=${signal}`));});});
try{await waitForServer;const get=async path=>{const response=await fetch(`http://127.0.0.1:${port}${path}`);return{status:response.status,body:await response.json()};};
const pillarRoutes=['/search','/connecta','/ai','/cloud','/commerce','/nav','/fortress'];
for (const routePath of pillarRoutes) {
  const pageResponse=await fetch(`http://127.0.0.1:${port}${routePath}`);
  const pageHtml=await pageResponse.text();
  if(pageResponse.status!==200||!pageHtml.includes('id="pillar-view"'))throw new Error('pillar route failed: '+routePath);
}
const health=await get('/health');if(health.status!==200||health.body.status!=='ok'||health.body.parallelPillars!==7||health.body.serviceContracts!==7||health.body.pillarAdapters!==7||health.body.runtimePersistence?.access!=='read-only'||health.body.runtimePersistence?.configured!==false)throw new Error('health contract failed');
const pillars=await get('/api/pillars');if(pillars.status!==200||pillars.body.pillars.length!==7||pillars.body.pillars.some(x=>x.status!=='foundation'||x.execution!=='adapter_required'))throw new Error('pillar adapter endpoint failed');
const pillarNav=await get('/api/pillars/nav');if(pillarNav.status!==200||pillarNav.body.pillar.service!=='nav')throw new Error('pillar service endpoint failed');
const contracts=await get('/api/contracts');if(contracts.status!==200||contracts.body.contracts.length!==7)throw new Error('service contract endpoint failed');
const runtime=await get('/api/runtime');if(runtime.status!==200||runtime.body.runtime.length!==7||runtime.body.runtime.some(x=>x.state!=='foundation'||x.health!=='unknown')||runtime.body.source!=='foundation-fallback'||runtime.body.persistence?.readOk!==false)throw new Error('runtime state endpoint failed');
const runtimeNav=await get('/api/runtime/nav');if(runtimeNav.status!==200||runtimeNav.body.runtime.service_slug!=='nav'||runtimeNav.body.source!=='foundation-fallback')throw new Error('runtime service endpoint failed');
const services=await get('/api/search?q=nav');if(services.status!==200||!services.body.results.some(x=>x.slug==='nav'))throw new Error('search contract failed');
const deviceAISearch=await get('/api/search?q=device');if(deviceAISearch.status!==200||!deviceAISearch.body.results.some(x=>x.slug==='one-ai-device'))throw new Error('device-local AI service discovery failed');
const resolved=await get('/api/resolve/fortress');if(resolved.status!==200||resolved.body.slug!=='fortress'||!resolved.body.contract||!resolved.body.pillar||resolved.body.runtime.state!=='foundation')throw new Error('resolve contract failed');
const route=await get('/api/route/nav');if(route.status!==200||route.body.status!=='foundation'||route.body.runtime.state!=='foundation')throw new Error('route contract failed');
const policy=await get('/api/policy/commerce?action=payments');if(policy.status!==200||policy.body.decision!=='review')throw new Error('policy gate contract failed');
const denied=await get('/api/policy/commerce?action=unknown_action');if(denied.status!==200||denied.body.decision!=='deny')throw new Error('policy deny contract failed');
console.log('IZAKHONO ONE smoke test: PASS');}finally{child.kill('SIGTERM');}
