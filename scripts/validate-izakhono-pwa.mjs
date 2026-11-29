import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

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
assert.match(worker, /url\.pathname\.startsWith\("\/api\/"\)/) === false; // API is excluded by the shell allow-list instead.
assert.match(worker, /SHELL_PATHS\.has\(url\.pathname\)/);
assert.match(worker, /request\.method !== "GET"/);
console.log("IZAKHONO AI PWA static acceptance checks passed.");
