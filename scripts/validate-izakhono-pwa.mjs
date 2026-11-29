import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";

const [html, manifestText, icon, installer, worker] = await Promise.all([
  readFile("public/index.html", "utf8"),
  readFile("public/manifest.webmanifest", "utf8"),
  readFile("public/icons/izakhono-ai.svg", "utf8"),
  readFile("public/pwa-install.js", "utf8"),
  readFile("public/service-worker.js", "utf8"),
]);
const manifest = JSON.parse(manifestText);
assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
assert.match(html, /id="installApp"/);
assert.match(html, /src="\/pwa-install\.js"/);
assert.equal(manifest.name, "IZAKHONO AI — Private Development Workspace");
assert.equal(manifest.short_name, "IZAKHONO AI");
assert.equal(manifest.display, "standalone");
assert.ok(manifest.icons.some(icon => icon.src === "/icons/izakhono-ai.svg" && icon.type === "image/svg+xml"));
assert.match(icon, /<svg[\s>]/);
assert.match(icon, /IZAKHONO AI/);
assert.match(installer, /beforeinstallprompt/);
assert.match(installer, /serviceWorker\.register\("\/service-worker\.js"/);
assert.match(worker, /SHELL_PATHS\.has\(url\.pathname\)/);
assert.match(worker, /request\.method !== "GET"/);
assert.match(html, /id="passkeyLogin"/);
assert.match(html, /id="passkeyEnroll"/);
assert.match(html, /id="passkeyLogout"/);
assert.match(html, /\/api\/admin\/passkeys\/authentication\/options/);
assert.match(html, /\/api\/admin\/passkeys\/authentication\/verify/);
assert.match(html, /\/api\/admin\/passkeys\/enrollment\/options/);
assert.match(html, /\/api\/admin\/passkeys\/enrollment\/verify/);
for (const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
  new Script(match[1], { filename: "public/index.html:inline-script" });
}
console.log("IZAKHONO AI PWA static acceptance checks passed.");
