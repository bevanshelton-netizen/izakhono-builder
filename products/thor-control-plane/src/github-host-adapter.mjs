/**
 * Host-side GitHub publisher and verification adapter for THOR.
 * All GitHub API writes occur outside the Docker sandbox.
 */
import { lstat, readFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { assertChangedPathsAllowed, validateWorkerEnvelope } from "./worker-contract.mjs";
import { createGitHubResultVerifier } from "./github-result-verifier.mjs";

const API = "https://api.github.com";
const VERSION = "2022-11-28";

function repositoryParts(repository) {
  const parts = repository.split("/");
  if (parts.length !== 2 || parts.some(part => !/^[A-Za-z0-9_.-]+$/.test(part))) throw new Error("Invalid GitHub repository identity");
  return parts;
}

function createGitHubRestClient(token, fetchImpl) {
  async function request(path, { method = "GET", body, signal } = {}) {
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
        signal,
      });
    } catch {
      throw new Error("GitHub API request failed before a response was received");
    }
    let payload;
    try { payload = await response.json(); } catch { payload = null; }
    if (!response.ok) {
      const error = new Error("GitHub API rejected THOR publication (HTTP " + response.status + ")");
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  async function getRef(repository, ref, signal) {
    const [owner, name] = repositoryParts(repository);
    try {
      return await request("/repos/" + owner + "/" + name + "/git/ref/heads/" + encodeURIComponent(ref), { signal });
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }

  async function listPullRequestFiles({ repository, number }) {
    const [owner, name] = repositoryParts(repository);
    const files = [];
    for (let page = 1; page <= 100; page += 1) {
      const batch = await request("/repos/" + owner + "/" + name + "/pulls/" + number + "/files?per_page=100&page=" + page);
      if (!Array.isArray(batch)) throw new Error("GitHub returned invalid pull request file evidence");
      files.push(...batch);
      if (batch.length < 100) return files;
    }
    throw new Error("Pull request file list exceeded the verifier pagination ceiling");
  }

  return Object.freeze({
    request,
    getRef,
    async getCommit({ repository, sha, signal }) {
      const [owner, name] = repositoryParts(repository);
      return request("/repos/" + owner + "/" + name + "/git/commits/" + encodeURIComponent(sha), { signal });
    },
    async getPullRequest({ repository, number }) {
      const [owner, name] = repositoryParts(repository);
      return request("/repos/" + owner + "/" + name + "/pulls/" + number);
    },
    listPullRequestFiles,
  });
}

function safeWorkspaceFile(workspacePath, changedPath) {
  const absolute = resolve(workspacePath, ...changedPath.split("/"));
  const rel = relative(resolve(workspacePath), absolute);
  if (!rel || rel.startsWith("..") || rel.split(sep).includes("..")) throw new Error("Changed file escaped the sandbox workspace");
  return absolute;
}

async function treeEntry(api, repository, workspacePath, changedPath, signal) {
  if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
  const absolute = safeWorkspaceFile(workspacePath, changedPath);
  let stat;
  try { stat = await lstat(absolute); } catch (error) {
    if (error.code === "ENOENT") return { path: changedPath, mode: "100644", type: "blob", sha: null };
    throw error;
  }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Publisher accepts regular files only");
  const bytes = await readFile(absolute);
  const [owner, name] = repositoryParts(repository);
  const blob = await api.request("/repos/" + owner + "/" + name + "/git/blobs", {
    method: "POST",
    body: { content: bytes.toString("base64"), encoding: "base64" },
    signal,
  });
  if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
  return {
    path: changedPath,
    mode: (stat.mode & 0o111) ? "100755" : "100644",
    type: "blob",
    sha: blob.sha,
  };
}

export function createGitHubHostAdapter({ tokenBroker, fetchImpl = fetch } = {}) {
  if (typeof tokenBroker?.withRepositoryToken !== "function") throw new TypeError("A host-side GitHub installation token broker is required");
  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required");

  async function withApi(repository, callback) {
    return tokenBroker.withRepositoryToken({
      repository,
      run: async ({ token, sandboxAccess }) => {
        if (typeof token !== "string" || sandboxAccess !== false) throw new Error("GitHub token broker did not return a host-only token");
        return callback(createGitHubRestClient(token, fetchImpl));
      },
    });
  }

  const publisher = Object.freeze({
    async publish({ task, workspacePath, changedFiles, signal } = {}) {
      const envelope = validateWorkerEnvelope(task?.workerEnvelope);
      if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
      if (typeof workspacePath !== "string" || !workspacePath) throw new Error("Sandbox workspace is required");
      assertChangedPathsAllowed(changedFiles, envelope);

      return withApi(envelope.repository, async api => {
        const [owner, repo] = repositoryParts(envelope.repository);
        const base = await api.getRef(envelope.repository, envelope.baseRef, signal);
        if (!base?.object?.sha) throw new Error("THOR base branch could not be resolved");
        if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
        const baseCommit = await api.getCommit({ repository: envelope.repository, sha: base.object.sha, signal });
        if (!baseCommit?.tree?.sha) throw new Error("THOR base commit tree could not be resolved");

        if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
        const existingWork = await api.getRef(envelope.repository, envelope.workRef, signal);
        const parentSha = existingWork?.object?.sha || base.object.sha;
        const entries = [];
        for (const path of changedFiles) {
          if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
          entries.push(await treeEntry(api, envelope.repository, workspacePath, path, signal));
        }

        const tree = await api.request("/repos/" + owner + "/" + repo + "/git/trees", {
          method: "POST",
          body: { base_tree: baseCommit.tree.sha, tree: entries },
          signal,
        });
        if (!tree?.sha) throw new Error("GitHub did not create the THOR commit tree");

        if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
        const safeTitle = String(task.title || task.id).replace(/[\r\n]+/g, " ").slice(0, 120);
        const commit = await api.request("/repos/" + owner + "/" + repo + "/git/commits", {
          method: "POST",
          body: { message: "THOR " + task.id + ": " + safeTitle, tree: tree.sha, parents: [parentSha] },
          signal,
        });
        if (!commit?.sha) throw new Error("GitHub did not create the THOR commit");

        if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
        if (existingWork) {
          await api.request("/repos/" + owner + "/" + repo + "/git/refs/heads/" + encodeURIComponent(envelope.workRef), {
            method: "PATCH",
            body: { sha: commit.sha, force: false },
            signal,
          });
        } else {
          await api.request("/repos/" + owner + "/" + repo + "/git/refs", {
            method: "POST",
            body: { ref: "refs/heads/" + envelope.workRef, sha: commit.sha },
            signal,
          });
        }

        if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
        const search = new URLSearchParams({
          head: owner + ":" + envelope.workRef,
          base: envelope.baseRef,
          state: "open",
          per_page: "100",
        });
        const openPulls = await api.request("/repos/" + owner + "/" + repo + "/pulls?" + search, { signal });
        let pull = Array.isArray(openPulls)
          ? openPulls.find(item => item.head?.ref === envelope.workRef && item.base?.ref === envelope.baseRef)
          : null;
        if (!pull) {
          if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
          pull = await api.request("/repos/" + owner + "/" + repo + "/pulls", {
            method: "POST",
            body: {
              title: safeTitle,
              head: envelope.workRef,
              base: envelope.baseRef,
              draft: false,
              body: [
                "Automated work item: " + task.id,
                "",
                "Generated by the IZAKHONO THOR coding worker.",
                "All changes are limited to the task envelope and require human review before merge.",
                "",
                "Approved commands and results are attached to the THOR task evidence.",
              ].join("\n"),
            },
            signal,
          });
        }
        if (signal?.aborted) throw new Error("Publication aborted after worker lease loss");
        if (!pull?.html_url || pull.head?.sha?.toLowerCase() !== commit.sha.toLowerCase()) {
          throw new Error("GitHub pull request does not point to the exact THOR commit");
        }
        return {
          commitSha: commit.sha,
          workRef: envelope.workRef,
          pullRequestUrl: pull.html_url,
          changedFiles: [...changedFiles],
        };
      });
    },
  });

  const verify = async ({ task, result }) => {
    const repository = task?.workerEnvelope?.repository;
    if (!repository) return false;
    return withApi(repository, api => createGitHubResultVerifier({ github: api })({ task, result }));
  };

  return Object.freeze({ publisher, verify });
}
