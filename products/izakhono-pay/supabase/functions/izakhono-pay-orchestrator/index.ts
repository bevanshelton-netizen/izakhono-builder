import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Content-Type":"application/json","Cache-Control":"no-store"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
Deno.serve(async(req)=>{
  if(req.method==="OPTIONS") return new Response(null,{status:204,headers:cors});
  if(req.method!=="POST") return json({ok:false,error:"method_not_allowed"},405);
  const authorization=req.headers.get("authorization");
  if(!authorization) return json({ok:false,error:"authorization_required"},401);
  try {
    const publicClient=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:authorization}}});
    const {data:{user},error:authError}=await publicClient.auth.getUser();
    if(authError||!user) return json({ok:false,error:"authenticated_user_required"},401);
    const b=await req.json();
    const action=String(b.action||"route");
    const sb=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if(action==="route"){
      const {data,error}=await sb.rpc("pay_quote_route",{p_amount:Number(b.amount),p_currency:String(b.currency||""),p_merchant_account_id:b.merchant_account_id??null});
      if(error) throw error;
      return json({ok:true,service:"IZAKHONO PAY Orchestrator",mode:"controlled_pilot",route:data,money_movement:false});
    }
    if(action==="create_transaction"){
      const {data,error}=await sb.rpc("pay_create_transaction",{p_external_reference:String(b.external_reference),p_amount:Number(b.amount),p_currency:String(b.currency),p_idempotency_key:String(b.idempotency_key||b.external_reference),p_merchant_account_id:b.merchant_account_id??null,p_provider:String(b.provider||"ikhokha")});
      if(error) throw error;
      return json({ok:true,service:"IZAKHONO PAY Orchestrator",transaction:data,money_movement:false});
    }
    if(action==="status") return json({ok:false,error:"direct_status_mutation_disabled",reason:"Payment status may only change after provider-specific authoritative reconciliation."},403);
    if(action==="request_refund"){
      const {data,error}=await sb.rpc("pay_request_refund",{p_external_reference:String(b.external_reference),p_amount:Number(b.amount),p_currency:String(b.currency),p_idempotency_key:String(b.idempotency_key||`${b.external_reference}:refund:${b.amount}`),p_provider:String(b.provider||"ikhokha"),p_reason:b.reason??null});
      if(error) throw error;
      return json({ok:true,refund:data,mode:"controlled_pilot",money_movement:false});
    }
    if(action==="reconciliation_summary"){
      const {data,error}=await sb.rpc("pay_reconciliation_summary",{p_provider:b.provider?String(b.provider):null});
      if(error) throw error;
      return json({ok:true,reconciliation:data,money_movement:false});
    }
    return json({ok:false,error:"unsupported_action"},400);
  } catch(e) {
    return json({ok:false,error:e instanceof Error?e.message:"invalid_request"},400);
  }
});