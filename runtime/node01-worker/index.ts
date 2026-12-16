import postgres from "npm:postgres@3.4.3";

const DATABASE_URL = Deno.env.get("SUPABASE_DB_URL") ?? "";
if (!DATABASE_URL) throw new Error("SUPABASE_DB_URL_NOT_CONFIGURED");
const db = postgres(DATABASE_URL, { prepare: false, max: 1, idle_timeout: 20, connect_timeout: 10 });
const NODE_ID = "NODE01";
const VERSION = "1.0.0";
const LEASE_OWNER = "node01-software-runtime";

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function isAuthorized(req: Request) {
  const supplied = req.headers.get("x-izakhono-worker-token") ?? "";
  if (!supplied) return false;
  const rows = await db.unsafe(
    "select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1",
    ["izakhono_worker_trigger"],
  );
  const expected = rows[0]?.decrypted_secret ?? "";
  return expected.length > 0 && supplied === expected;
}

async function heartbeat() {
  const capabilities = ["node.inspect", "heartbeat", "runtime.health"];
  const workload = {
    logical_node_id: NODE_ID,
    identity_type: "software-runtime",
    runtime_host_is_separate: true,
    execution_provider: "IZAKHONO WebStart Edge Runtime",
    host_dependency: "none",
  };
  await db.unsafe(
    `insert into one.node_registry
      (node_id, environment, capabilities, runtime_version, state, health,
       last_seen_at, revision, security_posture, registered_at, desired_workload, metadata, updated_at)
     values ($1,'production',$2::jsonb,$3,'ready','healthy',now(),'node01-runtime-v1','ready',now(),$4::jsonb,$5::jsonb,now())
     on conflict (node_id) do update set
       capabilities=excluded.capabilities, runtime_version=excluded.runtime_version,
       state='ready', health='healthy', last_seen_at=now(), revision=excluded.revision,
       security_posture='ready', desired_workload=excluded.desired_workload,
       metadata=one.node_registry.metadata || excluded.metadata, updated_at=now()`,
    [NODE_ID, JSON.stringify(capabilities), VERSION, JSON.stringify(workload),
     JSON.stringify({ source: "node01-runtime-worker", host_dependency: "none", laptop_dependency: false })],
  );
  await db.unsafe(
    `update public.node01_control_state
     set execution_status='software-runtime-online', worker_status='attached',
         metadata=metadata || $2::jsonb, updated_at=now(), last_heartbeat_at=now()
     where id=$1`,
    [NODE_ID, JSON.stringify({
      software_runtime_worker: "node01-runtime-worker",
      software_runtime_worker_status: "healthy",
      software_runtime_version: VERSION,
      software_runtime_provider: "IZAKHONO WebStart Edge Runtime",
      external_compute_worker_attached: false,
      host_dependency: "none",
      laptop_dependency: false,
      last_runtime_heartbeat_at: new Date().toISOString(),
    })],
  );
  await db.unsafe(
    "insert into public.node01_worker_heartbeats (node_id,worker_name,status,metrics) values ($1,$2,'healthy',$3::jsonb)",
    [NODE_ID, "NODE01-SOFTWARE-RUNTIME", JSON.stringify({
      runtime_version: VERSION,
      execution_provider: "IZAKHONO WebStart Edge Runtime",
      host_dependency: "none",
      laptop_dependency: false,
      supported_tasks: ["node.inspect"],
      arbitrary_shell_execution: false,
    })],
  );
  await db.unsafe(
    "insert into one.node_events (node_id,event_type,payload) values ($1,'runtime.heartbeat',$2::jsonb)",
    [NODE_ID, JSON.stringify({ runtime_version: VERSION, health: "healthy" })],
  );
}

async function processInspectJob() {
  const next = await db.unsafe(
    "select task from one.node_jobs where node_id=$1 and status='queued' order by created_at asc limit 1",
    [NODE_ID],
  );
  if (next[0]?.task !== "node.inspect") {
    return { processed: 0, reason: next.length ? "task_not_enabled" : "queue_empty" };
  }
  const claimed = await db.unsafe(
    "select * from one.claim_node_job($1,$2,60)",
    [NODE_ID, LEASE_OWNER],
  );
  const job = claimed[0];
  if (!job) return { processed: 0, reason: "no_eligible_job" };

  const result = {
    node_id: NODE_ID,
    identity_type: "software-runtime",
    runtime_version: VERSION,
    health: "healthy",
    capabilities: ["node.inspect", "heartbeat", "runtime.health"],
    host_dependency: "none",
    inspected_at: new Date().toISOString(),
  };
  const finished = await db.unsafe(
    "select * from one.finish_node_job($1,$2,$3,'succeeded',$4::jsonb,null)",
    [job.id, NODE_ID, LEASE_OWNER, JSON.stringify(result)],
  );
  return { processed: finished.length, job_id: job.id, result };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply({ error: "METHOD_NOT_ALLOWED" }, 405);
  let authorized = false;
  try { authorized = await isAuthorized(req); } catch { authorized = false; }
  if (!authorized) return reply({ error: "UNAUTHORIZED" }, 401);
  try {
    await heartbeat();
    const jobs = await processInspectJob();
    return reply({
      ok: true,
      node_id: NODE_ID,
      identity_type: "software-runtime",
      runtime_version: VERSION,
      status: "healthy",
      host_dependency: "none",
      jobs,
      heartbeat_at: new Date().toISOString(),
    });
  } catch (error) {
    return reply({ ok: false, node_id: NODE_ID, status: "degraded", error: String(error).slice(0, 500) }, 500);
  }
});