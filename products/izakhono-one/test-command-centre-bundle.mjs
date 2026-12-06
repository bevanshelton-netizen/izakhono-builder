import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const root = new URL("./", import.meta.url);
const html = await readFile(new URL("public/command-standalone.html", root), "utf8");
const publisher = await readFile(new URL("publish-command-centre.mjs", root), "utf8");
assert.ok(html.includes("IZAKHONO ONE"));
assert.ok(html.includes("command_overview"));
assert.ok(html.includes("owner_session"));
assert.ok(html.includes("https://yfawrenhudjomhnglfhq.supabase.co"));
assert.ok(html.includes("Content-Security-Policy"));
assert.ok(!html.includes('href="./styles.css"'));
assert.ok(!html.includes('href="./command.css"'));
assert.ok(!html.includes('src="./command.js"'));
assert.ok(!html.includes('src="./owner-auth-ui.js"'));
assert.ok(!html.includes('src="./supabase-config.js"'));
assert.ok(!html.includes('rel="manifest"'));
assert.ok(!html.includes("unsafe-inline"));
assert.ok(publisher.includes('process.env.IZAKHONO_ONE_PUBLISH_APPROVED !== "true"'));
assert.ok(publisher.includes("DRY RUN"));
assert.ok(publisher.includes("storage/v1/object/"));
assert.ok(publisher.includes("Command Centre"));

assert.ok(Buffer.byteLength(html, "utf8") < 1024 * 1024, "bundle must fit the existing owned public bucket limit");
console.log("IZAKHONO ONE standalone owner shell test: PASS");
