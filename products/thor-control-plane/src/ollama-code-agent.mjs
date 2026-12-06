/**
 * Owned-first local Ollama coding adapter.
 *
 * Model inference runs on the trusted worker host before Docker commands start.
 * The model receives bounded source context and returns a strict JSON patch.
 * Patches are applied only inside the disposable workspace and the task
 * envelope. No GitHub token, host secret or unrestricted command is supplied.
 */
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, relative, resolve, sep, basename, join } from "node:path";
import { randomUUID } from "node:crypto";
import { assertChangedPathsAllowed, validateWorkerEnvelope } from "./worker-contract.mjs";

const SKIP = new Set([".git", "node_modules", ".ssh", ".aws", ".azure", ".gcloud", ".vercel", ".wrangler", "secrets", "secret", "credentials"]);
const TEXT_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".json", ".md", ".mdx", ".css", ".scss", ".html", ".htm", ".sql", ".py", ".sh", ".toml", ".yml", ".yaml", ".xml", ".txt", ".svg"]);
const MAX_CONTEXT_FILES = 60;
const MAX_CONTEXT_BYTES = 300_000;
const MAX_PATCH_BYTES = 5_000_000;

function inside(root, absolute) {
  const rel = relative(resolve(root), absolute);
  return Boolean(rel) && !rel.startsWith("..") && !rel.split(sep).includes("..");
}

function safeName(name) {
  return !SKIP.has(name.toLowerCase())
    && !/^\.env(?:\.|$)/i.test(name)
    && !/\.(pem|key|p12|pfx)$/i.test(name);
}

async function collectContext(root, envelope) {
  const collected = [];
  let totalBytes = 0;
  async function addFile(path) {
    if (collected.length >= MAX_CONTEXT_FILES || !TEXT_EXTENSIONS.has(resolve(path).slice(resolve(path).lastIndexOf(".")))) return;
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_CONTEXT_BYTES) return;
    const content = await readFile(path, "utf8");
    if (content.includes("\u0000")) return;
    const size = Buffer.byteLength(content);
    if (totalBytes + size > MAX_CONTEXT_BYTES) return;
    totalBytes += size;
    collected.push({ path: relative(root, path).split(sep).join("/"), content });
  }
  async function walk(directory) {
    if (collected.length >= MAX_CONTEXT_FILES || totalBytes >= MAX_CONTEXT_BYTES) return;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!safeName(entry.name)) continue;
      const path = join(directory, entry.name);
      const stat = await lstat(path);
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) await walk(path);
      else if (stat.isFile()) await addFile(path);
      if (collected.length >= MAX_CONTEXT_FILES || totalBytes >= MAX_CONTEXT_BYTES) break;
    }
  }

  for (const scope of envelope.allowedPaths) {
    const absolute = resolve(root, ...scope.split("/"));
    if (!inside(root, absolute)) continue;
    let stat;
    try { stat = await lstat(absolute); } catch (error) { if (error.code === "ENOENT") continue; throw error; }
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) await walk(absolute);
    else if (stat.isFile()) await addFile(absolute);
  }
  return collected;
}

