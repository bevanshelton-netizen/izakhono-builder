import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createOllamaCodeAgent } from "./ollama-code-agent.mjs";

const envelope = {
  taskId: "ollama-01",
  projectId: "thor",
  repository: "bevanshelton-netizen/izakhono-builder",
  baseRef: "main",
  workRef: "thor/ollama-01",
  allowedPaths: ["src"],
  commands: ["node --test"],
  limits: { timeoutMs: 120000, maxOutputBytes: 10000, maxChangedFiles: 5, memoryMb: 512, cpuCount: 1 },
};
const task = { id: envelope.taskId, projectId: envelope.projectId, title: "Improve module", instruction: "Add the requested exported helper.", workerEnvelope: envelope };

test("Ollama code agent reads bounded local context and applies only scoped JSON patches", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "thor-ollama-agent-"));
  await mkdir(join(workspace, "src"), { recursive: true });
  await writeFile(join(workspace, "src/main.mjs"), "export const existing = true;\n");
  let requestBody;
  const agent = createOllamaCodeAgent({
    endpoint: "http://127.0.0.1:11434/api/chat",
    model: "qwen2.5-coder:3b",
    fetchImpl: async (url, init) => {
      assert.equal(String(url), "http://127.0.0.1:11434/api/chat");
      requestBody = JSON.parse(init.body);
      return new Response(JSON.stringify({
        message: { content: JSON.stringify({
          summary: "Add helper",
          files: [{ path: "src/main.mjs", action: "write", content: "export const existing = true;\nexport const added = () => true;\n" }],
        }) },
      }), { status: 200 });
    },
  });
  try {
    const result = await agent.generate({ task, envelope, workspacePath: workspace });
    assert.deepEqual(result.changedFiles, ["src/main.mjs"]);
    assert.match(await readFile(join(workspace, "src/main.mjs"), "utf8"), /export const added/);
    assert.equal(requestBody.model, "qwen2.5-coder:3b");
    assert.equal(requestBody.stream, false);
    assert.equal(requestBody.messages[1].content.includes("export const existing"), true);
    assert.equal(JSON.stringify(requestBody).includes("github-token"), false);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("Ollama code agent rejects model patches outside the envelope", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "thor-ollama-scope-"));
  await mkdir(join(workspace, "src"), { recursive: true });
  const agent = createOllamaCodeAgent({
    fetchImpl: async () => new Response(JSON.stringify({
      message: { content: JSON.stringify({ files: [{ path: "../escape.txt", action: "write", content: "bad" }] }) },
    }), { status: 200 }),
  });
  try {
    await assert.rejects(agent.generate({ task, envelope, workspacePath: workspace }));
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test("Ollama code agent rejects untrusted model endpoints", () => {
  assert.throws(() => createOllamaCodeAgent({ endpoint: "https://example.com/api/chat" }));
});

test("Ollama code agent stops generation when the task lease is aborted", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "thor-ollama-abort-"));
  await mkdir(join(workspace, "src"), { recursive: true });
  const controller = new AbortController();
  const agent = createOllamaCodeAgent({
    fetchImpl: async (url, init) => {
      assert.ok(init.signal);
      if (init.signal.aborted) throw new Error("aborted");
      return new Promise((resolve, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
    },
  });
  controller.abort(new Error("lease lost"));
  try {
    await assert.rejects(agent.generate({ task, envelope, workspacePath: workspace, signal: controller.signal }));
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
