import creator from './index';
import { handleOneWorkflow } from './one-workflow-api';
import { handleOneWorkflowExecution } from './one-workflow-execution';
import { handleOneMasterAssembly } from './one-master-assembly';
import { handleOneDistribution } from './one-distribution';
import { oneWorkflowUiScript } from './one-workflow-ui';
import { openMontageHtml, openMontageManifest, openMontageServiceWorker, openMontageIcon } from './openmontage-pwa';

type WorkerEnv = Parameters<typeof creator.fetch>[1];

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && (url.pathname === '/openmontage' || url.pathname === '/openmontage/')) return new Response(openMontageHtml, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    if (request.method === 'GET' && url.pathname === '/openmontage/manifest.webmanifest') return new Response(JSON.stringify(openMontageManifest), { headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    if (request.method === 'GET' && url.pathname === '/openmontage/sw.js') return new Response(openMontageServiceWorker, { headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-cache', 'service-worker-allowed': '/openmontage/' } });
    if (request.method === 'GET' && url.pathname === '/openmontage/icon.svg') return new Response(openMontageIcon, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
    if ((request.method === 'POST' || request.method === 'GET' || request.method === 'OPTIONS') && url.pathname.startsWith('/api/one/workflow')) {
      if (/^\/api\/one\/workflow\/[^/]+\/distribution$/.test(url.pathname)) return handleOneDistribution(request, env, url.pathname);
      if (/^\/api\/one\/workflow\/[^/]+\/master$/.test(url.pathname)) return handleOneMasterAssembly(request, env, url.pathname);
      if (/^\/api\/one\/workflow\/[^/]+\/(approve|execute|poll)$/.test(url.pathname)) return handleOneWorkflowExecution(request, env, url.pathname);
      return handleOneWorkflow(request, env, url.pathname);
    }
    const response = await creator.fetch(request, env, ctx);
    if (request.method === 'GET' && url.pathname === '/' && response.headers.get('content-type')?.includes('text/html')) {
      const html = await response.text();
      return new Response(html.replace('</body>', oneWorkflowUiScript + '</body>'), { status: response.status, headers: response.headers });
    }
    return response;
  },
};
