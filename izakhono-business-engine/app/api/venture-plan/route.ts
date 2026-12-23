import { NextResponse } from "next/server";
import { createVenturePlan } from "../../../lib/venture-workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Creates a previewable venture plan. This endpoint deliberately does not
 * persist records or trigger external actions. Persistence and execution
 * require the authenticated workspace/approval integration.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const plan = createVenturePlan({
      ventureName: String(body?.ventureName ?? ""),
      jurisdiction: body?.jurisdiction === "OTHER" ? "OTHER" : "ZA",
      entityType: body?.entityType ? String(body.entityType) : undefined,
      description: String(body?.description ?? ""),
      ownerId: String(body?.ownerId ?? ""),
      paymentProvider: body?.paymentProvider === "ikhokha" ? "ikhokha" : undefined,
    });
    return NextResponse.json({ ok: true, mode: "plan-preview", plan }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create venture plan.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
