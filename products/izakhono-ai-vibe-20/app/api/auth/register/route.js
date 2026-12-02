import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { trustedServiceBase } from '../../../../lib/internal-url.js';

const COOKIE = 'connecta_session';
function engineUrl() { return trustedServiceBase(process.env.CONNECTA_ENGINE_URL); }
export async function POST(request) {
  const base = engineUrl();
  if (!base) return NextResponse.json({ok:false,error:'Identity service is not configured.'},{status:503});
  let body; try { body = await request.json(); } catch { return NextResponse.json({ok:false,error:'Invalid request.'},{status:400}); }
  const payload = {email:body.email,handle:body.handle,displayName:body.displayName,password:body.password};
  try {
    const upstream = await fetch(base+'/v1/auth/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),cache:'no-store',signal:AbortSignal.timeout(10000)});
    const data = await upstream.json().catch(()=>({ok:false,error:'Identity service returned an invalid response.'}));
    const token = typeof data.token === 'string' ? data.token : '';
    if (!upstream.ok || !data.ok || !token) return NextResponse.json({ok:false,error:data.error || 'Registration failed.'},{status:upstream.status || 400});
    delete data.token;
    const store = await cookies();
    store.set(COOKIE,token,{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',path:'/',maxAge:60*60*24*30});
    return NextResponse.json({ok:true,account:data.account || null},{headers:{'cache-control':'no-store'}});
  } catch { return NextResponse.json({ok:false,error:'Identity service is unavailable.'},{status:503}); }
}