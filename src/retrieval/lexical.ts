/** Keyword (BM25) search over chunks, using SQLite FTS5 in memory. */

import { DatabaseSync } from "node:sqlite";
import type { Chunk } from "../ingest/types.ts";
import { indexedText, keywordMatchQuery } from "./text.ts";

export class LexicalIndex {
  readonly #db: DatabaseSync;

  constructor(chunks: Iterable<Chunk>) {
    this.#db = new DatabaseSync(":memory:");
    this.#db.exec("CREATE VIRTUAL TABLE chunks_fts USING fts5(chunk_id UNINDEXED, team UNINDEXED, body)");
    const insert = this.#db.prepare("INSERT INTO chunks_fts (chunk_id, team, body) VALUES (?, ?, ?)");
    for (const chunk of chunks) {
      insert.run(chunk.chunkId, chunk.team, indexedText(chunk));
    }
  }

  /** Return up to `limit` chunk IDs, best first, from the allowed teams only. */
  search(query: string, allowedTeams: ReadonlySet<string>, limit: number): string[] {
    const match = keywordMatchQuery(query);
    if (match === null || allowedTeams.size === 0) return [];
    // Team filtering happens in SQL, so chunks outside the allowed teams are never ranked.
    const teams = [...allowedTeams].sort();
    const placeholders = teams.map(() => "?").join(", ");
    const rows = this.#db
      .prepare(
        "SELECT chunk_id FROM chunks_fts " +
          `WHERE chunks_fts MATCH ? AND team IN (${placeholders}) ` +
          `ORDER BY bm25(chunks_fts) LIMIT ${Math.max(0, Math.trunc(limit))}`,
      )
      .all(match, ...teams);
    return rows.map((row) => String(row["chunk_id"]));
  }
}
