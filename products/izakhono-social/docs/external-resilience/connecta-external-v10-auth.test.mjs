import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const sourcePath = new URL("./connecta-external-v10.ts.txt", import.meta.url);
const source = readFileSync(sourcePath, "utf8");

assert.ok(source.includes('const COOKIE = "__Host-connecta_session";'), "must use the host-only session cookie name");
assert.ok(source.includes("HttpOnly; Secure; SameSite=Lax"), "session cookie must be HttpOnly, Secure and SameSite=Lax");
assert.ok(source.includes('const raw = bearer || parseCookies(req)[COOKIE];'), "server auth must accept the session cookie");
assert.ok(source.includes("credentials:'same-origin'"), "browser requests must send same-origin cookies");
assert.ok(source.includes("const base='/functions/v1/connecta-external'"), "browser API path must remain relative to the page origin so the host-only cookie is sent");
assert.ok(!source.includes("sessionStorage"), "browser must not persist session tokens in sessionStorage");
assert.ok(!source.includes("d.sessionToken"), "browser must not consume session tokens from JSON");
assert.ok(source.includes('return json({ok:true,account},201,{"set-cookie":setSessionCookie(sessionToken)});'), "registration must set cookie without returning token");
assert.ok(source.includes('return json({ok:true,account:safeAccount},200,{"set-cookie":setSessionCookie(sessionToken)});'), "login must set cookie without returning token");

const logoutBlock = source.match(/if \(action === "logout" && req\.method === "POST"\)[\s\S]*?\n  }\n  if \(action === "me"\)/)?.[0];
assert.ok(logoutBlock, "must retain a distinct POST logout handler");
assert.ok(logoutBlock.includes('revoked_at: new Date().toISOString()'), "logout must revoke the server-side session");
assert.ok(logoutBlock.includes('{"set-cookie":clearSessionCookie()}'), "logout must clear the HTTP-only session cookie");

assert.ok(source.includes('db.rpc("connecta_rate_limit_consume"'), "rate limiting must use the atomic database RPC");
assert.ok(!source.includes('.select("id", { count: "exact", head: true })'), "rate limiting must not use a racy count-then-insert sequence");
assert.ok(!source.includes('db.from("connecta_rate_events").insert({ bucket_key: bucket })'), "rate limiting inserts must be serialized by the database RPC");

console.log("[PASS] CONNECTA v10 cookie-auth and atomic-rate-limit regression guards");
