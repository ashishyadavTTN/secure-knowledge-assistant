/** Embedding (vector) search over chunks, with a team pre-filter. */

import type { Chunk } from "../ingest/types.ts";
import { indexedText } from "./text.ts";

export interface Embedder {
  embedPassages(texts: readonly string[]): Promise<Float32Array[]>;
  embedQuery(text: string): Promise<Float32Array>;
}

export class DenseIndex {
  readonly #embedder: Embedder;
  readonly #chunkIds: readonly string[];
  readonly #teams: readonly string[];
  readonly #vectors: readonly Float32Array[];

  private constructor(embedder: Embedder, chunks: readonly Chunk[], vectors: readonly Float32Array[]) {
    this.#embedder = embedder;
    this.#chunkIds = chunks.map((chunk) => chunk.chunkId);
    this.#teams = chunks.map((chunk) => chunk.team);
    this.#vectors = vectors.map(normalize);
  }

  static async create(chunks: readonly Chunk[], embedder: Embedder): Promise<DenseIndex> {
    const vectors = await embedder.embedPassages(chunks.map(indexedText));
    if (vectors.length !== chunks.length) {
      throw new Error("embedder returned the wrong number of vectors");
    }
    return new DenseIndex(embedder, chunks, vectors);
  }

  /** Return up to `limit` chunk IDs, most similar first, from the allowed teams only. */
  async search(query: string, allowedTeams: ReadonlySet<string>, limit: number): Promise<string[]> {
    if (allowedTeams.size === 0 || this.#chunkIds.length === 0) return [];
    // Restrict to allowed rows before scoring and ranking.
    const rows: number[] = [];
    this.#teams.forEach((team, row) => {
      if (allowedTeams.has(team)) rows.push(row);
    });
    if (rows.length === 0) return [];

    const queryVector = normalize(await this.#embedder.embedQuery(query));
    const scored = rows.map((row) => ({ row, score: dot(this.#vectors[row] as Float32Array, queryVector) }));
    // Array.prototype.sort is stable, so equal scores keep their original order.
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, Math.max(0, limit)).map(({ row }) => this.#chunkIds[row] as string);
  }
}

function normalize(vector: Float32Array): Float32Array {
  let sum = 0;
  for (const value of vector) sum += value * value;
  const norm = Math.sqrt(sum) || 1;
  return vector.map((value) => value / norm);
}

function dot(a: Float32Array, b: Float32Array): number {
  let total = 0;
  for (let index = 0; index < a.length; index += 1) {
    total += (a[index] ?? 0) * (b[index] ?? 0);
  }
  return total;
}
