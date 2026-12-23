import { NextResponse } from 'next/server';

export const revalidate = 1800;

export async function GET() {
  try {
    const response = await fetch(
      'https://api.frankfurter.app/latest?from=USD&to=EUR,GBP,ZAR',
      { next: { revalidate: 1800 } }
    );
    if (!response.ok) {
      return NextResponse.json({ error: 'Reference FX source unavailable' }, { status: 503 });
    }
    const payload = await response.json() as {
      base?: string;
      date?: string;
      rates?: Record<string, number>;
    };
    const rates = payload.rates;
    if (
      payload.base !== 'USD' ||
      !payload.date ||
      !rates ||
      !Number.isFinite(rates.EUR) ||
      !Number.isFinite(rates.GBP) ||
      !Number.isFinite(rates.ZAR) ||
      rates.EUR <= 0 || rates.GBP <= 0 || rates.ZAR <= 0
    ) {
      return NextResponse.json({ error: 'FX source returned invalid data' }, { status: 502 });
    }
    return NextResponse.json(
      { base: 'USD', date: payload.date, rates, source: 'Frankfurter reference rates' },
      { headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600' } }
    );
  } catch {
    return NextResponse.json({ error: 'Reference FX source unavailable' }, { status: 503 });
  }
}
