import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { trustedServiceBase } from '../../../../lib/internal-url.js';
import { trustedServiceBase } from '../../../../lib/internal-url.js';

export async function GET() {
  const base = trustedServiceBase(process.env.CONNECTA_ENGINE_URL);
  const token = (await cookies()).get('connecta_session')?.value;
  if (!base || !token) return NextResponse.json({ok:false,error:'Authentication required.'},{status:401});
  try {
    const response = await fetch(base+'/v1/me',{headers:{authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(8000)});
    const data = await response.json().catch(()=>({ok:false}));
    if (!response.ok || !data.ok) return NextResponse.json({ok:false,error:'Authentication required.'},{status:401});
    return NextResponse.json({ok:true,account:data.account},{headers:{'cache-control':'no-store'}});
  } catch { return NextResponse.json({ok:false,error:'Identity service unavailable.'},{status:503}); }
}