/**
 * IZAKHONO administrator passkey orchestration boundary.
 *
 * Cryptographic WebAuthn/CBOR/signature verification is deliberately delegated
 * to an audited WebAuthnVerifier adapter. This module enforces IZAKHONO's
 * challenge lifecycle, exact origin/RP binding, account status, FORTRESS policy,
 * server-side session creation, and audit contract.
 */
export type PasskeyPurpose = "registration" | "authentication" | "step-up";

export interface PasskeyChallenge {
  id: string;
  challenge: string;
  purpose: PasskeyPurpose;
  subjectId?: string;
  expiresAt: string;
  action?: string;
}

export interface PasskeyCredential {
  id: string;
  subjectId: string;
  credentialId: string;
  publicKey: Uint8Array;
  counter: number;
  transports?: string[];
  createdAt: string;
  revokedAt?: string;
}

export interface AdminPrincipal {
  subjectId: string;
  status: "active" | "disabled" | "locked";
  roles: string[];
}

export interface ChallengeStore {
  put(record: PasskeyChallenge): Promise<void>;
  /** Must atomically read and delete; returning a record twice is forbidden. */
  consume(id: string, purpose: PasskeyPurpose, now: string): Promise<PasskeyChallenge | null>;
}

export interface CredentialStore {
  getByCredentialId(credentialId: string): Promise<PasskeyCredential | null>;
  listForSubject(subjectId: string): Promise<PasskeyCredential[]>;
  insert(record: PasskeyCredential): Promise<void>;
  updateCounter(id: string, counter: number): Promise<void>;
  revoke(id: string, at: string): Promise<void>;
}

export interface PrincipalDirectory {
  get(subjectId: string): Promise<AdminPrincipal | null>;
}

export interface AdminSessionStore {
  /** Persist only the token hash; never persist the raw cookie token. */
  create(input: { subjectId: string; credentialId: string; tokenHash: string; createdAt: string; expiresAt: string }): Promise<void>;
  revokeByCredentialId(credentialId: string, at: string): Promise<void>;
  revokeByTokenHash(tokenHash: string, at: string): Promise<void>;
}

export interface WebAuthnVerifier {
  /** Adapter must perform complete WebAuthn registration verification. */
  verifyRegistration(input: {
    response: unknown; expectedChallenge: string; expectedOrigin: string; expectedRpId: string;
  }): Promise<{ verified: boolean; credentialId: string; publicKey: Uint8Array; counter: number; transports?: string[]; userVerified: boolean }>;
  /** Adapter must verify clientDataJSON, authenticatorData, RP ID hash, signature and counter. */
  verifyAuthentication(input: {
    response: unknown; credential: PasskeyCredential; expectedChallenge: string;
    expectedOrigin: string; expectedRpId: string;
  }): Promise<{ verified: boolean; newCounter: number; userVerified: boolean }>;
}

export interface FortressPasskeyPolicy {
  allow(input: { subjectId: string; action: "passkey:enroll" | "admin:login" | "admin:access" | "admin:passkey:step-up" | "admin:passkey:revoke"; credentialId?: string }): Promise<boolean>;
  record(event: {
    type: string; subjectId?: string; credentialId?: string; at: string; outcome: "success" | "failure";
    reason?: string;
  }): Promise<void>;
}

export interface PasskeyConfig {
  origin: string;
  rpId: string;
  sessionTtlSeconds: number;
  challengeTtlSeconds?: number;
  cookieName?: string;
}

const encoder = new TextEncoder();
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
const random = (size = 32) => {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return hex(bytes);
};
const sha256 = async (value: string) =>
  hex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));

function validateConfig(config: PasskeyConfig): void {
  const origin = new URL(config.origin);
  if (origin.protocol !== "https:" || origin.origin !== config.origin) throw new Error("A canonical HTTPS origin is required");
  if (!/^[a-z0-9.-]+$/i.test(config.rpId) || !(origin.hostname === config.rpId || origin.hostname.endsWith("." + config.rpId))) {
    throw new Error("Origin and relying-party ID do not match");
  }
  if (!Number.isInteger(config.sessionTtlSeconds) || config.sessionTtlSeconds < 300 || config.sessionTtlSeconds > 43200) {
    throw new Error("Session lifetime must be between 5 minutes and 12 hours");
  }
}

export class IzakhonoAdminPasskeys {
  constructor(
    private readonly config: PasskeyConfig,
    private readonly challenges: ChallengeStore,
    private readonly credentials: CredentialStore,
    private readonly principals: PrincipalDirectory,
    private readonly sessions: AdminSessionStore,
    private readonly verifier: WebAuthnVerifier,
    private readonly fortress: FortressPasskeyPolicy,
  ) {
    validateConfig(config);
  }

