import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseJsonBody, verifyOwnerRequest } from "./auth.mjs";
import { generateCampaign } from "./generator.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);

function json(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    pragma: "no-cache",
    "x-content-type-options": "nosniff",
    vary: "Authorization"
  });
  res.end(JSON.stringify(body));
}

async function readRequestBody(req, maxBytes = 16384) {
  const declared = Number(req.headers["content-length"] || 0);
  if (declared > maxBytes) {
    for await (const _chunk of req) { /* drain without buffering */ }
    return { ok: false, status: 413, code: "payload_too_large" };
  }
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      tooLarge = true;
      chunks.length = 0;
    } else if (!tooLarge) {
      chunks.push(chunk);
    }
  }
  if (tooLarge) return { ok: false, status: 413, code: "payload_too_large" };
  return parseJsonBody(Buffer.concat(chunks).toString("utf8"), maxBytes);
}

export function createServer({ verifyOwner = verifyOwnerRequest } = {}) {
  return http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url || "/", "http://localhost").pathname;
      if (req.method === "GET" && pathname === "/api/health") {
        return json(res, 200, {
          ok: true,
          service: "izakhono-creator-studio",
          process: "healthy",
          dependencyCheck: "not_performed",
          version: "1.1.0"
        });
      }
      if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff"
        });
        return res.end(fs.readFileSync(path.join(root, "index.html")));
      }
      if (req.method === "GET" && (pathname === "/auth-config.js" || pathname === "/auth-ui.js")) {
        const file = path.join(root, pathname.slice(1));
        res.writeHead(200, {
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": "no-store",
          "x-content-type-options": "nosniff"
        });
        return res.end(fs.readFileSync(file));
      }
      if (pathname !== "/api/session" && pathname !== "/api/generate") {
        return json(res, 404, { ok: false, error: "not_found" });
      }
      if (req.method !== "POST") return json(res, 405, { ok: false, error: "method_not_allowed" });
      if (!String(req.headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
        return json(res, 415, { ok: false, error: "content_type_required" });
      }

      const parsed = await readRequestBody(req, pathname === "/api/session" ? 8192 : 16384);
      if (!parsed.ok) return json(res, parsed.status, { ok: false, error: parsed.code });

      const auth = await verifyOwner({
        authorization: req.headers.authorization || "",
        claimToken: pathname === "/api/session" ? parsed.value.claim_token || "" : ""
      });
      if (!auth.ok) return json(res, auth.status, { ok: false, error: auth.code });

      if (pathname === "/api/session") return json(res, 200, { ok: true, owner: auth.owner });
      const generated = generateCampaign(parsed.value);
      return json(res, generated.status, generated.body);
    } catch {
      return json(res, 500, { ok: false, error: "internal_error" });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createServer().listen(port, "0.0.0.0", () => {
    process.stdout.write("IZAKHONO Creator Studio listening on " + port + "\n");
  });
}
