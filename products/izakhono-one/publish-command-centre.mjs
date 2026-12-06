import { readFile } from "node:fs/promises";

const projectUrl = "https://yfawrenhudjomhnglfhq.supabase.co";
const bucket = "izakhono-public";
const objectPath = "one/command.html";
const bundle = await readFile(new URL("public/command-standalone.html", import.meta.url));
const publicUrl = projectUrl + "/storage/v1/object/public/" + bucket + "/" + objectPath;

if (bundle.byteLength >= 1024 * 1024) {
  throw new Error("Owner shell exceeds the existing public bucket's 1 MiB object limit.");
}

if (process.env.IZAKHONO_ONE_PUBLISH_APPROVED !== "true") {
  console.log("DRY RUN — no public object was changed.");
  console.log("Target: " + publicUrl);
  console.log("Bundle bytes: " + bundle.byteLength);
  console.log("Set IZAKHONO_ONE_PUBLISH_APPROVED=true only after explicit production release approval.");
  process.exit(0);
}

const supabaseUrl = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
if (supabaseUrl !== projectUrl || !serviceKey) {
  throw new Error("Approved publication requires the matching owned Supabase URL and server-only service-role key.");
}

const upload = await fetch(supabaseUrl + "/storage/v1/object/" + bucket + "/" + objectPath, {
  method: "POST",
  headers: {
    apikey: serviceKey,
    authorization: "Bearer " + serviceKey,
    "content-type": "text/html; charset=utf-8",
    "x-upsert": "true"
  },
  body: bundle
});
if (!upload.ok) throw new Error("Static owner shell upload failed with HTTP " + upload.status);

const verify = await fetch(publicUrl, { method: "GET", headers: { "cache-control": "no-cache" } });
const contentType = verify.headers.get("content-type") || "";
const body = await verify.text();
if (!verify.ok || !contentType.toLowerCase().includes("text/html") || !body.includes("Command Centre")) {
  throw new Error("Public owner shell verification failed; HTTP " + verify.status + " · " + contentType);
}
console.log("IZAKHONO ONE owner shell published and HTTP-verified: " + publicUrl);
