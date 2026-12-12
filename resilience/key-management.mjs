const REQUIRED = ["generateDataKey", "decryptDataKey"];

function validateProvider(provider) {
  if (!provider || typeof provider !== "object") throw new TypeError("key provider is required");
  for (const method of REQUIRED) {
    if (typeof provider[method] !== "function") throw new TypeError("key provider must implement " + method + "()");
  }
}

function validateKeyMaterial(result) {
  if (!result || !Buffer.isBuffer(result.plaintextKey) || result.plaintextKey.length !== 32) {
    throw new Error("key provider must return a 32-byte plaintext data key");
  }
  if (typeof result.encryptedDataKey !== "string" || !result.encryptedDataKey) {
    throw new Error("key provider must return an encrypted data-key envelope");
  }
  if (typeof result.keyVersion !== "string" || !result.keyVersion) {
    throw new Error("key provider must return a key version identifier");
  }
}

export function createKeyManagementAdapter({ provider, keyAlias }) {
  validateProvider(provider);
  if (typeof keyAlias !== "string" || !keyAlias.trim()) throw new TypeError("keyAlias is required");

  return Object.freeze({
    async createDataKey(context = {}) {
      const generated = await provider.generateDataKey({ keyAlias, context });
      validateKeyMaterial(generated);
      return Object.freeze({
        plaintextKey: Buffer.from(generated.plaintextKey),
        encryptedDataKey: generated.encryptedDataKey,
        keyAlias,
        keyVersion: generated.keyVersion,
        algorithm: "AES-256-GCM",
      });
    },

    async unwrapDataKey(envelope, context = {}) {
      if (!envelope || envelope.keyAlias !== keyAlias || envelope.algorithm !== "AES-256-GCM" ||
          typeof envelope.encryptedDataKey !== "string" || typeof envelope.keyVersion !== "string") {
        throw new TypeError("data-key envelope is invalid or belongs to a different key alias");
      }
      const result = await provider.decryptDataKey({
        keyAlias,
        encryptedDataKey: envelope.encryptedDataKey,
        keyVersion: envelope.keyVersion,
        context,
      });
      if (!Buffer.isBuffer(result) || result.length !== 32) {
        throw new Error("key provider returned invalid unwrapped key material");
      }
      return Buffer.from(result);
    },

    async rotateDataKey(envelope, context = {}) {
      const oldPlaintextKey = await this.unwrapDataKey(envelope, context);
      const next = await this.createDataKey(context);
      return Object.freeze({
        previous: Object.freeze({
          keyAlias: envelope.keyAlias,
          keyVersion: envelope.keyVersion,
          encryptedDataKey: envelope.encryptedDataKey,
          algorithm: envelope.algorithm,
        }),
        current: Object.freeze({
          keyAlias: next.keyAlias,
          keyVersion: next.keyVersion,
          encryptedDataKey: next.encryptedDataKey,
          algorithm: next.algorithm,
        }),
        oldPlaintextKey,
        newPlaintextKey: next.plaintextKey,
      });
    },
  });
}
