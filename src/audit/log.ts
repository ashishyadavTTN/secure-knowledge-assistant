/** Audit log. One row per call. It never stores raw API keys or document text. */

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface AuditEntry {
  readonly ts: string;
  readonly keyId: string | null;
  readonly team: string | null;
  readonly tool: string;
  readonly query: string;
  readonly outcome: string;
}

export interface AuditRecord {
  readonly keyId: string | null;
  readonly team: string | null;
  readonly tool: string;
  readonly query: string;
  readonly outcome: string;
}

export class AuditLog {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#db.exec("PRAGMA busy_timeout = 5000");
    this.#db.exec(
      "CREATE TABLE IF NOT EXISTS audit_log (" +
        " id INTEGER PRIMARY KEY," +
        " ts TEXT NOT NULL," +
        " key_id TEXT," +
        " team TEXT," +
        " tool TEXT NOT NULL," +
        " query TEXT NOT NULL," +
        " outcome TEXT NOT NULL)",
    );
  }

  close(): void {
    this.#db.close();
  }

  record(entry: AuditRecord): void {
    this.#db
      .prepare("INSERT INTO audit_log (ts, key_id, team, tool, query, outcome) VALUES (?, ?, ?, ?, ?, ?)")
      .run(new Date().toISOString(), entry.keyId, entry.team, entry.tool, entry.query, entry.outcome);
  }

  entries(): AuditEntry[] {
    const rows = this.#db
      .prepare("SELECT ts, key_id, team, tool, query, outcome FROM audit_log ORDER BY id")
      .all();
    return rows.map((row) => ({
      ts: String(row["ts"]),
      keyId: row["key_id"] === null ? null : String(row["key_id"]),
      team: row["team"] === null ? null : String(row["team"]),
      tool: String(row["tool"]),
      query: String(row["query"]),
      outcome: String(row["outcome"]),
    }));
  }
}
