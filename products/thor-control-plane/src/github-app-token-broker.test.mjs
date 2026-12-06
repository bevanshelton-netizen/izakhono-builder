import assert from "node:assert/strict";
import test from "node:test";
import { createGitHubAppTokenBroker } from "./github-app-token-broker.mjs";

test("GitHub token broker requests a single repository and minimum publication permissions", async () => {
  let requested;
  const broker = createGitHubAppTokenBroker({
    allowedRepositories: ["bevanshelton-netizen/izakhono-builder"],
    appClient: {
      async getInstallationId({ owner }) { assert.equal(owner, "bevanshelton-netizen"); return 123; },
      async createInstallationAccessToken(input) {
        requested = input;
        return { token: "x".repeat(32), expires_at: new Date(Date.now() + 60_000).toISOString() };
      },
    },
  });
  const output = await broker.withRepositoryToken({
    repository: "bevanshelton-netizen/izakhono-builder",
    async run(context) {
      assert.equal(context.token, "x".repeat(32));
      assert.equal(context.sandboxAccess, false);
      assert.equal(context.branchScoped, false);
      return "published";
    },
  });
  assert.equal(output, "published");
  assert.deepEqual(requested, {
    installationId: 123,
    repositories: ["izakhono-builder"],
    permissions: { contents: "write", pull_requests: "write", metadata: "read" },
  });
});

test("GitHub token broker rejects repositories outside its allow-list", async () => {
  const broker = createGitHubAppTokenBroker({
    allowedRepositories: ["bevanshelton-netizen/izakhono-builder"],
    appClient: {
      async getInstallationId() { assert.fail("must reject before app lookup"); },
      async createInstallationAccessToken() { assert.fail("must reject before token issue"); },
    },
  });
  await assert.rejects(
    broker.withRepositoryToken({ repository: "someone-else/private", run: async () => {} }),
    error => error.code === "REPOSITORY_NOT_ALLOWED",
  );
});

test("GitHub token broker rejects malformed and expired installation tokens", async () => {
  const broker = createGitHubAppTokenBroker({
    allowedRepositories: ["bevanshelton-netizen/izakhono-builder"],
    appClient: {
      async getInstallationId() { return 123; },
      async createInstallationAccessToken() { return { token: "x".repeat(32), expires_at: "2000-01-01T00:00:00.000Z" }; },
    },
  });
  await assert.rejects(
    broker.withRepositoryToken({ repository: "bevanshelton-netizen/izakhono-builder", run: async () => {} }),
    error => error.code === "INVALID_INSTALLATION_TOKEN",
  );
});

test("GitHub token broker requires an explicit allow-list and host callback", async () => {
  assert.throws(() => createGitHubAppTokenBroker({
    appClient: { getInstallationId() {}, createInstallationAccessToken() {} },
  }), error => error.code === "INVALID_REPOSITORY_ALLOWLIST");
  const broker = createGitHubAppTokenBroker({
    allowedRepositories: ["bevanshelton-netizen/izakhono-builder"],
    appClient: { async getInstallationId() { return 123; }, async createInstallationAccessToken() {
      return { token: "x".repeat(32), expires_at: new Date(Date.now() + 60_000).toISOString() };
    } },
  });
  await assert.rejects(
    broker.withRepositoryToken({ repository: "bevanshelton-netizen/izakhono-builder" }),
    error => error.code === "CALLBACK_REQUIRED",
  );
});


test("GitHub token broker issues read-only contents access for checkout adapters", async () => {
  let requested;
  const broker = createGitHubAppTokenBroker({
    allowedRepositories: ["bevanshelton-netizen/izakhono-builder"],
    appClient: {
      async getInstallationId() { return 123; },
      async createInstallationAccessToken(input) {
        requested = input;
        return { token: "r".repeat(32), expires_at: new Date(Date.now() + 60_000).toISOString() };
      },
    },
  });
  const output = await broker.withRepositoryToken({
    repository: "bevanshelton-netizen/izakhono-builder",
    access: "read",
    async run(context) {
      assert.deepEqual(context.permissions, { contents: "read", metadata: "read" });
      return context.sandboxAccess;
    },
  });
  assert.equal(output, false);
  assert.deepEqual(requested.permissions, { contents: "read", metadata: "read" });
});