async function ensureSafeParent(root, absolute) {
  const parent = dirname(absolute);
  if (!inside(root, parent) && parent !== resolve(root)) throw new Error("Model patch path escaped workspace");
  const rel = relative(resolve(root), parent);
  let current = resolve(root);
  for (const segment of rel ? rel.split(sep) : []) {
    current = join(current, segment);
    try {
      const stat = await lstat(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Model patch parent is not a safe directory");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await mkdir(current, { mode: 0o700 });
    }
  }
}

async function applyPatch(workspacePath, envelope, output) {
  if (!output || !Array.isArray(output.files) || output.files.length === 0
    || output.files.length > envelope.limits.maxChangedFiles) {
    throw new Error("Local model must return a non-empty bounded files array");
  }
  const paths = output.files.map(file => file?.path);
  if (new Set(paths).size !== paths.length) throw new Error("Local model returned duplicate file paths");
  assertChangedPathsAllowed(paths, envelope);

  let totalBytes = 0;
  for (const file of output.files) {
    if (!file || typeof file.path !== "string" || (file.action !== "write" && file.action !== "delete")) {
      throw new Error("Local model returned an invalid file operation");
    }
    const absolute = resolve(workspacePath, ...file.path.split("/"));
    if (!inside(workspacePath, absolute)) throw new Error("Local model file path escaped workspace");
    await ensureSafeParent(workspacePath, absolute);

    let existing = null;
    try { existing = await lstat(absolute); } catch (error) { if (error.code !== "ENOENT") throw error; }
    if (existing?.isSymbolicLink() || (existing && !existing.isFile())) throw new Error("Local model cannot replace non-regular files");

    if (file.action === "delete") {
      if (file.content !== undefined) throw new Error("Delete operations cannot include content");
      if (!existing) throw new Error("Local model attempted to delete a missing file");
      await rm(absolute);
      continue;
    }

    if (typeof file.content !== "string") throw new Error("Write operations require UTF-8 text content");
    const bytes = Buffer.byteLength(file.content);
    totalBytes += bytes;
    if (totalBytes > MAX_PATCH_BYTES) throw new Error("Local model patch exceeds the 5 MB limit");
    const temp = join(dirname(absolute), "." + basename(absolute) + ".thor-" + randomUUID() + ".tmp");
    try {
      await writeFile(temp, file.content, { encoding: "utf8", mode: existing ? existing.mode & 0o777 : 0o600, flag: "wx" });
      await rename(temp, absolute);
    } finally {
      await rm(temp, { force: true });
    }
  }
  return Object.freeze({
    changedFiles: Object.freeze([...paths].sort()),
    summary: typeof output.summary === "string" ? output.summary.slice(0, 1000) : "",
  });
}

export function createOllamaCodeAgent({
  endpoint = "http://127.0.0.1:11434/api/chat",
  model = "qwen2.5-coder:3b",
  trustedHosts = ["127.0.0.1", "localhost", "::1"],
  fetchImpl = fetch,
  timeoutMs = 180_000,
} = {}) {
  const url = new URL(endpoint);
  if (!["http:", "https:"].includes(url.protocol) || !trustedHosts.includes(url.hostname)) {
    throw new Error("Local model endpoint host is not trusted");
  }
  if (typeof fetchImpl !== "function" || !Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 900_000) {
    throw new Error("Invalid local model fetch or timeout configuration");
  }

  return Object.freeze({
    async generate({ task, envelope: suppliedEnvelope, workspacePath, signal } = {}) {
      const envelope = validateWorkerEnvelope(suppliedEnvelope || task?.workerEnvelope);
      if (task?.id !== envelope.taskId || task?.projectId !== envelope.projectId) {
        throw new Error("Local model task identity does not match its execution envelope");
      }
      if (typeof workspacePath !== "string" || !workspacePath) throw new Error("A disposable model workspace is required");
      const root = resolve(workspacePath);
      const rootStat = await lstat(root);
      if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error("Model workspace must be a real directory");
      const context = await collectContext(root, envelope);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error("Local model request timed out")), timeoutMs);
      const onAbort = () => controller.abort(signal.reason || new Error("Worker lease lost"));
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted) onAbort();

      try {
        const response = await fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/json", "cache-control": "no-store" },
          redirect: "error",
          signal: controller.signal,
          body: JSON.stringify({
            model,
            stream: false,
            format: "json",
            options: { temperature: 0.1 },
            messages: [
              {
                role: "system",
                content: "You are the IZAKHONO THOR coding worker. Return only JSON with shape {files:[{path:string,action:'write'|'delete',content?:string}],summary:string}. Make the smallest complete change that satisfies the task. Paths must be relative and inside the supplied allowed paths. Never request secrets, credentials, network access or shell commands. Do not output markdown fences or explanations outside JSON.",
              },
              {
                role: "user",
                content: JSON.stringify({
                  taskId: task.id,
                  projectId: task.projectId,
                  title: task.title,
                  instruction: task.instruction,
                  allowedPaths: envelope.allowedPaths,
                  existingFiles: context,
                }),
              },
            ],
          }),
        });
        if (!response.ok) throw new Error("Local Ollama runtime rejected the coding request (HTTP " + response.status + ")");
        const payload = await response.json();
        const content = payload?.message?.content;
        if (typeof content !== "string" || !content.trim()) throw new Error("Local Ollama runtime returned no patch content");
        let output;
        try { output = JSON.parse(content); } catch { throw new Error("Local model response was not valid JSON"); }
        if (controller.signal.aborted) throw new Error("Local model generation aborted");
        return applyPatch(root, envelope, output);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      }
    },
  });
}
