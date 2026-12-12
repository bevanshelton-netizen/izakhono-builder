import { createHash, sign as cryptoSign, verify as cryptoVerify, randomUUID, createPublicKey } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { canonicalJson } from "./manifest.mjs";

const SCHEMA = "izakhono.iro.evidence-event";
const VERSION = 1;
const GENESIS = "0".repeat(64);
const queues = new Map();

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function enqueue(path, operation) {
  const previous = queues.get(path) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(operation);
  queues.set(path, next);
  return next.finally(() => {
    if (queues.get(path) === next) queues.delete(path);
  });
}

export function createEvidenceLedger({ path, signerId, privateKey }) {
  if (typeof path !== "string" || !path.trim()) throw new TypeError("ledger path is required");
  if (typeof signerId !== "string" || !signerId.trim()) throw new TypeError("signerId is required");
  if (!privateKey) throw new TypeError("privateKey is required");
  const file = resolve(path);

  return Object.freeze({
    append(eventType, details = {}) {
      if (typeof eventType !== "string" || !eventType.trim()) throw new TypeError("eventType is required");
      return enqueue(file, async () => {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 });
        let prior = [];
        try {
          const raw = await readFile(file, "utf8");
          prior = raw.split("\n").filter(Boolean).map((line) => JSON.parse(line));
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
        const checked = verifyEvidenceLedger(prior, { publicKey: createPublicKey(privateKey) });
        if (!checked.valid) throw new Error("refusing to append to an invalid evidence ledger");
        const previousHash = prior.length ? prior[prior.length - 1].recordHash : GENESIS;
        const payload = {
          schema: SCHEMA,
          version: VERSION,
          sequence: prior.length + 1,
          eventId: randomUUID(),
          occurredAt: new Date().toISOString(),
          eventType,
          details,
          signerId,
          previousHash,
        };
        const signature = cryptoSign(null, Buffer.from(canonicalJson(payload)), privateKey).toString("base64");
        const recordHash = digest(canonicalJson({ ...payload, signature }));
        const record = { ...payload, signature, recordHash };
        const handle = await open(file, "a", 0o600);
        try {
          await handle.writeFile(JSON.stringify(record) + "\n", "utf8");
          await handle.sync();
        } finally {
          await handle.close();
        }
        return Object.freeze(record);
      });
    },
    async verify({ publicKey }) {
      let records = [];
      try {
        records = (await readFile(file, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line));
      } catch (error) {
        if (error.code !== "ENOENT") return { valid: false, failures: ["ledger read/parse failure"] };
      }
      return verifyEvidenceLedger(records, { publicKey });
    },
  });
}

export function verifyEvidenceLedger(records, { publicKey }) {
  const failures = [];
  if (!Array.isArray(records)) return { valid: false, failures: ["records must be an array"] };
  let previousHash = GENESIS;
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index];
    if (!record || typeof record !== "object") {
      failures.push("invalid record at sequence " + (index + 1));
      continue;
    }
    const { signature, recordHash, ...payload } = record;
    if (payload.schema !== SCHEMA || payload.version !== VERSION) failures.push("unsupported schema at sequence " + (index + 1));
    if (payload.sequence !== index + 1) failures.push("sequence mismatch at sequence " + (index + 1));
    if (payload.previousHash !== previousHash) failures.push("chain mismatch at sequence " + (index + 1));
    let signatureValid = false;
    try {
      signatureValid = Boolean(publicKey) && typeof signature === "string" &&
        cryptoVerify(null, Buffer.from(canonicalJson(payload)), publicKey, Buffer.from(signature, "base64"));
    } catch { signatureValid = false; }
    if (!signatureValid) failures.push("signature invalid at sequence " + (index + 1));
    const calculatedHash = digest(canonicalJson({ ...payload, signature }));
    if (calculatedHash !== recordHash) failures.push("record hash mismatch at sequence " + (index + 1));
    previousHash = recordHash;
  }
  return { valid: failures.length === 0, recordCount: records.length, headHash: previousHash, failures };
}
