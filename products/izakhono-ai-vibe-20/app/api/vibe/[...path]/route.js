import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { trustedServiceBase } from '../../../../lib/internal-url.js';

export const dynamic = 'force-dynamic';
async function proxy(request, context) {
  const base = trustedServiceBase(process.env.CONNECTA_ENGINE_URL);
  const token = (await cookies()).get('connecta_session')?.value;
  if (!base || !token) return NextResponse.json({ok:false,error:'Authentication required.'},{status:401});
  if (!base || !token) return NextResponse.json({ok:false,error:'Authentication required or identity service is not configured.'},{status:401});
  const targetBase = new URL(base);
  const {path=[]} = await context.params;
  const suffix = path.map(segment=>encodeURIComponent(segment)).join('/');
  const incoming = new URL(request.url);
  const target = new URL(targetBase.toString().replace(/\/$/,'')+'/v1/'+suffix);
  target.search = incoming.search;
  const method = request.method.toUpperCase();
  const isMediaCreate = suffix === 'media' && method === 'POST';
  const isMediaContent = /^media\/[0-9a-f-]+\/content$/i.test(suffix) && ['GET','PUT'].includes(method);
  const isVibeFeed = suffix === 'vibe/feed' && method === 'GET';
  const isVibeCreate = suffix === 'vibe/videos' && method === 'POST';
  const isVibeAction = /^vibe\/videos\/[0-9a-f-]+\/(likes|comments)$/i.test(suffix) && ['GET','POST'].includes(method);
  if (!(isMediaCreate || isMediaContent || isVibeFeed || isVibeCreate || isVibeAction)) {
    return NextResponse.json({ok:false,error:'VIBE route is not available.'},{status:404});
  }
  const headers = new Headers({authorization:'Bearer '+token,accept:request.headers.get('accept') || '*/*'});
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type',contentType);
  const body = ['GET','HEAD'].includes(method) ? undefined : await request.arrayBuffer();
  try {
    const upstream = await fetch(target,{method,headers,body,cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(30000)});
    const responseHeaders = new Headers();
    const type = upstream.headers.get('content-type');
    if (type) responseHeaders.set('content-type',type);
    responseHeaders.set('cache-control','private, no-store');
    responseHeaders.set('x-content-type-options','nosniff');
    return new NextResponse(await upstream.arrayBuffer(),{status:upstream.status,headers:responseHeaders});
  } catch { return NextResponse.json({ok:false,error:'CONNECTA media and identity engine is unavailable.'},{status:503}); }
}
export async function GET(request,context){return proxy(request,context);}
export async function POST(request,context){return proxy(request,context);}
export async function PUT(request,context){return proxy(request,context);}
export async function DELETE(request,context){return proxy(request,context);}