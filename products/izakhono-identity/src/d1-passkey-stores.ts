import type { AdminSessionLookup } from "./admin-session";
import type {
  AdminPrincipal, AdminSessionStore, ChallengeStore, CredentialStore,
  PasskeyChallenge, PasskeyCredential, PasskeyPurpose, PrincipalDirectory,
} from "./admin-passkeys";

export interface IzakhonoD1Database {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T = Record<string, unknown>>(): Promise<T | null>;
      run(): Promise<{ success?: boolean; meta?: { changes?: number } }>;
      all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
    };
  };
}

type ChallengeRow = { id:string; challenge:string; purpose:PasskeyPurpose; subject_id:string|null; expires_at:string; action:string|null };
type CredentialRow = { id:string; subject_id:string; credential_id:string; public_key:ArrayBuffer|Uint8Array; sign_count:number; transports_json:string|null; created_at:string; revoked_at:string|null };

function bytes(value: ArrayBuffer | Uint8Array): Uint8Array {
  return value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value);
}

export class D1PasskeyStores implements ChallengeStore, CredentialStore, AdminSessionStore, AdminSessionLookup, PrincipalDirectory {
  constructor(private readonly db: IzakhonoD1Database) {}

  async put(record: PasskeyChallenge): Promise<void> {
    await this.db.prepare(
      "INSERT INTO izakhono_admin_passkey_challenges(id,challenge,purpose,subject_id,expires_at,created_at,action) VALUES(?,?,?,?,?,?,?)",
    ).bind(record.id,record.challenge,record.purpose,record.subjectId ?? null,record.expiresAt,new Date().toISOString(),record.action ?? null).run();
  }

  async consume(id: string, purpose: PasskeyPurpose, now: string): Promise<PasskeyChallenge | null> {
    // One DELETE ... RETURNING statement makes challenge consumption atomic and single-use.
    const row = await this.db.prepare(
      "DELETE FROM izakhono_admin_passkey_challenges WHERE id=? AND purpose=? AND expires_at>? RETURNING id,challenge,purpose,subject_id,expires_at,action",
    ).bind(id,purpose,now).first<ChallengeRow>();
    return row ? { id:row.id, challenge:row.challenge, purpose:row.purpose, subjectId:row.subject_id ?? undefined, expiresAt:row.expires_at, action:row.action ?? undefined } : null;
  }

  async getByCredentialId(credentialId: string): Promise<PasskeyCredential | null> {
    const row = await this.db.prepare(
      "SELECT id,subject_id,credential_id,public_key,sign_count,transports_json,created_at,revoked_at FROM izakhono_admin_passkey_credentials WHERE credential_id=?",
    ).bind(credentialId).first<CredentialRow>();
    return row ? this.mapCredential(row) : null;
  }

  async listForSubject(subjectId: string): Promise<PasskeyCredential[]> {
    // D1's basic API has no cursor contract in this adapter; bounded owner device inventory.
    const rows = await this.db.prepare(
      "SELECT id,subject_id,credential_id,public_key,sign_count,transports_json,created_at,revoked_at FROM izakhono_admin_passkey_credentials WHERE subject_id=? ORDER BY created_at DESC",
    ).bind(subjectId).all<CredentialRow>();
    return (rows.results ?? []).map(row => this.mapCredential(row));
  }

  async insert(record: PasskeyCredential): Promise<void> {
    await this.db.prepare(
      "INSERT INTO izakhono_admin_passkey_credentials(id,subject_id,credential_id,public_key,sign_count,transports_json,created_at,revoked_at) VALUES(?,?,?,?,?,?,?,NULL)",
    ).bind(record.id,record.subjectId,record.credentialId,record.publicKey,record.counter,JSON.stringify(record.transports ?? []),record.createdAt).run();
  }

  async updateCounter(id: string, counter: number): Promise<void> {
    const result = await this.db.prepare(
      "UPDATE izakhono_admin_passkey_credentials SET sign_count=? WHERE id=? AND revoked_at IS NULL AND sign_count<=?",
    ).bind(counter,id,counter).run();
    if (result.meta?.changes !== 1) throw new Error("Credential counter update was rejected; re-check credential state");
  }

  async revoke(id: string, at: string): Promise<void> {
    const result = await this.db.prepare(
      "UPDATE izakhono_admin_passkey_credentials SET revoked_at=? WHERE id=? AND revoked_at IS NULL",
    ).bind(at,id).run();
    if (result.meta?.changes !== 1) throw new Error("Credential revocation was not applied");
  }

  async create(input: { subjectId:string; credentialId:string; tokenHash:string; createdAt:string; expiresAt:string }): Promise<void> {
    await this.db.prepare(
      "INSERT INTO izakhono_admin_sessions(id,subject_id,credential_id,token_hash,created_at,expires_at,last_seen_at,revoked_at) VALUES(?,?,?,?,?,?,?,NULL)",
    ).bind("ses_"+crypto.randomUUID().replace(/-/g,""),input.subjectId,input.credentialId,input.tokenHash,input.createdAt,input.expiresAt,input.createdAt).run();
  }

  async revokeByCredentialId(credentialId: string, at: string): Promise<void> {
    await this.db.prepare("UPDATE izakhono_admin_sessions SET revoked_at=? WHERE credential_id=? AND revoked_at IS NULL").bind(at,credentialId).run();
  }

  async resolveByTokenHash(tokenHash: string, now: string, idleCutoff: string): Promise<AdminPrincipal | null> {
    const row = await this.db.prepare(
      "UPDATE izakhono_admin_sessions SET last_seen_at=? WHERE token_hash=? AND revoked_at IS NULL AND expires_at>? AND last_seen_at>? AND EXISTS (SELECT 1 FROM izakhono_admin_passkey_credentials c WHERE c.credential_id=izakhono_admin_sessions.credential_id AND c.revoked_at IS NULL) RETURNING subject_id",
    ).bind(now,tokenHash,now,idleCutoff).first<{subject_id:string}>();
    return row ? this.get(row.subject_id) : null;
  }

  async revokeByTokenHash(tokenHash: string, at: string): Promise<void> {
    await this.db.prepare("UPDATE izakhono_admin_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL").bind(at,tokenHash).run();
  }

  async get(subjectId: string): Promise<AdminPrincipal | null> {
    const row = await this.db.prepare(
      "SELECT subject_id,status,roles_json FROM izakhono_admin_principals WHERE subject_id=?",
    ).bind(subjectId).first<{subject_id:string;status:AdminPrincipal["status"];roles_json:string}>();
    if (!row) return null;
    let roles: unknown;
    try { roles = JSON.parse(row.roles_json); } catch { return null; }
    if (!Array.isArray(roles) || !roles.every(role => typeof role === "string")) return null;
    return { subjectId:row.subject_id, status:row.status, roles };
  }

  private mapCredential(row: CredentialRow): PasskeyCredential {
    let transports: string[] = [];
    try {
      const parsed = row.transports_json ? JSON.parse(row.transports_json) : [];
      if (Array.isArray(parsed)) transports = parsed.filter((item): item is string => typeof item === "string");
    } catch { /* malformed optional transport hints are ignored */ }
    return {
      id:row.id, subjectId:row.subject_id, credentialId:row.credential_id,
      publicKey:bytes(row.public_key), counter:row.sign_count, transports,
      createdAt:row.created_at, revokedAt:row.revoked_at ?? undefined,
    };
  }
}
