/**
 * Independent GitHub evidence verifier for THOR task completion.
 *
 * The injected GitHub adapter must use authenticated, repository-scoped
 * GitHub App access and paginate listPullRequestFiles to exhaustion. This
 * module verifies evidence; it does not create credentials or mutate GitHub.
 */
import { validateWorkerResult } from "./worker-contract.mjs";

export function createGitHubResultVerifier({ github }) {
  for (const method of ["getCommit", "getPullRequest", "listPullRequestFiles"]) {
    if (typeof github?.[method] !== "function") {
      throw new TypeError(`GitHub verifier adapter must implement ${method}()`);
    }
  }

  return async ({ task, result }) => {
    if (!task?.workerEnvelope) return false;
    const envelope = task.workerEnvelope;
    let validated;
    try { validated = validateWorkerResult(result, envelope); } catch { return false; }

    const url = new URL(validated.pullRequestUrl);
    const numberText = url.pathname.split("/").at(-1);
    const pullNumber = Number(numberText);
    if (!Number.isSafeInteger(pullNumber) || pullNumber < 1) return false;

    let commit;
    let pull;
    let files;
    try {
      [commit, pull, files] = await Promise.all([
        github.getCommit({ repository: envelope.repository, sha: validated.commitSha }),
        github.getPullRequest({ repository: envelope.repository, number: pullNumber }),
        github.listPullRequestFiles({ repository: envelope.repository, number: pullNumber }),
      ]);
    } catch {
      return false;
    }

    if (!commit || commit.sha?.toLowerCase() !== validated.commitSha) return false;
    if (!pull || pull.number !== pullNumber || pull.state !== "open" || pull.draft === true) return false;
    if (pull.head?.repo?.full_name !== envelope.repository
      || pull.base?.repo?.full_name !== envelope.repository
      || pull.head?.ref !== envelope.workRef
      || pull.base?.ref !== envelope.baseRef
      || pull.head?.sha?.toLowerCase() !== validated.commitSha) return false;
    if (!Array.isArray(files) || files.length !== validated.changedFiles.length) return false;

    const actual = files.map(file => file?.filename).sort();
    const expected = [...validated.changedFiles].sort();
    return actual.every((filename, index) => filename === expected[index]);
  };
}
