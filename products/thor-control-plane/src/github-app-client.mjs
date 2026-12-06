/**
 * Minimal GitHub App authentication client for THOR.
 *
 * The App private key stays in the trusted worker host process. This adapter
 * signs short-lived RS256 App JWTs and exchanges them for repository-scoped
 * installation tokens; it never writes credentials to disk or task records.
 */
import { createPrivateKey, sign as cryptoSign } from "node:crypto";

const API = "https://api.github.com";
const VERSION = "2022-11-28";

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

function makeJwt(appId, privateKey, now = Date.now()) {
  const issuedAt = Math.floor(now / 1000) - 60;
  const expiresAt = issuedAt + 600;
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({ iat: issuedAt, exp: expiresAt, iss: appId }));
  const unsigned = header + "." + payload;
  const signature = cryptoSign("RSA-SHA256", Buffer.from(unsigned), privateKey).toString("base64url");
  return unsigned + "." + signature;
}

export class GitHubAppClientError extends Error {
  constructor(message, code = "GITHUB_APP_CLIENT_ERROR") {
    super(message);
    this.name = "GitHubAppClientError";
    this.code = code;
  }
}

export function createGitHubAppClient({
  appId,
  privateKey,
  fetchImpl = fetch,
  clock = () => Date.now(),
} = {}) {
  const normalizedAppId = String(appId ?? "").trim();
  if (!/^[0-9]{1,20}$/.test(normalizedAppId)) {
    throw new GitHubAppClientError("A numeric GitHub App ID is required", "INVALID_APP_ID");
  }
  if (typeof privateKey !== "string" || !privateKey.includes("PRIVATE KEY")) {
    throw new GitHubAppClientError("A GitHub App private key is required", "INVALID_APP_PRIVATE_KEY");
  }
  if (typeof fetchImpl !== "function") throw new GitHubAppClientError("A fetch implementation is required", "INVALID_FETCH");
  let key;
  try { key = createPrivateKey(privateKey); } catch {
    throw new GitHubAppClientError("GitHub App private key could not be parsed", "INVALID_APP_PRIVATE_KEY");
  }
  if (key.asymmetricKeyType !== "rsa") {
    throw new GitHubAppClientError("GitHub App private key must be RSA", "INVALID_APP_PRIVATE_KEY");
  }

  async function request(path, { method = "GET", body, jwt } = {}) {
    let response;
    try {
      response = await fetchImpl(API + path, {
        method,
        headers: {
          accept: "application/vnd.github+json",
          authorization: "Bearer " + jwt,
          "x-github-api-version": VERSION,
          "content-type": "application/json",
          "cache-control": "no-store",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
      });
    } catch {
      throw new GitHubAppClientError("GitHub App API request failed before a response was received", "GITHUB_APP_API_UNAVAILABLE");
    }
    let payload;
    try { payload = await response.json(); } catch { payload = null; }
    if (!response.ok) {
      throw new GitHubAppClientError("GitHub App API rejected an authentication request (HTTP " + response.status + ")", "GITHUB_APP_API_REJECTED");
    }
    return payload;
  }

  function appJwt() {
    try { return makeJwt(normalizedAppId, key, clock()); } catch {
      throw new GitHubAppClientError("GitHub App JWT signing failed", "GITHUB_APP_JWT_FAILED");
    }
  }

  return Object.freeze({
    async getInstallationId({ owner, repository }) {
      if (typeof owner !== "string" || !/^[A-Za-z0-9_.-]+$/.test(owner)
        || typeof repository !== "string" || repository.split("/")[0]?.toLowerCase() !== owner.toLowerCase()) {
        throw new GitHubAppClientError("Installation lookup requires the exact repository owner", "INVALID_REPOSITORY");
      }
      const [, name] = repository.split("/");
      const installation = await request("/repos/" + owner + "/" + name + "/installation", { jwt: appJwt() });
      if (!Number.isSafeInteger(installation?.id) || installation.id < 1
        || installation.account?.login?.toLowerCase() !== owner.toLowerCase()) {
        throw new GitHubAppClientError("GitHub App is not installed for the requested repository owner", "INSTALLATION_NOT_FOUND");
      }
      return installation.id;
    },

    async createInstallationAccessToken({ installationId, repositories, permissions }) {
      if (!Number.isSafeInteger(installationId) || installationId < 1
        || !Array.isArray(repositories) || repositories.length !== 1
        || typeof repositories[0] !== "string" || !/^[A-Za-z0-9_.-]+$/.test(repositories[0])
        || !permissions || typeof permissions !== "object" || Array.isArray(permissions)) {
        throw new GitHubAppClientError("Installation token request must be limited to one repository", "INVALID_TOKEN_REQUEST");
      }
      return request("/app/installations/" + installationId + "/access_tokens", {
        method: "POST",
        jwt: appJwt(),
        body: { repositories, permissions },
      });
    },
  });
}

export function createGitHubAppClientFromEnv(env = process.env, options = {}) {
  return createGitHubAppClient({
    appId: env.THOR_GITHUB_APP_ID,
    privateKey: env.THOR_GITHUB_APP_PRIVATE_KEY,
    ...options,
  });
}
