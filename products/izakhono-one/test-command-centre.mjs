import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const html = await readFile(new URL("public/command.html", root), "utf8");
const js = await readFile(new URL("public/command.js", root), "utf8");
const css = await readFile(new URL("public/command.css", root), "utf8");
const sw = await readFile(new URL("public/sw.js", root), "utf8");
const authUi = await readFile(new URL("public/owner-auth-ui.js", root), "utf8");
const authConfig = await readFile(new URL("public/supabase-config.js", root), "utf8");
const manifest = JSON.parse(await readFile(new URL("public/manifest.webmanifest", root), "utf8"));
if (!html.includes("Content-Security-Policy") || !html.includes("script-src 'self'")) throw new Error("strict owner workspace CSP missing");
if (/<script>/.test(html)) throw new Error("inline scripts are not allowed in the owner workspace");
for (const marker of ["owner-lock", "owner-auth", "otp-request-form", "otp-verify-form", "owner-content", "owner-auth-ui.js", "owner-claim-form", "supabase-config.js", "pillar-grid", "refresh-command", "command.js", "command.css", "node-register-form", "node-list", "job-submit-form", "job-list", "node-token-panel"]) {
  if (!html.includes(marker)) throw new Error("command page missing " + marker);
}
for (const marker of ["/functions/v1/izakhono-one-api", "command_overview", "izakhono-one:owner-session:v1", "No service has been marked ready", "node_fleet", "job_queue", "nodeControl(\"/api/jobs\"", "agent-token", "agent-token/revoke", "Complete security review"]) {
  if (!js.includes(marker)) throw new Error("command client missing " + marker);
}
new Function(js);
new Function(authUi);
new Function(authConfig);
if (!css.includes("@media(max-width:760px)")) throw new Error("mobile layout missing");
if (!sw.includes("./command.html") || !sw.includes("./icon.svg")) throw new Error("offline app shell cache missing");
if (!manifest.icons?.some(icon => icon.src === "./icon.svg")) throw new Error("install icon missing from manifest");
if (!sw.includes("./owner-auth-ui.js") || !sw.includes("./supabase-config.js")) throw new Error("owner auth shell assets missing from cache");
if (!authUi.includes("create_user: false") || !authUi.includes("owner_session") || !authUi.includes("claim_token")) throw new Error("owner auth must disable signup and verify owner session");
if (!authConfig.includes("sb_publishable_")) throw new Error("public Supabase publishable key missing");
const port = 8907;
const child = spawn(process.execPath, ["server.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" },
  stdio: ["ignore", "pipe", "pipe"]
});
const wait = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("server start timeout")), 5000);
  child.stdout.on("data", chunk => {
    if (String(chunk).includes("IZAKHONO_ONE_ENGINE=READY")) {
      clearTimeout(timer);
      resolve();
    }
  });
  child.once("error", reject);
});
try {
  await wait;
  const page = await fetch("http://127.0.0.1:" + port + "/command.html");
  if (page.status !== 200 || !(await page.text()).includes("Command Centre")) throw new Error("command page route failed");
  const manifestResponse = await fetch("http://127.0.0.1:" + port + "/manifest.webmanifest");
  if (manifestResponse.headers.get("content-type")?.split(";")[0] !== "application/manifest+json") throw new Error("manifest content type failed");
  const iconResponse = await fetch("http://127.0.0.1:" + port + "/icon.svg");
  if (iconResponse.headers.get("content-type") !== "image/svg+xml") throw new Error("icon content type failed");
  for (const path of ["/api/contracts", "/api/runtime", "/api/builder", "/api/flow", "/api/fortress"]) {
    const response = await fetch("http://127.0.0.1:" + port + path);
    if (!response.ok) throw new Error(path + " endpoint failed");
  }
  const runtime = await fetch("http://127.0.0.1:" + port + "/api/runtime").then(response => response.json());
  if (runtime.runtime.some(item => item.state !== "foundation" || item.health !== "unknown")) throw new Error("foundation state must not be upgraded");
  console.log("IZAKHONO ONE command centre test: PASS");
} finally {
  child.kill("SIGTERM");
}
