/**
 * THOR coding worker — joins durable task claims to isolated execution.
 *
 * Repository checkout and publication are injected host-side adapters. The
 * sandbox receives only a disposable source tree and a validated envelope;
 * repository credentials must never be passed to sandboxRunner.
 */
import { runDockerSandbox } from "./sandbox.mjs";
import { validateWorkerEnvelope } from "./worker-contract.mjs";

export class ThorWorkerClientError extends Error {
  constructor(message, status = 500, code = "WORKER_API_ERROR") {
    super(message);
    this.name = "ThorWorkerClientError";
    this.status = status;
    this.code = code;
  }
}

export function createThorWorkerClient({ baseUrl, token, fetchImpl = fetch }) {
  if (typeof baseUrl !== "string" || !/^https:\/\//.test(baseUrl)) {
    throw new ThorWorkerClientError("THOR API baseUrl must use HTTPS", 400, "INVALID_API_URL");
  }
  if (typeof token !== "string" || token.length < 16 || token.length > 512) {
    throw new ThorWorkerClientError("A valid worker token is required", 400, "INVALID_WORKER_TOKEN");
  }
  if (typeof fetchImpl !== "function") {
    throw new ThorWorkerClientError("A fetch implementation is required", 400, "INVALID_FETCH");
  }

  const base = baseUrl.replace(/\/+$/, "");
  async function request(path, body) {
    let response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "cache-control": "no-store",
        },
        body: JSON.stringify(body),
        redirect: "error",
      });
    } catch {
      throw new ThorWorkerClientError("THOR API request failed before a response was received", 502, "WORKER_API_UNREACHABLE");
    }
    let payload;
    try { payload = await response.json(); } catch { payload = null; }
    if (!response.ok) {
      const code = payload?.error?.code || "WORKER_API_ERROR";
      const message = typeof payload?.error?.message === "string"
        ? payload.error.message.slice(0, 240) : "THOR API rejected the worker request";
      throw new ThorWorkerClientError(message, response.status, code);
    }
    return payload;
  }

  return Object.freeze({
    claim: async workerId => request("/v1/workers/claim", { workerId }),
    heartbeat: async (taskId, workerId) => request(`/v1/tasks/${encodeURIComponent(taskId)}/heartbeat`, { workerId }),
    complete: async (taskId, workerId, result) => request(`/v1/tasks/${encodeURIComponent(taskId)}/complete`, { workerId, result }),
    fail: async (taskId, workerId, error) => request(`/v1/tasks/${encodeURIComponent(taskId)}/fail`, {
      workerId,
      error: String(error?.message ?? error).slice(0, 2000),
    }),
  });
}

/**
 * Execute at most one task. checkoutProvider.prepare(task) must create a
 * disposable host-side checkout and return { sourcePath, cleanup }.
 * publisher.publish({ task, workspacePath, changedFiles, artifactDigest,
 * tests, signal }) must create a scoped branch/commit/PR and return
 * { commitSha, workRef, pullRequestUrl, changedFiles }.
 */
