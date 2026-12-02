import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { trustedServiceBase } from '../../../../lib/internal-url.js';

export async function POST() {
  const store = await cookies();
  const token = store.get('connecta_session')?.value;
  const base = String(process.env.CONNECTA_ENGINE_URL || '').trim().replace(/\/+$/, '');
  if (base && token) {
    await fetch(base+'/v1/auth/logout',{method:'POST',headers:{authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(5000)}).catch(()=>{});
  }
  store.set('connecta_session','',{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',path:'/',maxAge:0});
  return NextResponse.json({ok:true});
}