  async beginEnrollment(subjectId: string, now = new Date()): Promise<{ challengeId: string; challenge: string }> {
    const principal = await this.requireActiveOwner(subjectId);
    if (!principal.roles.includes("owner")) throw new Error("Only an active owner may enroll an administrator passkey");
    if (!(await this.fortress.allow({ subjectId, action: "passkey:enroll" }))) throw new Error("FORTRESS denied passkey enrollment");
    const record = this.newChallenge("registration", subjectId, now);
    await this.challenges.put(record);
    return { challengeId: record.id, challenge: record.challenge };
  }

  async finishEnrollment(input: { subjectId: string; challengeId: string; response: unknown }, now = new Date()): Promise<{ credentialId: string }> {
    const challenge = await this.challenges.consume(input.challengeId, "registration", now.toISOString());
    if (!challenge || challenge.subjectId !== input.subjectId) throw new Error("Enrollment challenge is invalid, expired, or already used");
    const principal = await this.requireActiveOwner(input.subjectId);
    if (!principal.roles.includes("owner") || !(await this.fortress.allow({ subjectId: input.subjectId, action: "passkey:enroll" }))) {
      throw new Error("FORTRESS denied passkey enrollment");
    }
    const result = await this.verifier.verifyRegistration({
      response: input.response, expectedChallenge: challenge.challenge,
      expectedOrigin: this.config.origin, expectedRpId: this.config.rpId,
    });
    if (!result.verified || !result.userVerified || !result.credentialId || !result.publicKey?.length) {
      await this.fortress.record({ type: "admin.passkey.enrollment", subjectId: input.subjectId, at: now.toISOString(), outcome: "failure", reason: "verification_failed" });
      throw new Error("Passkey registration verification failed");
    }
    const credential: PasskeyCredential = {
      id: "pky_" + random(16), subjectId: input.subjectId, credentialId: result.credentialId,
      publicKey: result.publicKey, counter: result.counter, transports: result.transports,
      createdAt: now.toISOString(),
    };
    await this.credentials.insert(credential);
    await this.fortress.record({ type: "admin.passkey.enrollment", subjectId: input.subjectId, credentialId: result.credentialId, at: now.toISOString(), outcome: "success" });
    return { credentialId: result.credentialId };
  }

  async beginAuthentication(now = new Date()): Promise<{ challengeId: string; challenge: string }> {
    const record = this.newChallenge("authentication", undefined, now);
    await this.challenges.put(record);
    return { challengeId: record.id, challenge: record.challenge };
  }

  async beginStepUp(subjectId: string, action: string, now = new Date()): Promise<{ challengeId: string; challenge: string }> {
    const principal = await this.requireActiveOwner(subjectId);
    if (!principal.roles.includes("owner") || !(await this.fortress.allow({ subjectId, action: "admin:passkey:step-up" }))) {
      throw new Error("FORTRESS denied privileged step-up");
    }
    if (!/^[a-z][a-z0-9:._-]{2,100}$/.test(action)) throw new Error("Invalid step-up action");
    const record = this.newChallenge("step-up", subjectId, now, action);
    await this.challenges.put(record);
    return { challengeId: record.id, challenge: record.challenge };
  }

  async finishStepUp(input: {
    subjectId: string; credentialId: string; challengeId: string; action: string; response: unknown;
  }, now = new Date()): Promise<void> {
    const challenge = await this.challenges.consume(input.challengeId, "step-up", now.toISOString());
    if (!challenge || challenge.subjectId !== input.subjectId || challenge.action !== input.action) {
      throw new Error("Step-up challenge is invalid, expired, replayed, or bound to another action");
    }
    const principal = await this.requireActiveOwner(input.subjectId);
    if (!principal.roles.includes("owner") || !(await this.fortress.allow({ subjectId: input.subjectId, action: "admin:access" }))) {
      throw new Error("FORTRESS denied privileged step-up");
    }
    const responseId = input.response && typeof input.response === "object" && "id" in input.response
      ? String((input.response as { id: unknown }).id) : "";
    if (!responseId || responseId !== input.credentialId) throw new Error("Step-up credential ID does not match the assertion");
    const credential = await this.credentials.getByCredentialId(input.credentialId);
    if (!credential || credential.revokedAt || credential.subjectId !== input.subjectId) {
      throw new Error("Step-up credential is unavailable");
    }
    const result = await this.verifier.verifyAuthentication({
      response: input.response, credential, expectedChallenge: challenge.challenge,
      expectedOrigin: this.config.origin, expectedRpId: this.config.rpId,
    });
    if (!result.verified || !result.userVerified || result.newCounter < credential.counter) {
      await this.fortress.record({
        type: "admin.passkey.step-up", subjectId: input.subjectId, credentialId: credential.credentialId,
        at: now.toISOString(), outcome: "failure", reason: input.action,
      });
      throw new Error("Privileged step-up verification failed");
    }
    await this.credentials.updateCounter(credential.id, result.newCounter);
    await this.fortress.record({
      type: "admin.passkey.step-up", subjectId: input.subjectId, credentialId: credential.credentialId,
      at: now.toISOString(), outcome: "success", reason: input.action,
    });
  }

