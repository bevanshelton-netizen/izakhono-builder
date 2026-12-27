const ID = /^[a-z0-9][a-z0-9_-]{2,79}$/i;
const HEX = /^[a-f0-9]{64}$/;
const RELEASE_DIGEST = /^sha256:[a-f0-9]{64}$/;
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
});
const makeId = prefix => prefix + "_" + crypto.randomUUID().replaceAll("-", "");

function validBinding(value) {
  return value && ID.test(value.tenant_id || "") && ID.test(value.platform_id || "") &&
    ID.test(value.release_id || "") && RELEASE_DIGEST.test(value.release_digest || "") &&
    ID.test(value.execution_host_id || "") &&
    ID.test(value.host_evidence_ref || "") && HEX.test(value.host_evidence_digest || "") &&
    ID.test(value.edge_evidence_ref || "") && HEX.test(value.edge_evidence_digest || "");
}

function assertOwner(principal, tenantId, platformId) {
  if (!principal || principal.authenticated !== true || principal.active !== true ||
      principal.role !== "OWNER" || principal.tenantId !== tenantId ||
      principal.platformId !== platformId || typeof principal.principalId !== "string" ||
      !principal.principalId.trim()) {
    throw new Error("FORTRESS_OWNER_AUTHORITY_REQUIRED");
  }
  return principal;
}

