import { NextResponse } from "next/server";
import { dbFetch } from "../../../lib/server-db";
import { createVenturePlan } from "../../../lib/venture-workflow";
import { requireVerifiedOwner } from "../../../lib/owner-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Creates a persisted venture workspace and its gated task plan.
 * Authentication must be enforced by the deployment gateway until the
 * application-level identity adapter is wired. No provider action is run.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireVerifiedOwner(request);
    if (auth.response) return auth.response;
    const owner = auth.user;
    const body = await request.json();
    const ownerId = owner.id;
    const businessEmail = owner.email;
    const requestedEmail = String(body?.email ?? "").trim().toLowerCase();
    if (requestedEmail && requestedEmail !== owner.email) {
      return NextResponse.json({ ok: false, error: "business_email_must_match_verified_owner" }, { status: 403 });
    }
    const plan = createVenturePlan({
      ventureName: String(body?.ventureName ?? ""),
      jurisdiction: body?.jurisdiction === "OTHER" ? "OTHER" : "ZA",
      entityType: body?.entityType ? String(body.entityType) : undefined,
      description: String(body?.description ?? ""),
      ownerId,
      paymentProvider: body?.paymentProvider === "ikhokha" ? "ikhokha" : undefined,
    });
    if (!businessEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(businessEmail)) {
      return NextResponse.json({ ok: false, error: "A valid business email is required." }, { status: 400 });
    }

    const existing = await dbFetch(
      `business_engine_workspaces?select=id,slug,owner_user_id&business_email=eq.${encodeURIComponent(businessEmail)}&limit=1`,
    );
    let workspace = Array.isArray(existing) ? existing[0] : null;
    if (workspace && workspace.owner_user_id && workspace.owner_user_id !== ownerId) {
      return NextResponse.json({ ok: false, error: "workspace_owned_by_another_verified_account" }, { status: 403 });
    }
    if (workspace && !workspace.owner_user_id) {
      const claimed = await dbFetch(
        `business_engine_workspaces?id=eq.${encodeURIComponent(workspace.id)}&owner_user_id=is.null`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify({ owner_user_id: ownerId }),
        },
      );
      if (Array.isArray(claimed) && claimed[0]) {
        workspace = claimed[0];
      } else {
        const refreshed = await dbFetch(
          `business_engine_workspaces?select=id,slug,owner_user_id&id=eq.${encodeURIComponent(workspace.id)}&limit=1`,
        );
        workspace = Array.isArray(refreshed) ? refreshed[0] : null;
        if (workspace?.owner_user_id !== ownerId) {
          return NextResponse.json({ ok: false, error: "workspace_ownership_conflict" }, { status: 409 });
        }
      }
    }
    if (!workspace) {
      const created = await dbFetch("business_engine_workspaces?select=id,slug,owner_user_id", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          business_name: plan.brief.ventureName,
          business_email: businessEmail,
          slug: plan.id.replace(/^venture-/, ""),
          owner_user_id: ownerId,
        }),
      });
      workspace = Array.isArray(created) ? created[0] : null;
    }
    if (!workspace?.id || workspace.owner_user_id !== ownerId) {
      throw new Error("Workspace ownership could not be verified.");
    }

    const jobRows = await dbFetch("business_engine_jobs?select=id", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        workspace_id: workspace.id,
        job_type: "venture_creation",
        status: "awaiting_approval",
        priority: 20,
        payload: { plan, execution_mode: "approval_gated" },
        result: {},
      }),
    });
    const job = Array.isArray(jobRows) ? jobRows[0] : null;
    if (!job?.id) throw new Error("Venture plan was not persisted as an execution record.");

    const steps = await dbFetch("business_engine_job_steps", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(plan.tasks.map((task, index) => ({
        job_id: job.id,
        step_key: task.id,
        title: task.title,
        provider: "izakhono-native",
        status: task.state === "ready" ? "queued" : "blocked",
        output: { requiresApproval: task.requiresApproval, prerequisites: task.prerequisites, outputs: task.outputs, position: index + 1 },
      }))),
    });
    return NextResponse.json({
      ok: true,
      status: "awaiting_approval",
      workspaceId: workspace.id,
      jobId: job.id,
      taskCount: plan.tasks.length,
      providerActionsExecuted: false,
      message: "Venture workspace and approval-gated plan created. No filings, payments, publication or provisioning have been triggered.",
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create venture workspace.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
