/**
 * Host-side, read-only GitHub checkout provider for THOR.
 *
 * The installation token is supplied to the git process through a temporary
 * askpass environment, never embedded in the remote URL or command arguments.
 * Checkout hooks, global/system Git configuration and LFS smudge are disabled.
 * The resulting checkout is copied into a credential-free sandbox by sandbox.mjs.
 */
import { spawn } from "node:child_process";
import { chmod, lstat, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateWorkerEnvelope } from "./worker-contract.mjs";

const SHA = /^[a-f0-9]{40}$/i;

function runGit(args, {
  gitBinary,
  spawnImpl,
  cwd,
  env,
  signal,
  timeoutMs,
  maxOutputBytes = 16_000,
}) {
  return new Promise((resolvePromise, rejectPromise) => {
    let child;
    let settled = false;
    let output = "";
    let outputBytes = 0;
    let timer;
    const onAbort = () => finishError(new Error("Git checkout aborted after worker lease loss"));
    const finishError = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      try { child?.kill("SIGKILL"); } catch {}
      rejectPromise(error);
    };
    try {
      child = spawnImpl(gitBinary, args, {
        cwd,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      rejectPromise(new Error("Git checkout process could not be started"));
      return;
    }
    timer = setTimeout(() => finishError(new Error("Git checkout command timed out")), timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();

    const collect = chunk => {
      if (settled) return;
      outputBytes += chunk.length;
      if (outputBytes > maxOutputBytes) {
        finishError(new Error("Git checkout output limit exceeded"));
        return;
      }
      output += chunk.toString("utf8");
    };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    child.on("error", () => finishError(new Error("Git checkout runtime is unavailable")));
    child.on("close", (code, terminationSignal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (code !== 0) {
        const error = new Error("Git checkout command failed: " + output.slice(-2000));
        error.exitCode = Number.isInteger(code) ? code : 1;
        error.signal = terminationSignal || null;
        rejectPromise(error);
      } else {
        resolvePromise(output.trim());
      }
    });
  });
}

export function createGitHubCheckoutProvider({
  tokenBroker,
  gitBinary = "git",
  spawnImpl = spawn,
  timeoutMs = 120_000,
} = {}) {
  if (typeof tokenBroker?.withRepositoryToken !== "function") {
    throw new TypeError("A host-side GitHub token broker is required");
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 900_000) {
    throw new TypeError("Git checkout timeout must be between 1000 and 900000 ms");
  }

  return Object.freeze({
    async prepare(task, { signal } = {}) {
      const envelope = validateWorkerEnvelope(task?.workerEnvelope);
      if (task?.id !== envelope.taskId || task?.projectId !== envelope.projectId) {
        throw new Error("Checkout task identity does not match its worker envelope");
      }
      if (signal?.aborted) throw new Error("Git checkout aborted before start");

      const tempRoot = await mkdtemp(join(tmpdir(), "thor-checkout-"));
      const checkoutPath = join(tempRoot, "repository");
      const askpassPath = join(tempRoot, "askpass.sh");
      const emptyConfig = join(tempRoot, "empty.gitconfig");
      const hooksPath = join(tempRoot, "empty-hooks");
      try {
        await mkdir(hooksPath, { mode: 0o700 });
        await writeFile(emptyConfig, "", { mode: 0o600 });
        await writeFile(askpassPath, [
          "#!/bin/sh",
          'case "$1" in',
          "  *Username*) printf '%s\\n' 'x-access-token' ;;",
          '  *Password*) printf \'%s\\n\' "$THOR_GIT_TOKEN" ;;',
          "  *) exit 1 ;;",
          "esac",
          "",
        ].join("\n"), { mode: 0o700 });
        await chmod(askpassPath, 0o700);

        const [owner, name] = envelope.repository.split("/");
        const remote = "https://github.com/" + owner + "/" + name + ".git";
        const baseEnv = {
          PATH: process.env.PATH || "/usr/bin:/bin",
          HOME: tempRoot,
          GIT_TERMINAL_PROMPT: "0",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: emptyConfig,
          GIT_CONFIG_COUNT: "1",
          GIT_CONFIG_KEY_0: "core.hooksPath",
          GIT_CONFIG_VALUE_0: hooksPath,
          GIT_LFS_SKIP_SMUDGE: "1",
        };

        await tokenBroker.withRepositoryToken({
          repository: envelope.repository,
          access: "read",
          run: async ({ token, sandboxAccess }) => {
            if (typeof token !== "string" || sandboxAccess !== false) {
              throw new Error("GitHub token broker did not provide a host-only read token");
            }
            await runGit([
              "clone", "--depth=1", "--single-branch", "--no-tags",
              "--branch", envelope.baseRef, "--", remote, checkoutPath,
            ], {
              gitBinary, spawnImpl, env: {
                ...baseEnv,
                GIT_ASKPASS: askpassPath,
                THOR_GIT_TOKEN: token,
              },
              signal, timeoutMs,
            });
          },
        });

        const verificationEnv = { ...baseEnv };
        const checkedOutBranch = await runGit(["-C", checkoutPath, "rev-parse", "--abbrev-ref", "HEAD"], {
          gitBinary, spawnImpl, env: verificationEnv, signal, timeoutMs,
        });
        const checkedOutSha = await runGit(["-C", checkoutPath, "rev-parse", "HEAD"], {
          gitBinary, spawnImpl, env: verificationEnv, signal, timeoutMs,
        });
        if (checkedOutBranch !== envelope.baseRef || !SHA.test(checkedOutSha)) {
          throw new Error("Git checkout did not resolve the requested base branch and commit");
        }

        const stat = await lstat(checkoutPath);
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Git checkout did not create a safe workspace");
        return Object.freeze({
          sourcePath: checkoutPath,
          repository: envelope.repository,
          baseRef: envelope.baseRef,
          baseSha: checkedOutSha.toLowerCase(),
          cleanup: () => rm(tempRoot, { recursive: true, force: true }),
        });
      } catch (error) {
        await rm(tempRoot, { recursive: true, force: true });
        throw error;
      }
    },
  });
}