export function createJarvisReleaseApprovalService({ db, ownerAuthority, now = () => Date.now() }) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new TypeError("D1 database prepare() and atomic batch() are required");
  }
  if (!ownerAuthority || typeof ownerAuthority.authenticate !== "function") {
    throw new TypeError("trusted ownerAuthority.authenticate(request) is required");
  }

  async function principalFor(req, tenantId, platformId, action) {
    return assertOwner(await ownerAuthority.authenticate(req, { tenantId, platformId, action }), tenantId, platformId);
  }

  async function create(req, payload) {
    if (!validBinding(payload)) return json({ ok: false, error: "Invalid or incomplete release evidence binding" }, 400);
    const observedAt = now();
    const expiresAt = Date.parse(payload.expires_at);
    if (!Number.isFinite(expiresAt) || expiresAt <= observedAt || expiresAt - observedAt > 24 * 60 * 60 * 1000) {
      return json({ ok: false, error: "expires_at must be in the future and no more than 24 hours away" }, 400);
    }
    let principal;
    try { principal = await principalFor(req, payload.tenant_id, payload.platform_id, "jarvis.release_approval.create"); }
    catch { return json({ ok: false, error: "Unauthorized owner scope" }, 401); }

    const approvalId = makeId("rap");
    const createdAt = new Date(observedAt).toISOString();
    const detail = {
      release_id: payload.release_id,
      release_digest: payload.release_digest,
      execution_host_id: payload.execution_host_id,
      host_evidence_ref: payload.host_evidence_ref,
      host_evidence_digest: payload.host_evidence_digest,
      edge_evidence_ref: payload.edge_evidence_ref,
      edge_evidence_digest: payload.edge_evidence_digest,
      expires_at: new Date(expiresAt).toISOString()
    };
    try {
      await db.batch([
        db.prepare("INSERT INTO jarvis_release_approvals(id,tenant_id,platform_id,release_id,release_digest,execution_host_id,host_evidence_ref,host_evidence_digest,edge_evidence_ref,edge_evidence_digest,status,proposed_by,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,'proposed',?,?,?)")
          .bind(approvalId, payload.tenant_id, payload.platform_id, payload.release_id, payload.release_digest,
            payload.execution_host_id, payload.host_evidence_ref, payload.host_evidence_digest,
            payload.edge_evidence_ref, payload.edge_evidence_digest, principal.principalId,
            new Date(expiresAt).toISOString(), createdAt),
        db.prepare("INSERT INTO jarvis_release_approval_events(id,approval_id,tenant_id,platform_id,event_type,actor_id,detail_json,occurred_at) VALUES(?,?,?,?,?,?,?,?)")
          .bind(makeId("rae"), approvalId, payload.tenant_id, payload.platform_id, "approval.proposed",
            principal.principalId, JSON.stringify(detail), createdAt)
      ]);
      return json({ ok: true, approval_id: approvalId, status: "proposed", execution: "not-performed" }, 201);
    } catch {
      return json({ ok: false, error: "Release approval could not be persisted" }, 503);
    }
  }

  async function decide(req, approvalId, payload) {
    if (!ID.test(approvalId || "")) return json({ ok: false, error: "Invalid approval id" }, 400);
    const decision = payload?.decision;
    const reason = typeof payload?.reason === "string" ? payload.reason.trim() : "";
    if (!["approved", "rejected"].includes(decision) || !reason || reason.length > 2000) {
      return json({ ok: false, error: "decision must be approved or rejected and reason must contain 1–2000 characters" }, 400);
    }
    const candidate = await db.prepare("SELECT tenant_id,platform_id,status,expires_at FROM jarvis_release_approvals WHERE id=?")
      .bind(approvalId).first();
    if (!candidate) return json({ ok: false, error: "Approval not found" }, 404);
    let principal;
    try {
      principal = await principalFor(req, candidate.tenant_id, candidate.platform_id, "jarvis.release_approval.decide");
    } catch { return json({ ok: false, error: "Unauthorized owner scope" }, 401); }

    const observedAt = now();
    const decidedAt = new Date(observedAt).toISOString();
    const decisionId = makeId("rad");
    try {
      const results = await db.batch([
        db.prepare("INSERT INTO jarvis_release_approval_decisions(id,approval_id,tenant_id,platform_id,decision,approver_id,reason,decided_at) SELECT ?,id,tenant_id,platform_id,?,?,?,? FROM jarvis_release_approvals WHERE id=? AND tenant_id=? AND platform_id=? AND status='proposed' AND expires_at>?")
          .bind(decisionId, decision, principal.principalId, reason, decidedAt, approvalId,
            principal.tenantId, principal.platformId, decidedAt),
        db.prepare("UPDATE jarvis_release_approvals SET status=?,approver_id=?,decision_id=?,reason=?,decided_at=? WHERE id=? AND tenant_id=? AND platform_id=? AND status='proposed' AND expires_at>? AND EXISTS(SELECT 1 FROM jarvis_release_approval_decisions WHERE id=? AND approval_id=?)")
          .bind(decision, principal.principalId, decisionId, reason, decidedAt, approvalId,
            principal.tenantId, principal.platformId, decidedAt, decisionId, approvalId),
        db.prepare("INSERT INTO jarvis_release_approval_events(id,approval_id,tenant_id,platform_id,event_type,actor_id,detail_json,occurred_at) SELECT ?,?,?,?, ?,?,?,? WHERE EXISTS(SELECT 1 FROM jarvis_release_approval_decisions WHERE id=? AND approval_id=?)")
          .bind(makeId("rae"), approvalId, principal.tenantId, principal.platformId,
            "approval." + decision, principal.principalId, JSON.stringify({ decision_id: decisionId, reason }),
            decidedAt, decisionId, approvalId)
      ]);
      const inserted = Number(results?.[0]?.meta?.changes || 0);
      const updated = Number(results?.[1]?.meta?.changes || 0);
      if (inserted !== 1 || updated !== 1) {
        return json({ ok: false, error: "Approval not found, expired, out of scope, or already decided" }, 409);
      }
      return json({ ok: true, approval_id: approvalId, decision_id: decisionId, decision,
        approver_id: principal.principalId, execution: "not-performed" }, 201);
    } catch {
      return json({ ok: false, error: "Approval decision conflicted or could not be committed" }, 409);
    }
  }

  async function verify(binding) {
    if (!validBinding(binding)) throw new TypeError("FORTRESS release approval binding is incomplete");
    const observedAt = new Date(now()).toISOString();
    const result = await db.prepare("SELECT a.id,a.tenant_id,a.platform_id,a.release_id,a.release_digest,a.execution_host_id,a.host_evidence_ref,a.host_evidence_digest,a.edge_evidence_ref,a.edge_evidence_digest,a.approver_id,a.expires_at,a.decided_at,d.id AS verified_decision_id,d.decision FROM jarvis_release_approvals a JOIN jarvis_release_approval_decisions d ON d.approval_id=a.id AND d.tenant_id=a.tenant_id AND d.platform_id=a.platform_id AND d.id=a.decision_id AND d.approver_id=a.approver_id AND d.decision=a.status WHERE a.tenant_id=? AND a.platform_id=? AND a.release_id=? AND a.release_digest=? AND a.execution_host_id=? AND a.host_evidence_ref=? AND a.host_evidence_digest=? AND a.edge_evidence_ref=? AND a.edge_evidence_digest=? AND a.status='approved' AND d.decision='approved' AND a.expires_at>? ORDER BY a.decided_at DESC LIMIT 2")
      .bind(binding.tenant_id, binding.platform_id, binding.release_id, binding.release_digest,
        binding.execution_host_id, binding.host_evidence_ref, binding.host_evidence_digest,
        binding.edge_evidence_ref, binding.edge_evidence_digest, observedAt).all();
    const rows = result?.results || [];
    if (rows.length !== 1) throw new Error(rows.length ? "FORTRESS release approval is ambiguous" : "FORTRESS exact release approval not found or expired");
    const row = rows[0];
    return {
      approved: true,
      decision: row.decision,
      tenant_id: row.tenant_id,
      platform_id: row.platform_id,
      release_id: row.release_id,
      release_digest: row.release_digest,
      execution_host_id: row.execution_host_id,
      host_evidence_ref: row.host_evidence_ref,
      host_evidence_digest: row.host_evidence_digest,
      edge_evidence_ref: row.edge_evidence_ref,
      edge_evidence_digest: row.edge_evidence_digest,
      approver_id: row.approver_id,
      approval_id: row.id,
      decision_id: row.verified_decision_id,
      expires_at: row.expires_at
    };
  }

  async function route(req) {
    const url = new URL(req.url);
    if (url.pathname === "/api/jarvis/release-approvals") {
      if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });
      let payload; try { payload = await req.json(); } catch { return json({ ok: false, error: "Expected application/json" }, 400); }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) return json({ ok: false, error: "Expected JSON object" }, 400);
      return create(req, payload);
    }
    const match = url.pathname.match(/^\/api\/jarvis\/release-approvals\/([^/]+)\/decision$/);
    if (match) {
      if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });
      let payload; try { payload = await req.json(); } catch { return json({ ok: false, error: "Expected application/json" }, 400); }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) return json({ ok: false, error: "Expected JSON object" }, 400);
      return decide(req, decodeURIComponent(match[1]), payload);
    }
    return null;
  }

  return Object.freeze({ create, decide, verify, route });
}
