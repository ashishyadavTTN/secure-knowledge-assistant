/**
 * Hybrid retrieval: keyword + vector search, fused, then reranked.
 *
 * Every stage receives the caller's allowed teams and only ever sees chunks from those teams.
 * Access is decided here by the team set passed in, never by the query text.
 */

import type { Chunk } from "../ingest/types.ts";
import { DenseIndex, type Embedder } from "./dense.ts";
import { reciprocalRankFusion } from "./fusion.ts";
import { LexicalIndex } from "./lexical.ts";
import { indexedText } from "./text.ts";

export interface Reranker {
  score(query: string, passages: readonly string[]): Promise<number[]>;
}

export interface SearchHit {
  readonly chunk: Chunk;
  /** Reranker relevance score, higher is more relevant. */
  readonly score: number;
}

/** Anything that can answer a team-scoped search. The agent and the servers depend on this. */
export interface Searcher {
  search(query: string, allowedTeams: ReadonlySet<string>, topK?: number): Promise<SearchHit[]>;
}

export class Retriever implements Searcher {
  readonly #chunksById: ReadonlyMap<string, Chunk>;
  readonly #lexical: LexicalIndex;
  readonly #dense: DenseIndex;
  readonly #reranker: Reranker;
  readonly #candidates: number;

  private constructor(
    chunks: readonly Chunk[],
    lexical: LexicalIndex,
    dense: DenseIndex,
    reranker: Reranker,
    candidates: number,
  ) {
    this.#chunksById = new Map(chunks.map((chunk) => [chunk.chunkId, chunk]));
    this.#lexical = lexical;
    this.#dense = dense;
    this.#reranker = reranker;
    this.#candidates = candidates;
  }

  static async create(
    chunks: readonly Chunk[],
    embedder: Embedder,
    reranker: Reranker,
    candidates = 20,
  ): Promise<Retriever> {
    const lexical = new LexicalIndex(chunks);
    const dense = await DenseIndex.create(chunks, embedder);
    return new Retriever(chunks, lexical, dense, reranker, candidates);
  }

  async search(query: string, allowedTeams: ReadonlySet<string>, topK = 5): Promise<SearchHit[]> {
    if (allowedTeams.size === 0 || topK <= 0 || query.trim() === "") return [];

    const lexicalIds = this.#lexical.search(query, allowedTeams, this.#candidates);
    const denseIds = await this.#dense.search(query, allowedTeams, this.#candidates);
    const fusedIds = reciprocalRankFusion([lexicalIds, denseIds]).slice(0, this.#candidates);

    // Defence in depth: drop anything outside the allowed teams before it is scored.
    const chunks = fusedIds
      .map((chunkId) => this.#chunksById.get(chunkId))
      .filter((chunk): chunk is Chunk => chunk !== undefined && allowedTeams.has(chunk.team));
    if (chunks.length === 0) return [];

    const scores = await this.#reranker.score(query, chunks.map(indexedText));
    return chunks
      .map((chunk, position) => ({ chunk, score: scores[position] ?? Number.NEGATIVE_INFINITY }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}
