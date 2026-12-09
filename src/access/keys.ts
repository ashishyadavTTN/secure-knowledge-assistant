/** API key store. Keys are random tokens. Only their SHA-256 hashes are stored, never the keys. */

import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isKnownTeam, principalForTeam, type Principal } from "./principal.ts";

export const KEY_PREFIX = "ska_";
const KEY_ID_LENGTH = 12;

function digest(rawKey: string): string {
  return createHash("sha256").update(rawKey, "utf-8").digest("hex");
}

/** Short, non-secret identifier for a key. Used to revoke keys and in logs. */
export function keyIdFor(rawKey: string): string {
  return digest(rawKey).slice(0, KEY_ID_LENGTH);
}

export class ApiKeyStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    // The API, the MCP server and the key script can use the same file at the same time.
    this.#db.exec("PRAGMA busy_timeout = 5000");
    this.#db.exec(
      "CREATE TABLE IF NOT EXISTS api_keys (" +
        " key_hash TEXT PRIMARY KEY," +
        " key_id TEXT UNIQUE NOT NULL," +
        " team TEXT NOT NULL," +
        " status TEXT NOT NULL CHECK (status IN ('active', 'revoked'))," +
        " created_at TEXT NOT NULL)",
    );
  }

  close(): void {
    this.#db.close();
  }

  /** Create a key for `team` and return it. The raw key is not stored, so keep it now. */
  createKey(team: string): string {
    if (!isKnownTeam(team)) {
      throw new Error(`unknown team '${team}'`);
    }
    const rawKey = KEY_PREFIX + randomBytes(32).toString("base64url");
    this.#db
      .prepare(
        "INSERT INTO api_keys (key_hash, key_id, team, status, created_at) VALUES (?, ?, ?, 'active', ?)",
      )
      .run(digest(rawKey), keyIdFor(rawKey), team, new Date().toISOString());
    return rawKey;
  }

  /**
   * Return the caller's principal, or null for a missing, unknown, or revoked key.
   *
   * All three cases return null, so the caller cannot tell them apart.
   */
  authenticate(rawKey: string | null | undefined): Principal | null {
    if (!rawKey || !rawKey.startsWith(KEY_PREFIX)) return null;
    const row = this.#db
      .prepare("SELECT key_id, team, status FROM api_keys WHERE key_hash = ?")
      .get(digest(rawKey));
    if (row === undefined || row["status"] !== "active") return null;
    return principalForTeam(String(row["key_id"]), String(row["team"]));
  }

  revoke(keyId: string): boolean {
    const result = this.#db
      .prepare("UPDATE api_keys SET status = 'revoked' WHERE key_id = ? AND status = 'active'")
      .run(keyId);
    return Number(result.changes) > 0;
  }
}
