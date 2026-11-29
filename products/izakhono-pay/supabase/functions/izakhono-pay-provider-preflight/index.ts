import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "https://pay.izakhono.africa",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const out = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return out({ ok: false, error: "method_not_allowed" }, 405);

  try {
    const appIdPresent = Boolean((Deno.env.get("IKHOKHA_APP_ID") || "").trim());
    const appSecretPresent = Boolean((Deno.env.get("IKHOKHA_APP_SECRET") || "").trim());
    const liveFlag = (Deno.env.get("IKHOKHA_LIVE_CHECKOUT_ENABLED") || "").toLowerCase() === "true";
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return out({ ok: false, error: "readiness_service_unavailable" }, 503);
    const db = createClient(supabaseUrl, serviceKey);

    const [{ data: activation, error: activationError }, { data: gate, error: gateError }, { data: connections, error: connectionError }] =
      await Promise.all([
        db.from("pay_live_activation_control").select("live_enabled,gate_decision,changed_at")
          .eq("provider", "ikhokha").order("changed_at", { ascending: false }).limit(1).maybeSingle(),
        db.from("pay_gate_decisions").select("decision,money_movement_allowed,blocker_count,conditional_count,passed_count,evaluated_at")
          .order("evaluated_at", { ascending: false }).limit(1).maybeSingle(),
        db.from("pay_provider_connections").select("status,external_account_ref,capabilities")
          .eq("provider", "ikhokha").in("status", ["ready", "active"]),
      ]);

    const databaseChecksPassed = !activationError && !gateError && !connectionError;
    const providerConnectionReady = Boolean(connections?.some((c: any) =>
      Boolean(c.external_account_ref) && c.capabilities?.checkout === true
    ));
    const gateAllowsMoney = gate?.decision === "GO" && gate?.money_movement_allowed === true;
    const activationAllowsMoney = activation?.live_enabled === true && activation?.gate_decision === "GO";
    const credentialsReady = appIdPresent && appSecretPresent;
    const liveReady = databaseChecksPassed && credentialsReady && liveFlag &&
      providerConnectionReady && gateAllowsMoney && activationAllowsMoney;

    return out({
      ok: true,
      provider: "ikhokha",
      integration_mode: liveReady ? "live_activation_verified" : credentialsReady ? "credentials_present_gates_closed" : "configuration_required",
      checks: {
        app_id_configured: appIdPresent,
        app_secret_configured: appSecretPresent,
        provider_connection_ready: providerConnectionReady,
        live_checkout_environment_flag: liveFlag,
        launch_gate_go: gateAllowsMoney,
        provider_activation_go: activationAllowsMoney,
        readiness_database_available: databaseChecksPassed,
        signed_webhook_required: true,
        money_movement_performed: false,
      },
      latest_gate: gate ? {
        decision: gate.decision, blockers: gate.blocker_count,
        conditionals: gate.conditional_count, passed: gate.passed_count,
        evaluated_at: gate.evaluated_at,
      } : null,
      ready_for_live_activation: liveReady,
      live_money_movement_allowed: liveReady,
      message: "Readiness is derived from configured credentials, provider connection, database launch evidence and the same activation gate enforced by the payment-link endpoint. This check does not perform a payment.",
    });
  } catch {
    return out({ ok: false, error: "readiness_check_failed" }, 500);
  }
});