export async function runCodingWorkerOnce({
  controlPlane,
  workerId,
  checkoutProvider,
  codeAgent,
  publisher,
  sandboxRunner = runDockerSandbox,
  heartbeatIntervalMs = 20_000,
} = {}) {
  if (!controlPlane || !["claim", "heartbeat", "complete", "fail"].every(key => typeof controlPlane[key] === "function")) {
    throw new Error("A complete THOR control-plane client is required");
  }
  if (typeof workerId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(workerId)) {
    throw new Error("A valid workerId is required");
  }
  if (typeof checkoutProvider?.prepare !== "function" || typeof codeAgent?.generate !== "function" || typeof publisher?.publish !== "function") {
    throw new Error("Host-side checkout, local code-agent and publication adapters are required");
  }
  if (!Number.isInteger(heartbeatIntervalMs) || heartbeatIntervalMs < 250 || heartbeatIntervalMs > 300_000) {
    throw new Error("heartbeatIntervalMs must be between 250 and 300000");
  }

  const claim = await controlPlane.claim(workerId);
  if (!claim?.claimed || !claim.task) return { claimed: false };
  const task = claim.task;
  let envelope;
  try {
    envelope = validateWorkerEnvelope(task.workerEnvelope);
    if (task.id !== envelope.taskId || task.projectId !== envelope.projectId || task.workerId !== workerId) {
      throw new Error("Claimed task identity does not match its worker envelope or worker");
    }
  } catch (error) {
    try {
      const failed = await controlPlane.fail(task.id, workerId, error);
      return { claimed: true, failed: true, task: failed.task ?? failed, error: String(error?.message ?? error) };
    } catch (failureError) {
      return { claimed: true, failed: true, leaseLostOrUnreported: true, error: String(failureError?.message ?? error?.message ?? error) };
    }
  }

  const abortController = new AbortController();
  let heartbeatFailure = null;
  let heartbeatInFlight = Promise.resolve();
  let heartbeatBusy = false;
  let checkout = null;
  let sandboxResult = null;
  const heartbeatTimer = setInterval(() => {
    if (heartbeatBusy || heartbeatFailure) return;
    heartbeatBusy = true;
    heartbeatInFlight = controlPlane.heartbeat(task.id, workerId)
      .then(result => {
        if (result?.heartbeat !== "renewed" && result?.renewed !== true) {
          throw new Error("THOR did not confirm lease renewal");
        }
      })
      .catch(error => {
        heartbeatFailure = error;
        abortController.abort(error);
      })
      .finally(() => { heartbeatBusy = false; });
  }, heartbeatIntervalMs);

  try {
    checkout = await checkoutProvider.prepare(task, { signal: abortController.signal });
    if (!checkout || typeof checkout.sourcePath !== "string" || !checkout.sourcePath) {
      throw new Error("Checkout adapter did not provide a sourcePath");
    }
    if (heartbeatFailure) throw heartbeatFailure;

    sandboxResult = await sandboxRunner({
      sourcePath: checkout.sourcePath,
      workerEnvelope: envelope,
      signal: abortController.signal,
      prepareWorkspace: ({ workspacePath, workerEnvelope, signal }) => codeAgent.generate({
        task,
        envelope: workerEnvelope,
        workspacePath,
        signal,
      }),
    });
    await heartbeatInFlight;
    if (heartbeatFailure) throw heartbeatFailure;
    if (!sandboxResult?.success) throw new Error("Sandbox commands did not all pass");
    if (sandboxResult.changedFiles?.length > envelope.limits.maxChangedFiles) {
      throw new Error("Sandbox changed-file limit was exceeded");
    }

    const published = await publisher.publish({
      task,
      workspacePath: sandboxResult.workspacePath,
      changedFiles: sandboxResult.changedFiles,
      artifactDigest: sandboxResult.artifactDigest,
      tests: sandboxResult.tests,
      signal: abortController.signal,
    });
    await heartbeatInFlight;
    if (heartbeatFailure) throw heartbeatFailure;

    if (!published || published.workRef !== envelope.workRef
      || JSON.stringify([...published.changedFiles].sort()) !== JSON.stringify([...sandboxResult.changedFiles].sort())) {
      throw new Error("Publisher evidence does not match the sandbox output and scoped branch");
    }

    const result = {
      commitSha: published.commitSha,
      workRef: published.workRef,
      artifactDigest: sandboxResult.artifactDigest,
      pullRequestUrl: published.pullRequestUrl,
      changedFiles: sandboxResult.changedFiles,
      tests: sandboxResult.tests,
    };
    clearInterval(heartbeatTimer);
    await heartbeatInFlight;
    if (heartbeatFailure) throw heartbeatFailure;
    const completed = await controlPlane.complete(task.id, workerId, result);
    return { claimed: true, task: completed.task ?? completed, result };
  } catch (error) {
    if (!heartbeatFailure) {
      try {
        await heartbeatInFlight;
        if (!heartbeatFailure) {
          const failed = await controlPlane.fail(task.id, workerId, error);
          return { claimed: true, failed: true, task: failed.task ?? failed, error: String(error?.message ?? error) };
        }
      } catch (failureError) {
        return { claimed: true, failed: true, leaseLostOrUnreported: true, error: String(failureError?.message ?? failureError) };
      }
    }
    return { claimed: true, failed: true, leaseLostOrUnreported: true, error: String(heartbeatFailure?.message ?? error?.message ?? error) };
  } finally {
    clearInterval(heartbeatTimer);
    await heartbeatInFlight;
    try { await sandboxResult?.cleanup?.(); } catch {}
    try { await checkout?.cleanup?.(); } catch {}
  }
}
