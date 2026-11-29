import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const out=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS") return new Response(null,{status:204,headers});
 if(req.method!=="POST") return out({ok:false,error:"method_not_allowed"},405);
 const appIdPresent=Boolean((Deno.env.get("IKHOKHA_APP_ID")||"").trim());
 const appSecretPresent=Boolean((Deno.env.get("IKHOKHA_APP_SECRET")||"").trim());
 const liveFlag=(Deno.env.get("IZAKHONO_PAY_LIVE_PROVIDER_ENABLED")||"").toLowerCase()==="true";
 const acquiringApproval=(Deno.env.get("IKHOKHA_ACQUIRING_APPROVAL_VERIFIED")||"").toLowerCase()==="true";
 const checks={
  app_id_configured:appIdPresent,
  app_secret_configured:appSecretPresent,
  live_provider_flag:liveFlag,
  acquiring_approval_flag:acquiringApproval,
  signed_webhook_required:true,
  sandbox_first:true,
  money_movement_performed:false
 };
 const credentialsReady=appIdPresent&&appSecretPresent;
 const readyForSandbox=credentialsReady;
 const readyForLive=credentialsReady&&liveFlag&&acquiringApproval;
 return out({
  ok:true,provider:"ikhokha",provider_account_mode:"sandbox_or_authorized_live",
  integration_mode:readyForLive?"live_activation_requested":readyForSandbox?"sandbox_ready":"configuration_required",
  checks,ready_for_sandbox_test:readyForSandbox,ready_for_live_activation:readyForLive,
  live_money_movement_allowed:false,
  message:"Preflight reports configuration presence only. Production activation requires independently verified acquiring approval and a successful controlled production end-to-end test."
 });
});