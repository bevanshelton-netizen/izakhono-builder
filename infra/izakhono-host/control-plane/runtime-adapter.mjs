const DISABLED_REASON = "runtime-adapter-disabled";

export class RuntimeUnavailableError extends Error {
  constructor(reason = DISABLED_REASON) {
    super(reason);
    this.name = "RuntimeUnavailableError";
    this.code = reason;
  }
}

export class DisabledRuntimeAdapter {
  constructor({ provider = "none" } = {}) {
    this.provider = provider;
    this.enabled = false;
    this.connected = false;
  }

  status() {
    return {
      provider: this.provider,
      enabled: false,
      connected: false,
      state: "disabled",
      reason: DISABLED_REASON
    };
  }

  async inspect() {
    throw new RuntimeUnavailableError();
  }

  async listInstances() {
    throw new RuntimeUnavailableError();
  }

  async createInstance() {
    throw new RuntimeUnavailableError();
  }

  async deleteInstance() {
    throw new RuntimeUnavailableError();
  }
}

/**
 * Provider-neutral runtime selection.
 *
 * Deliberately returns a disabled adapter regardless of environment flags until
 * a provider implementation has passed independent security and certification
 * gates. Environment variables cannot activate infrastructure side effects.
 */
export function createRuntimeAdapter({ provider = process.env.IZ_HOST_RUNTIME_PROVIDER ?? "none" } = {}) {
  const normalized = String(provider).trim().toLowerCase();
  const supported = new Set(["none", "incus"]);
  if (!supported.has(normalized)) {
    throw new TypeError("unsupported-runtime-provider");
  }
  return new DisabledRuntimeAdapter({ provider: normalized });
}
