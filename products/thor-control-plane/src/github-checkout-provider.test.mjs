import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createGitHubCheckoutProvider } from "./github-checkout-provider.mjs";

const envelope = {
  taskId: "checkout-01",
  projectId: "thor",
  repository: "bevanshelton-netizen/izakhono-builder",
  baseRef: "main",
  workRef: "thor/checkout-01",
  allowedPaths: ["src"],
  commands: ["node --test"],
  limits: { timeoutMs: 120000, maxOutputBytes: 10000, maxChangedFiles: 5, memoryMb: 512, cpuCount: 1 },
};
const task = { id: envelope.taskId, projectId: envelope.projectId, workerEnvelope: envelope };

test("GitHub checkout uses a read-only host token without putting it in the remote URL", async () => {
  let tokenAccess;
  const calls = [];
  const tokenBroker = {
    async withRepositoryToken({ repository, access: requestedAccess, run }) {
      tokenAccess = { repository, access: requestedAccess };
      return run({ token: "host-only-read-token-123456789", sandboxAccess: false });
    },
  };
  const spawnImpl = (binary, args, options) => {
    assert.equal(binary, "git");
    assert.equal(options.env.GIT_TERMINAL_PROMPT, "0");
    assert.equal(options.env.GIT_CONFIG_NOSYSTEM, "1");
    const askpass = options.env.GIT_ASKPASS ? readFile(options.env.GIT_ASKPASS, "utf8") : Promise.resolve("");
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => { child.emit("close", null, "SIGKILL"); return true; };
    calls.push(args);
    queueMicrotask(async () => {
      try {
        const script = await askpass;
        if (options.env.GIT_ASKPASS) {
          assert.equal(script.includes("host-only-read-token"), false);
          assert.match(script, /THOR_GIT_TOKEN/);
        }
        assert.equal(args.join(" ").includes("host-only-read-token"), false);
        if (args[0] === "clone") {
          const destination = args.at(-1);
          await mkdir(destination, { recursive: true });
          await mkdir(destination + "/.git", { recursive: true });
          await writeFile(destination + "/README.md", "checkout");
        } else if (args.includes("--abbrev-ref")) {
          child.stdout.emit("data", Buffer.from("main\n"));
        } else {
          child.stdout.emit("data", Buffer.from("a".repeat(40) + "\n"));
        }
        child.emit("close", 0, null);
      } catch (error) {
        child.emit("error", error);
      }
    });
    return child;
  };

  const provider = createGitHubCheckoutProvider({ tokenBroker, spawnImpl });
  const checkout = await provider.prepare(task);
  try {
    assert.deepEqual(tokenAccess, { repository: envelope.repository, access: "read" });
    assert.equal(checkout.repository, envelope.repository);
    assert.equal(checkout.baseRef, "main");
    assert.equal(checkout.baseSha, "a".repeat(40));
    assert.equal(calls[0][0], "clone");
    assert.ok(calls[0].includes("--depth=1"));
    assert.ok(calls[0].includes("https://github.com/bevanshelton-netizen/izakhono-builder.git"));
    assert.equal((await readFile(checkout.sourcePath + "/README.md", "utf8")), "checkout");
  } finally {
    const path = checkout.sourcePath;
    await checkout.cleanup();
    await assert.rejects(access(path));
  }
});

test("GitHub checkout rejects malformed task identity before requesting credentials", async () => {
  let tokenRequested = false;
  const provider = createGitHubCheckoutProvider({
    tokenBroker: { async withRepositoryToken() { tokenRequested = true; } },
    spawnImpl() { assert.fail("git must not run"); },
  });
  await assert.rejects(provider.prepare({ ...task, id: "wrong-task" }));
  assert.equal(tokenRequested, false);
});

test("GitHub checkout aborts when the task lease is already lost", async () => {
  const controller = new AbortController();
  controller.abort(new Error("lease lost"));
  const provider = createGitHubCheckoutProvider({
    tokenBroker: { async withRepositoryToken() { assert.fail("credentials must not be requested"); } },
    spawnImpl() { assert.fail("git must not run"); },
  });
  await assert.rejects(provider.prepare(task, { signal: controller.signal }), /aborted/);
});
