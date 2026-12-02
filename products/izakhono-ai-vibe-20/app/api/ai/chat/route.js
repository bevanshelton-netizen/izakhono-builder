import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { trustedServiceBase } from '../../../../lib/internal-url.js';

export const dynamic = 'force-dynamic';
export async function POST(request) {
  const store = await cookies();
  const token = store.get('connecta_session')?.value;
  const identityBase = trustedServiceBase(process.env.CONNECTA_ENGINE_URL);
  const gatewayBase = trustedServiceBase(process.env.IZAKHONO_AI_GATEWAY_URL);
  const gatewayKey = String(process.env.IZAKHONO_AI_GATEWAY_INTERNAL_KEY || '');
  if (!token || !identityBase) return NextResponse.json({ok:false,error:'Authentication required.'},{status:401});
  if (!gatewayBase || !gatewayKey) return NextResponse.json({ok:false,error:'IZAKHONO AI runtime is not configured.'},{status:503});
  let payload;
  try { payload = await request.json(); } catch { return NextResponse.json({ok:false,error:'Invalid request.'},{status:400}); }
  if (!Array.isArray(payload.messages) || payload.messages.length < 1 || payload.messages.length > 20) return NextResponse.json({ok:false,error:'Conversation is too long.'},{status:422});
  const messages = [];
  let total = 0;
  for (const item of payload.messages) {
    if (!item || !['user','assistant'].includes(item.role) || typeof item.content !== 'string') return NextResponse.json({ok:false,error:'Invalid message.'},{status:422});
    const content = item.content.trim();
    if (!content || content.length > 8000) return NextResponse.json({ok:false,error:'Message must be between 1 and 8,000 characters.'},{status:422});
    total += content.length;
    messages.push({role:item.role,content});
  }
  if (total > 32000 || messages[messages.length-1].role !== 'user') return NextResponse.json({ok:false,error:'Conversation limit exceeded.'},{status:422});
  try {
    const identity = await fetch(identityBase+'/v1/me',{headers:{authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(8000)});
    const identityData = await identity.json().catch(()=>({ok:false}));
    if (!identity.ok || !identityData.ok || !identityData.account?.id) return NextResponse.json({ok:false,error:'Authentication required.'},{status:401});
    const gateway = await fetch(gatewayBase+'/api/v1/chat',{
      method:'POST',
      headers:{'content-type':'application/json','x-izakhono-ai-key':gatewayKey},
      body:JSON.stringify({
        entity_id:String(process.env.IZAKHONO_AI_ENTITY_ID || 'izakhono-africa').toLowerCase(),
        subject:String(identityData.account.id).toLowerCase(),
        product:String(process.env.IZAKHONO_AI_PRODUCT_ID || 'izakhono-ai-20').toLowerCase(),
        access_mode:'subscriber',
        route:'owned',
        data_classification:'internal',
        messages
      }),
      cache:'no-store',
      signal:AbortSignal.timeout(120000)
    });
    const data = await gateway.json().catch(()=>({ok:false}));
    const output = data.output;
    const answer = typeof data.answer === 'string' ? data.answer
      : typeof output === 'string' ? output
      : typeof output?.text === 'string' ? output.text
      : typeof output?.message?.content === 'string' ? output.message.content
      : typeof output?.choices?.[0]?.message?.content === 'string' ? output.choices[0].message.content : '';
    if (!gateway.ok || data.ok !== true || data.route !== 'owned' || !answer.trim()) {
      return NextResponse.json({ok:false,error:data.error || 'Owned AI inference is not currently available.'},{status:503});
    }
    return NextResponse.json({ok:true,answer,model:data.model,route:'owned'},{headers:{'cache-control':'no-store'}});
  } catch { return NextResponse.json({ok:false,error:'IZAKHONO AI gateway is unavailable.'},{status:503}); }
}