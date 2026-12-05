import { NextResponse } from 'next/server';
export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'IZAKHONO AI 20.0 + VIBE 20.0',
    version: '0.1.0',
    mode: 'private-beta-foundation',
    identity: Boolean(process.env.CONNECTA_ENGINE_URL),
    ai_gateway: Boolean(process.env.IZAKHONO_AI_GATEWAY_URL && process.env.IZAKHONO_AI_GATEWAY_INTERNAL_KEY),
    payments_enabled: false,
    creator_payouts_enabled: false,
    livestreaming_enabled: false
  },{headers:{'cache-control':'no-store'}});
}