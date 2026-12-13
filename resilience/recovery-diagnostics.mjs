/**
 * Provider-neutral, read-only IRO readiness diagnostics.
 * Adapters expose explicit health/attestation contracts; this module never
 * attempts repairs, restores, key unwraps or writes backup payloads.
 */
function result(name, status, details = {}) {
  return Object.freeze({ name, status, ...details });
}

async function runCheck(name, operation) {
  try {
    const details = await operation();
    return result(name, "pass", details && typeof details === "object" ? details : {});
  } catch (error) {
    return result(name, "fail", { error: error instanceof Error ? error.message : "diagnostic failed" });
  }
}

export async function runRecoveryDiagnostics({
  stores = [],
  keyProvider = null,
  evidenceLedger = null,
  evidencePublicKey = null,
  databaseAdapters = [],
  recoveryPoints = [],
} = {}) {
  const checks = [];
  const configured = stores.length > 0 || Boolean(keyProvider) || Boolean(evidenceLedger) ||
    databaseAdapters.length > 0 || recoveryPoints.length > 0;
  if (!configured) {
    return Object.freeze({
      schema: "izakhono.iro.diagnostics",
      version: 1,
      status: "unconfigured",
      checkedAt: new Date().toISOString(),
      summary: Object.freeze({ total: 0, passed: 0, failed: 0 }),
      checks: Object.freeze([]),
    });
  }

  for (const entry of stores) {
    const { name, store } = entry ?? {};
    checks.push(await runCheck("storage:" + (name || "unnamed"), async () => {
      if (!store || typeof store.attest !== "function") throw new Error("storage adapter must expose attest()");
      const attestation = await store.attest();
      if (!attestation || attestation.independent !== true) throw new Error("storage independence is not attested");
      if (!Number.isInteger(attestation.replicaCount) || attestation.replicaCount < 2 ||
          !attestation.primary || !attestation.replica ||
          typeof attestation.primary.providerId !== "string" || !attestation.primary.providerId ||
          typeof attestation.replica.providerId !== "string" || !attestation.replica.providerId ||
          typeof attestation.primary.failureDomainId !== "string" || !attestation.primary.failureDomainId ||
          typeof attestation.replica.failureDomainId !== "string" || !attestation.replica.failureDomainId ||
          attestation.primary.failureDomainId === attestation.replica.failureDomainId ||
          attestation.primary.providerId === attestation.replica.providerId) {
        throw new Error("replicated store does not prove two distinct providers and failure domains");
      }
      return {
        independent: true,
        replicaCount: attestation.replicaCount,
      };
    }));
  }

  if (keyProvider) {
    checks.push(await runCheck("key-management", async () => {
      if (typeof keyProvider.health !== "function") throw new Error("key provider health() contract is not implemented");
      const health = await keyProvider.health();
      if (!health || health.ready !== true) throw new Error("key provider is not ready");
      return { ready: true, providerId: typeof health.providerId === "string" ? health.providerId : "configured" };
    }));
  }

  if (evidenceLedger) {
    checks.push(await runCheck("evidence-ledger", async () => {
      if (!evidencePublicKey || typeof evidenceLedger.verify !== "function") {
        throw new Error("evidence verification requires a public key and verify() adapter");
      }
      const verification = await evidenceLedger.verify({ publicKey: evidencePublicKey });
      if (!verification?.valid) throw new Error("evidence ledger integrity verification failed");
      return { valid: true, recordCount: verification.recordCount, headHash: verification.headHash };
    }));
  }

  for (const entry of databaseAdapters) {
    const { name, adapter } = entry ?? {};
    checks.push(await runCheck("database:" + (name || "unnamed"), async () => {
      if (!adapter || typeof adapter.health !== "function") throw new Error("database adapter health() contract is not implemented");
      const health = await adapter.health();
      if (!health || health.ready !== true) throw new Error("database snapshot adapter is not ready");
      return { ready: true, consistencyMode: health.consistencyMode ?? "unspecified" };
    }));
  }

  for (const point of recoveryPoints) {
    const { name, store, objectId, sha256 } = point ?? {};
    checks.push(await runCheck("recovery-point:" + (name || objectId || "unnamed"), async () => {
      if (!store || typeof store.verify !== "function" || typeof objectId !== "string" ||
          !/^[a-f0-9]{64}$/.test(sha256)) throw new Error("recovery-point verification input is incomplete");
      const verification = await store.verify(objectId, sha256);
      if (verification?.valid !== true) throw new Error("recovery object is missing or failed integrity verification");
      if (verification.replicated !== true || verification.primaryValid !== true || verification.replicaValid !== true) {
        throw new Error("recovery object is not verified on both independent replicas");
      }
      return {
        valid: true,
        replicated: verification.replicated === true,
        primaryValid: verification.primaryValid,
        replicaValid: verification.replicaValid,
      };
    }));
  }

  const required = [
    ["storage", stores.length > 0],
    ["key-management", Boolean(keyProvider)],
    ["evidence-ledger", Boolean(evidenceLedger)],
    ["database-adapter", databaseAdapters.length > 0],
    ["recovery-point", recoveryPoints.length > 0],
  ];
  for (const [name, present] of required) {
    if (!present) checks.push(result("required:" + name, "fail", { error: "required recovery capability is not configured" }));
  }

  const failed = checks.filter((item) => item.status === "fail").length;
  const status = failed ? "degraded" : "ready";
  return Object.freeze({
    schema: "izakhono.iro.diagnostics",
    version: 1,
    status,
    checkedAt: new Date().toISOString(),
    summary: Object.freeze({ total: checks.length, passed: checks.length - failed, failed }),
    checks: Object.freeze(checks),
  });
}
