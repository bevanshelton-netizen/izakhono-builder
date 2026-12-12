const REQUIRED = ["put", "get", "verify"];

export function assertObjectStore(store) {
  if (!store || typeof store !== "object") throw new TypeError("object store adapter is required");
  for (const method of REQUIRED) {
    if (typeof store[method] !== "function") throw new TypeError("object store adapter must implement " + method + "()");
  }
  return store;
}

export function createObjectStore(adapter) {
  const store = assertObjectStore(adapter);
  return Object.freeze({
    async put(objectId, bytes) {
      if (typeof objectId !== "string" || !objectId.trim()) throw new TypeError("objectId is required");
      const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
      const result = await store.put(objectId, data);
      if (!result || result.objectId !== objectId || result.sizeBytes !== data.byteLength || result.sha256 == null) {
        throw new Error("storage adapter returned an invalid put receipt");
      }
      return Object.freeze({ ...result });
    },
    async get(objectId) {
      const value = await store.get(objectId);
      return Buffer.isBuffer(value) ? value : Buffer.from(value);
    },
    async verify(objectId, expectedSha256) {
      const result = await store.verify(objectId, expectedSha256);
      if (!result || typeof result.valid !== "boolean") throw new Error("storage adapter returned an invalid verification result");
      return Object.freeze({ ...result });
    },
  });
}
