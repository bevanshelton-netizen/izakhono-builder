/**
 * Cloudflare-compatible GitHub App result verifier.
 *
 * Uses WebCrypto RSASSA-PKCS1-v1_5 to sign short-lived App JWTs, then obtains a
 * read-only installation token for the task's registered repository. It
 * independently checks commit, PR head/base and the fully paginated file list.
 */
import { validateWorkerResult } from "./worker-contract.mjs";
import { createGitHubResultVerifier } from "./github-result-verifier.mjs";

const API = "https://api.github.com";
const VERSION = "2022-11-28";

function concatBytes(...arrays) {
  const length = arrays.reduce((sum, array) => sum + array.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const array of arrays) { result.set(array, offset); offset += array.length; }
  return result;
}

function derLength(length) {
  if (length < 128) return new Uint8Array([length]);
  const bytes = [];
  let remaining = length;
  while (remaining > 0) { bytes.unshift(remaining & 255); remaining >>>= 8; }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function der(tag, content) {
  return concatBytes(new Uint8Array([tag]), derLength(content.length), content);
}

function pemBytes(pem) {
  const match = String(pem).match(/-----BEGIN (RSA )?PRIVATE KEY-----([\s\S]+?)-----END (?:RSA )?PRIVATE KEY-----/);
  if (!match) throw new Error("Unsupported GitHub App private key PEM");
  const binary = atob(match[2].replace(/\s/g, ""));
  const keyBytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  if (!match[1]) return keyBytes; // PKCS#8 PRIVATE KEY
  // Wrap PKCS#1 RSA PRIVATE KEY in the PKCS#8 PrivateKeyInfo structure.
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  const algorithm = new Uint8Array([
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86,
    0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
  ]);
  return der(0x30, concatBytes(version, algorithm, der(0x04, keyBytes)));
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function importAppKey(pem) {
  const bytes = pemBytes(pem);
  return crypto.subtle.importKey(
    "pkcs8",
    bytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

async function createAppJwt(appId, key, clock) {
  const issuedAt = Math.floor(clock() / 1000) - 60;
  const header = base64url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = base64url(new TextEncoder().encode(JSON.stringify({ iat: issuedAt, exp: issuedAt + 600, iss: appId })));
  const unsigned = header + "." + payload;
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  return unsigned + "." + base64url(new Uint8Array(signature));
}

async function requestJson(fetchImpl, path, token, method = "GET", body) {
  let response;
  try {
    response = await fetchImpl(API + path, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        authorization: "Bearer " + token,
        "x-github-api-version": VERSION,
        "content-type": "application/json",
        "cache-control": "no-store",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
    });
  } catch {
    throw new Error("GitHub verification request failed before a response was received");
  }
  let payload;
  try { payload = await response.json(); } catch { payload = null; }
  if (!response.ok) throw new Error("GitHub verification request failed (HTTP " + response.status + ")");
  return payload;
}

function policies(env) {
  try {
    const parsed = JSON.parse(env.THOR_PROJECT_POLICIES || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function createGitHubWorkerVerifier({ fetchImpl = fetch, clock = () => Date.now() } = {}) {
  async function configuration(env) {
    const appId = String(env?.THOR_GITHUB_APP_ID || "").trim();
    const privateKey = typeof env?.THOR_GITHUB_APP_PRIVATE_KEY === "string"
      ? env.THOR_GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, "\n") : "";
    if (!/^[0-9]{1,20}$/.test(appId) || !privateKey.includes("PRIVATE KEY")) return null;
    try {
      const key = await importAppKey(privateKey);
      const projectPolicies = policies(env);
      if (!Object.values(projectPolicies).some(policy => typeof policy?.repository === "string")) return null;
      return { appId, key, projectPolicies };
    } catch {
      return null;
    }
  }

  async function withRepositoryApi({ env, repository, callback }) {
    const config = await configuration(env);
    if (!config) throw new Error("GitHub App verifier is not configured");
    const policyMatch = Object.values(config.projectPolicies).some(policy => policy?.repository === repository);
    if (!policyMatch) throw new Error("Repository is not registered in THOR project policies");

    const [owner, name] = repository.split("/");
    if (!owner || !name) throw new Error("Invalid task repository");
    const appJwt = await createAppJwt(config.appId, config.key, clock);
    const installation = await requestJson(fetchImpl, "/repos/" + owner + "/" + name + "/installation", appJwt);
    if (!Number.isSafeInteger(installation?.id) || installation.account?.login?.toLowerCase() !== owner.toLowerCase()) {
      throw new Error("GitHub App installation not found for task repository");
    }
    const issued = await requestJson(
      fetchImpl,
      "/app/installations/" + installation.id + "/access_tokens",
      appJwt,
      "POST",
      { repositories: [name], permissions: { contents: "read", pull_requests: "read", metadata: "read" } },
    );
    if (typeof issued?.token !== "string" || !issued.token || !Number.isFinite(Date.parse(issued.expires_at)) || Date.parse(issued.expires_at) <= clock()) {
      throw new Error("GitHub App did not issue a valid read-only verifier token");
    }

    const installationToken = issued.token;
    const api = Object.freeze({
      async getCommit({ repository: target, sha }) {
        const [targetOwner, targetName] = target.split("/");
        return requestJson(fetchImpl, "/repos/" + targetOwner + "/" + targetName + "/git/commits/" + encodeURIComponent(sha), installationToken);
      },
      async getPullRequest({ repository: target, number }) {
        const [targetOwner, targetName] = target.split("/");
        return requestJson(fetchImpl, "/repos/" + targetOwner + "/" + targetName + "/pulls/" + number, installationToken);
      },
      async listPullRequestFiles({ repository: target, number }) {
        const [targetOwner, targetName] = target.split("/");
        const files = [];
        for (let page = 1; page <= 100; page += 1) {
          const batch = await requestJson(fetchImpl, "/repos/" + targetOwner + "/" + targetName + "/pulls/" + number + "/files?per_page=100&page=" + page, installationToken);
          if (!Array.isArray(batch)) throw new Error("Invalid GitHub pull request file evidence");
          files.push(...batch);
          if (batch.length < 100) return files;
        }
        throw new Error("GitHub pull request file list exceeded verifier pagination ceiling");
      },
    });
    return callback(api);
  }

  return Object.freeze({
    async isConfigured(env) {
      return Boolean(await configuration(env));
    },
    async verify({ task, result, env }) {
      const repository = task?.workerEnvelope?.repository;
      if (typeof repository !== "string") return false;
      try {
        const validated = validateWorkerResult(result, task.workerEnvelope);
        return await withRepositoryApi({
          env,
          repository,
          callback: api => createGitHubResultVerifier({ github: api })({ task, result: validated }),
        });
      } catch {
        return false;
      }
    },
  });
}
