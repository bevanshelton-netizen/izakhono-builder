import { NextResponse } from "next/server";
import { dbFetch } from "../../../../../lib/server-db";
import { requireVerifiedOwner } from "../../../../../lib/owner-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STAGES = new Set(["identity", "compliance", "brand", "website", "commerce", "communications", "marketing", "acceptance"]);

async function ownedJob(jobId: string, ownerId: string) {
  const jobs = await dbFetch(`business_engine_jobs?select=id,workspace_id,status& id=eq.${encodeURIComponent(jobId)}&limit=1`.replace("& id=", "&id="));
  const job = Array.isArray(jobs) ? jobs[0] : null;
  if (!job?.id || !job.workspace_id) return null;
  const workspaces = await dbFetch(`business_engine_workspaces?select=id,owner_user_id&id=eq.${encodeURIComponent(job.workspace_id)}&owner_user_id=eq.${encodeURIComponent(ownerId)}&limit=1`);
  const workspace = Array.isArray(workspaces) ? workspaces[0] : null;
  return workspace ? { job, workspace } : null;
}

export async function GET(request: Request, context: { params: Promise<{ jobId: string }> }) {
  const auth = await requireVerifiedOwner(request);
  if (auth.response) return auth.response;
  try {
    const { jobId } = await context.params;
    const owned = await ownedJob(jobId, auth.user.id);
    if (!owned) return NextResponse.json({ ok: false, error: "venture_not_found" }, { status: 404 });
    const decisions = await dbFetch(`business_engine_venture_decisions?select=id,stage_key,decision,reason,evidence_ref,created_at&job_id=eq.${encodeURIComponent(jobId)}&owner_user_id=eq.${encodeURIComponent(auth.user.id)}&order=created_at.asc`);
    return NextResponse.json({ ok: true, decisions: Array.isArray(decisions) ? decisions : [], execution: "not-performed" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load venture decisions.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(request: Request, context: { params: Promise<{ jobId: string }> }) {
  const auth = await requireVerifiedOwner(request);
  if (auth.response) return auth.response;
  try {
    const { jobId } = await context.params;
    const owned = await ownedJob(jobId, auth.user.id);
    if (!owned) return NextResponse.json({ ok: false, error: "venture_not_found" }, { status: 404 });
    const body = await request.json();
    const stageKey = String(body?.stageKey ?? "");
    const decision = String(body?.decision ?? "");
    const reason = String(body?.reason ?? "").trim();
    const evidenceRef = body?.evidenceRef == null ? null : String(body.evidenceRef).trim();
    if (!STAGES.has(stageKey)) return NextResponse.json({ ok: false, error: "invalid_stage" }, { status: 400 });
    if (decision !== "approved" && decision !== "rejected") return NextResponse.json({ ok: false, error: "decision_must_be_approved_or_rejected" }, { status: 400 });
    if (!reason || reason.length > 2000) return NextResponse.json({ ok: false, error: "decision_reason_required" }, { status: 400 });
    if (evidenceRef && evidenceRef.length > 500) return NextResponse.json({ ok: false, error: "evidence_reference_too_long" }, { status: 400 });
    const rows = await dbFetch("business_engine_venture_decisions?select=id,stage_key,decision,reason,evidence_ref,created_at", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        job_id: jobId,
        workspace_id: owned.workspace.id,
        owner_user_id: auth.user.id,
        stage_key: stageKey,
        decision,
        reason,
        evidence_ref: evidenceRef,
      }),
    });
    const recorded = Array.isArray(rows) ? rows[0] : null;
    if (!recorded?.id) throw new Error("Approval decision was not recorded.");
    return NextResponse.json({ ok: true, decision: recorded, execution: "not-performed", message: "Owner decision recorded. No task or external action was executed." }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to record owner decision.";
    const conflict = /duplicate|unique|already exists/i.test(message);
    return NextResponse.json({ ok: false, error: conflict ? "decision_already_recorded" : message }, { status: conflict ? 409 : 500 });
  }
}
