/**
 * Continuously supervised THOR coding-worker service entrypoint.
 *
 * All secrets are read from the trusted host environment. The worker executes
 * one leased task at a time and polls again until stopped by SIGINT/SIGTERM.
 */
import { pathToFileURL } from "node:url";
import { createGitHubAppClientFromEnv } from "./github-app-client.mjs";
import { createGitHubAppTokenBroker } from "./github-app-token-broker.mjs";
import { createGitHubCheckoutProvider } from "./github-checkout-provider.mjs";
import { createGitHubHostAdapter } from "./github-host-adapter.mjs";
import { createOllamaCodeAgent } from "./ollama-code-agent.mjs";
import { createThorWorkerClient, runCodingWorkerOnce } from "./coding-worker.mjs";

function required(env, key) {
  const value = env[key];
  if (typeof value !== "string" || !value.trim()) throw new Error("Required THOR worker setting is missing: " + key);
  return value.trim();
}

function integerSetting(env, key, fallback, min, max) {
  const raw = env[key];
  const value = raw == null || raw === "" ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(key + " must be an integer between " + min + " and " + max);
  }
  return value;
}

function repositoryAllowList(env) {
  let repositories;
  try { repositories = JSON.parse(required(env, "THOR_GITHUB_REPOSITORIES")); } catch {
    throw new Error("THOR_GITHUB_REPOSITORIES must be a JSON array of owner/name repositories");
  }
  if (!Array.isArray(repositories) || repositories.length === 0 || repositories.length > 50
    || repositories.some(repository => typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository))) {
    throw new Error("THOR_GITHUB_REPOSITORIES must contain 1 to 50 valid owner/name entries");
  }
  return repositories;
}

export function createThorWorkerRuntime({ env = process.env, fetchImpl = fetch, spawnImpl } = {}) {
  const workerId = required(env, "THOR_WORKER_ID");
  const workerToken = required(env, "THOR_WORKER_TOKEN");
  const controlPlaneUrl = required(env, "THOR_CONTROL_PLANE_URL");
  const appEnv = {
    ...env,
    THOR_GITHUB_APP_PRIVATE_KEY: required(env, "THOR_GITHUB_APP_PRIVATE_KEY").replace(/\\n/g, "\n"),
  };
  const repositories = repositoryAllowList(env);
  const pollIntervalMs = integerSetting(env, "THOR_WORKER_POLL_MS", 5_000, 1_000, 60_000);
  const heartbeatIntervalMs = integerSetting(env, "THOR_WORKER_HEARTBEAT_MS", 20_000, 1_000, 300_000);
  const gitTimeoutMs = integerSetting(env, "THOR_GIT_TIMEOUT_MS", 120_000, 1_000, 900_000);
  const modelTimeoutMs = integerSetting(env, "THOR_MODEL_TIMEOUT_MS", 180_000, 1_000, 900_000);

  const modelEndpoint = env.IZAKHONO_LOCAL_MODEL_ENDPOINT || "http://127.0.0.1:11434/api/chat";
  const model = env.IZAKHONO_LOCAL_MODEL || "qwen2.5-coder:3b";
  const trustedHosts = typeof env.IZAKHONO_MODEL_TRUSTED_HOSTS === "string" && env.IZAKHONO_MODEL_TRUSTED_HOSTS.trim()
    ? env.IZAKHONO_MODEL_TRUSTED_HOSTS.split(",").map(host => host.trim()).filter(Boolean)
    : ["127.0.0.1", "localhost", "::1"];

  const appClient = createGitHubAppClientFromEnv(appEnv, { fetchImpl });
  const tokenBroker = createGitHubAppTokenBroker({ appClient, allowedRepositories: repositories });
  const controlPlane = createThorWorkerClient({ baseUrl: controlPlaneUrl, token: workerToken, fetchImpl });
  const checkoutProvider = createGitHubCheckoutProvider({ tokenBroker, spawnImpl, timeoutMs: gitTimeoutMs });
  const github = createGitHubHostAdapter({ tokenBroker, fetchImpl });
  const codeAgent = createOllamaCodeAgent({
    endpoint: modelEndpoint,
    model,
    trustedHosts,
    fetchImpl,
    timeoutMs: modelTimeoutMs,
  });

  return Object.freeze({
    workerId,
    pollIntervalMs,
    heartbeatIntervalMs,
    controlPlane,
    checkoutProvider,
    codeAgent,
    publisher: github.publisher,
  });
}

function delay(ms, signal) {
  return new Promise(resolve => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    }
    signal?.addEventListener("abort", done, { once: true });
  });
}

export async function runThorWorkerService({
  runtime,
  signal,
  logger = console,
  runOnce = runCodingWorkerOnce,
  sleep = delay,
} = {}) {
  if (!signal || typeof signal.aborted !== "boolean") throw new Error("A shutdown AbortSignal is required");
  if (!runtime?.controlPlane || !runtime?.checkoutProvider || !runtime?.codeAgent || !runtime?.publisher) {
    throw new Error("A configured THOR worker runtime is required");
  }
  let completedTasks = 0;
  let failedTasks = 0;
  while (!signal?.aborted) {
    try {
      const outcome = await runOnce({
        controlPlane: runtime.controlPlane,
        workerId: runtime.workerId,
        checkoutProvider: runtime.checkoutProvider,
        codeAgent: runtime.codeAgent,
        publisher: runtime.publisher,
        heartbeatIntervalMs: runtime.heartbeatIntervalMs,
      });
      if (!outcome.claimed) {
        await sleep(runtime.pollIntervalMs, signal);
        continue;
      }
      if (outcome.failed) {
        failedTasks += 1;
        logger.warn?.("THOR task failed", { workerId: runtime.workerId, taskId: outcome.task?.id, error: outcome.error });
      } else {
        completedTasks += 1;
        logger.info?.("THOR task completed", { workerId: runtime.workerId, taskId: outcome.task?.id });
      }
    } catch (error) {
      logger.error?.("THOR worker cycle failed", { workerId: runtime.workerId, error: String(error?.message ?? error).slice(0, 240) });
      await sleep(runtime.pollIntervalMs, signal);
    }
  }
  return { status: "stopped", completedTasks, failedTasks };
}

export async function startThorWorkerFromEnv({ env = process.env, logger = console } = {}) {
  const runtime = createThorWorkerRuntime({ env });
  const controller = new AbortController();
  const stop = () => controller.abort(new Error("Worker shutdown requested"));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    logger.info?.("THOR worker started", { workerId: runtime.workerId, model: env.IZAKHONO_LOCAL_MODEL || "qwen2.5-coder:3b" });
    return await runThorWorkerService({ runtime, signal: controller.signal, logger });
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startThorWorkerFromEnv().catch(error => {
    console.error("THOR worker could not start:", String(error?.message ?? error).slice(0, 300));
    process.exitCode = 1;
  });
}
