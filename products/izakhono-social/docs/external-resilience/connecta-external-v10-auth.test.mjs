import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const sourcePath = new URL("./connecta-external-v10.ts.txt", import.meta.url);
const source = readFileSync(sourcePath, "utf8");

assert.ok(source.includes('const COOKIE = "__Host-connecta_session";'), "must use the host-only session cookie name");
assert.ok(source.includes("HttpOnly; Secure; SameSite=Lax"), "session cookie must be HttpOnly, Secure and SameSite=Lax");
assert.ok(source.includes('const raw = bearer || parseCookies(req)[COOKIE];'), "server auth must accept the session cookie");
assert.ok(source.includes("credentials:'same-origin'"), "browser requests must send same-origin cookies");
assert.ok(!source.includes("sessionStorage"), "browser must not persist session tokens in sessionStorage");
assert.ok(!source.includes("d.sessionToken"), "browser must not consume session tokens from JSON");
assert.ok(source.includes('return json({ok:true,account},201,{"set-cookie":setSessionCookie(sessionToken)});'), "registration must set cookie without returning token");
assert.ok(source.includes('return json({ok:true,account:safeAccount},200,{"set-cookie":setSessionCookie(sessionToken)});'), "login must set cookie without returning token");
assert.ok(source.includes('{"set-cookie":clearSessionCookie()}'), "logout must clear the session cookie");

console.log("[PASS] CONNECTA v10 cookie-auth regression guard");
