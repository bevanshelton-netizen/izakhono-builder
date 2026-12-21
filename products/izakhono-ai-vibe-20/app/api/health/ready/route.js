import { NextResponse } from 'next/server';
import { trustedServiceBase } from '../../../../lib/internal-url.js';

export const dynamic = 'force-dynamic';
export async function GET() {
  const connectaBase = trustedServiceBase(process.env.CONNECTA_ENGINE_URL);
  const aiBase = trustedServiceBase(process.env.IZAKHONO_AI_GATEWAY_URL);
  const hasAiKey = Boolean(process.env.IZAKHONO_AI_GATEWAY_INTERNAL_KEY);
  const hasEntitlementMapping = Boolean(process.env.IZAKHONO_AI_ENTITY_ID && process.env.IZAKHONO_AI_PRODUCT_ID);
  if (!connectaBase || !aiBase || !hasAiKey || !hasEntitlementMapping) {
    return NextResponse.json({ok:false,ready:false,error:'Required private services or entitlement mapping are not configured.'},{status:503,headers:{'cache-control':'no-store'}});
  }
  try {
    const [connectaResponse, aiResponse] = await Promise.all([
      fetch(connectaBase+'/health',{cache:'no-store',signal:AbortSignal.timeout(5000)}),
      fetch(aiBase+'/healthz',{cache:'no-store',signal:AbortSignal.timeout(5000)})
    ]);
    const [connecta, ai] = await Promise.all([connectaResponse.json(),aiResponse.json()]);
    const connectaReady = connectaResponse.ok && connecta.ok === true &&
      connecta.database === 'ok' && connecta.storage === 'ok' &&
      connecta.productEngine === 'CONNECTA' && connecta.providerIndependent === true &&
      connecta.dependsOnAnotherProductEngine === false && connecta.externalServicesReplaceableAdaptersOnly === true &&
      connecta.behaviouralTracking === false;
    const aiReady = aiResponse.ok && ai.ok === true && ai.subscriber_access_configured === true &&
      Number(ai.owner_text_pool_available || 0) > 0;
    const ready = connectaReady && aiReady;
    return NextResponse.json({
      ok:ready,ready,service:'IZAKHONO AI 20.0 + VIBE 20.0',
      checks:{connecta:connectaReady,ai_gateway:aiReady,owned_model_capacity:Number(ai.owner_text_pool_available || 0)},
      payments_enabled:false,creator_payouts_enabled:false,public_release:false
    },{status:ready?200:503,headers:{'cache-control':'no-store'}});
  } catch {
    return NextResponse.json({ok:false,ready:false,error:'A required owned service failed its readiness probe.'},{status:503,headers:{'cache-control':'no-store'}});
  }
}