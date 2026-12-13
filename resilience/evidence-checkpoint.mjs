import { sign as cryptoSign, verify as cryptoVerify, createPublicKey } from "node:crypto";
import { canonicalJson } from "./manifest.mjs";
import { verifyEvidenceLedger } from "./evidence-ledger.mjs";

const SCHEMA = "izakhono.iro.evidence-checkpoint";
const VERSION = 1;

function validateCheckpoint(checkpoint, publicKey) {
  if (!checkpoint || typeof checkpoint !== "object") return { valid: false, reason: "checkpoint is missing" };
  const { signature, ...payload } = checkpoint;
  if (payload.schema !== SCHEMA || payload.version !== VERSION ||
      !Number.isSafeInteger(payload.sequence) || payload.sequence < 1 ||
      !/^[a-f0-9]{64}$/.test(payload.headHash) ||
      typeof payload.signerId !== "string" || !payload.signerId.trim() ||
      !Number.isFinite(Date.parse(payload.checkpointedAt))) {
    return { valid: false, reason: "checkpoint payload is malformed" };
  }
  try {
    const valid = typeof signature === "string" &&
      cryptoVerify(null, Buffer.from(canonicalJson(payload)), publicKey, Buffer.from(signature, "base64"));
    return valid ? { valid: true, payload } : { valid: false, reason: "checkpoint signature is invalid" };
  } catch {
    return { valid: false, reason: "checkpoint signature is invalid" };
  }
}

/**
 * Signs evidence-ledger heads and publishes them to a separately attested
 * witness store. The witness adapter must provide append(), latest(), attest().
 * This contract is tamper-evident; immutability depends on the real witness.
 */
export function createEvidenceCheckpointAdapter({
  store,
  signerId,
  privateKey,
  publicKey = privateKey ? createPublicKey(privateKey) : undefined,
  readLedgerRecords,
  ledgerFailureDomainId,
  clock = () => new Date(),
}) {
  if (!store || typeof store.append !== "function" || typeof store.latest !== "function" ||
      typeof store.attest !== "function") {
    throw new TypeError("witness store must implement append(), latest() and attest()");
  }
  if (typeof signerId !== "string" || !signerId.trim() || !privateKey || !publicKey) {
    throw new TypeError("checkpoint signer identity and signing/verification keys are required");
  }
  if (typeof readLedgerRecords !== "function") throw new TypeError("readLedgerRecords callback is required");
  if (typeof ledgerFailureDomainId !== "string" || !ledgerFailureDomainId.trim()) {
    throw new TypeError("ledgerFailureDomainId is required");
  }

  async function assertWitnessIsolation() {
    const attestation = await store.attest();
    if (!attestation || attestation.independent !== true ||
        typeof attestation.providerId !== "string" || !attestation.providerId.trim() ||
        typeof attestation.failureDomainId !== "string" || !attestation.failureDomainId.trim() ||
        attestation.failureDomainId === ledgerFailureDomainId ||
        !Number.isFinite(Date.parse(attestation.attestedAt)) ||
        !Number.isFinite(Date.parse(attestation.expiresAt)) ||
        Date.parse(attestation.attestedAt) > clock().getTime() ||
        Date.parse(attestation.expiresAt) <= clock().getTime()) {
      throw new Error("independent witness-store attestation is invalid, expired or shares the ledger failure domain");
    }
    return attestation;
  }

  function verifyAgainstRecords(checkpoint, records) {
    const checked = validateCheckpoint(checkpoint, publicKey);
    if (!checked.valid) return checked;
    const ledger = verifyEvidenceLedger(records, { publicKey: createPublicKey(privateKey) });
    if (!ledger.valid) return { valid: false, reason: "evidence ledger integrity verification failed" };
    const witnessed = records[checked.payload.sequence - 1];
    if (!witnessed || witnessed.recordHash !== checked.payload.headHash) {
      return { valid: false, reason: "ledger does not contain the independently witnessed checkpoint head" };
    }
    return {
      valid: true,
      checkpointSequence: checked.payload.sequence,
      currentSequence: ledger.recordCount,
      checkpointHeadHash: checked.payload.headHash,
      currentHeadHash: ledger.headHash,
    };
  }

  return Object.freeze({
    async publish() {
      await assertWitnessIsolation();
      const records = await readLedgerRecords();
      const ledger = verifyEvidenceLedger(records, { publicKey: createPublicKey(privateKey) });
      if (!ledger.valid || ledger.recordCount < 1) {
        throw new Error("cannot checkpoint an empty or invalid evidence ledger");
      }
      const existing = await store.latest();
      if (existing) {
        const checked = validateCheckpoint(existing, publicKey);
        if (!checked.valid) throw new Error("existing external checkpoint is invalid: " + checked.reason);
        if (checked.payload.sequence > ledger.recordCount) {
          throw new Error("external checkpoint is ahead of the available evidence ledger");
        }
        if (checked.payload.sequence === ledger.recordCount) {
          if (checked.payload.headHash !== ledger.headHash) {
            throw new Error("evidence ledger conflicts with the latest external checkpoint");
          }
          return Object.freeze({ ...existing, idempotent: true });
        }
      }
      const payload = {
        schema: SCHEMA,
        version: VERSION,
        sequence: ledger.recordCount,
        headHash: ledger.headHash,
        signerId,
        checkpointedAt: clock().toISOString(),
      };
      const checkpoint = Object.freeze({
        ...payload,
        signature: cryptoSign(null, Buffer.from(canonicalJson(payload)), privateKey).toString("base64"),
      });
      await store.append(checkpoint);
      const persisted = await store.latest();
      const persistedCheck = validateCheckpoint(persisted, publicKey);
      if (!persistedCheck.valid || persistedCheck.payload.sequence !== payload.sequence ||
          persistedCheck.payload.headHash !== payload.headHash) {
        throw new Error("external witness did not durably return the published checkpoint");
      }
      return checkpoint;
    },

    async verify() {
      try {
        await assertWitnessIsolation();
        const [records, checkpoint] = await Promise.all([readLedgerRecords(), store.latest()]);
        if (!checkpoint) return { valid: false, reason: "no external evidence checkpoint exists" };
        return verifyAgainstRecords(checkpoint, records);
      } catch (error) {
        return { valid: false, reason: error.message };
      }
    },
  });
}
