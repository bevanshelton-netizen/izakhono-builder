/**
 * Short-lived GitHub App installation-token broker for THOR host adapters.
 *
 * Tokens are restricted to one allow-listed repository and the minimum API
 * permissions required to publish a reviewable branch/PR. They are handed only
 * to a host-side callback; never pass them to the model or Docker sandbox.
 * GitHub App installation tokens are repository-scoped, not branch-scoped.
 * The publisher must enforce the exact workRef and changed-file allow-list.
 */
const REPOSITORY = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export class GitHubTokenBrokerError extends Error {
  constructor(message, code = "TOKEN_BROKER_ERROR") {
    super(message);
    this.name = "GitHubTokenBrokerError";
    this.code = code;
  }
}

export function createGitHubAppTokenBroker({ appClient, allowedRepositories = [] } = {}) {
  if (typeof appClient?.getInstallationId !== "function"
    || typeof appClient?.createInstallationAccessToken !== "function") {
    throw new GitHubTokenBrokerError("A GitHub App client adapter is required", "INVALID_APP_CLIENT");
  }
  if (!Array.isArray(allowedRepositories) || allowedRepositories.length === 0
    || allowedRepositories.some(repo => typeof repo !== "string" || !REPOSITORY.test(repo))) {
    throw new GitHubTokenBrokerError("An explicit repository allow-list is required", "INVALID_REPOSITORY_ALLOWLIST");
  }
  const allow = new Set(allowedRepositories.map(repo => repo.toLowerCase()));

  return Object.freeze({
    async withRepositoryToken({ repository, run, access = "publish" } = {}) {
      if (typeof repository !== "string" || !REPOSITORY.test(repository)
        || !allow.has(repository.toLowerCase())) {
        throw new GitHubTokenBrokerError("Repository is not approved for THOR publication", "REPOSITORY_NOT_ALLOWED");
      }
      if (typeof run !== "function") {
        throw new GitHubTokenBrokerError("A host-side token callback is required", "CALLBACK_REQUIRED");
      }

      if (access !== "read" && access !== "publish") {
        throw new GitHubTokenBrokerError("Token access must be read or publish", "INVALID_TOKEN_ACCESS");
      }
      const permissions = access === "read"
        ? { contents: "read", metadata: "read" }
        : { contents: "write", pull_requests: "write", metadata: "read" };
      const [owner, repoName] = repository.split("/");
      const installationId = await appClient.getInstallationId({ owner, repository });
      if (!Number.isSafeInteger(installationId) || installationId < 1) {
        throw new GitHubTokenBrokerError("GitHub App installation was not found", "INSTALLATION_NOT_FOUND");
      }
      const issued = await appClient.createInstallationAccessToken({
        installationId,
        repositories: [repoName],
        permissions,
      });
      if (!issued || typeof issued.token !== "string" || issued.token.length < 20
        || typeof issued.expires_at !== "string" || !Number.isFinite(Date.parse(issued.expires_at))
        || Date.parse(issued.expires_at) <= Date.now()) {
        throw new GitHubTokenBrokerError("GitHub App returned an invalid or expired installation token", "INVALID_INSTALLATION_TOKEN");
      }

      // The token exists only in this host-side callback scope and is never
      // returned as a broker result or included in task/sandbox data.
      return run(Object.freeze({
        token: issued.token,
        expiresAt: issued.expires_at,
        repository,
        permissions: Object.freeze({ ...permissions }),
        sandboxAccess: false,
        branchScoped: false,
      }));
    },
  });
}