  async finishAuthentication(input: { challengeId: string; credentialId: string; response: unknown }, now = new Date()): Promise<{ cookie: string; expiresAt: string }> {
    const challenge = await this.challenges.consume(input.challengeId, "authentication", now.toISOString());
    if (!challenge) throw new Error("Authentication challenge is invalid, expired, or already used");
    const responseId = input.response && typeof input.response === "object" && "id" in input.response
      ? String((input.response as { id: unknown }).id) : "";
    if (!responseId || responseId !== input.credentialId) throw new Error("Passkey response credential ID does not match the selected credential");
    const credential = await this.credentials.getByCredentialId(input.credentialId);
    if (!credential || credential.revokedAt) throw new Error("Passkey credential is unavailable");
    const principal = await this.principals.get(credential.subjectId);
    if (!principal || principal.status !== "active" || !principal.roles.includes("owner")) throw new Error("Administrator identity is not active");
    if (!(await this.fortress.allow({ subjectId: principal.subjectId, action: "admin:login", credentialId: credential.credentialId }))) {
      await this.fortress.record({ type: "admin.passkey.authentication", subjectId: principal.subjectId, credentialId: credential.credentialId, at: now.toISOString(), outcome: "failure", reason: "fortress_denied" });
      throw new Error("FORTRESS denied administrator authentication");
    }
    const result = await this.verifier.verifyAuthentication({
      response: input.response, credential, expectedChallenge: challenge.challenge,
      expectedOrigin: this.config.origin, expectedRpId: this.config.rpId,
    });
    if (!result.verified || !result.userVerified || result.newCounter < credential.counter) {
      await this.fortress.record({ type: "admin.passkey.authentication", subjectId: principal.subjectId, credentialId: credential.credentialId, at: now.toISOString(), outcome: "failure", reason: "assertion_invalid" });
      throw new Error("Passkey assertion verification failed");
    }
    await this.credentials.updateCounter(credential.id, result.newCounter);
    const token = random(32);
    const expiresAt = new Date(now.getTime() + this.config.sessionTtlSeconds * 1000).toISOString();
    await this.sessions.create({ subjectId: principal.subjectId, credentialId: credential.credentialId, tokenHash: await sha256(token), createdAt: now.toISOString(), expiresAt });
    await this.fortress.record({ type: "admin.passkey.authentication", subjectId: principal.subjectId, credentialId: credential.credentialId, at: now.toISOString(), outcome: "success" });
    const cookieName = this.config.cookieName ?? "__Host-izakhono_admin";
    return { cookie: `${cookieName}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Expires=${new Date(expiresAt).toUTCString()}`, expiresAt };
  }

  async revokeCredential(subjectId: string, credentialRecordId: string, now = new Date()): Promise<void> {
    const principal = await this.requireActiveOwner(subjectId);
    if (!principal.roles.includes("owner") || !(await this.fortress.allow({ subjectId, action: "admin:passkey:revoke" }))) throw new Error("FORTRESS denied credential revocation");
    const inventory = await this.credentials.listForSubject(subjectId);
    const owned = inventory.find(item => item.id === credentialRecordId);
    if (!owned || owned.revokedAt) throw new Error("Credential not found or already revoked");
    if (inventory.filter(item => !item.revokedAt).length <= 1) {
      throw new Error("The final active trusted passkey cannot be revoked; enroll and verify another device first");
    }
    // Invalidate every session issued by this device before disabling its credential.
    // If session revocation fails, do not report the credential as safely revoked.
    await this.sessions.revokeByCredentialId(owned.credentialId, now.toISOString());
    await this.credentials.revoke(owned.id, now.toISOString());
    await this.fortress.record({ type: "admin.passkey.revocation", subjectId, credentialId: owned.credentialId, at: now.toISOString(), outcome: "success" });
  }

  private async requireActiveOwner(subjectId: string): Promise<AdminPrincipal> {
    const principal = await this.principals.get(subjectId);
    if (!principal || principal.status !== "active") throw new Error("Administrator identity is not active");
    return principal;
  }

  private newChallenge(purpose: PasskeyPurpose, subjectId: string | undefined, now: Date, action?: string): PasskeyChallenge {
    const ttl = this.config.challengeTtlSeconds ?? 300;
    if (!Number.isInteger(ttl) || ttl < 60 || ttl > 600) throw new Error("Challenge lifetime must be between 60 and 600 seconds");
    return {
      id: "ch_" + random(16), challenge: random(32), purpose, subjectId, action,
      expiresAt: new Date(now.getTime() + ttl * 1000).toISOString(),
    };
  }
}
