/** Test doubles shared by the retrieval and agent tests. They need no models and no network. */

import { crc32 } from "node:zlib";
import type { Chunk } from "../src/ingest/types.ts";
import type { ChatModel } from "../src/llm/client.ts";
import type { Embedder } from "../src/retrieval/dense.ts";
import type { Reranker, SearchHit, Searcher } from "../src/retrieval/service.ts";

export function makeChunk(chunkId: string, team: string, text: string, section = "Section"): Chunk {
  return {
    chunkId,
    docId: chunkId.split(":")[0] as string,
    title: "Doc",
    team,
    date: "2026-01-01",
    version: "1.0",
    sectionId: section.toLowerCase(),
    sectionPath: section,
    text,
  };
}

function tokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

function vector(text: string, dim = 64): Float32Array {
  const result = new Float32Array(dim);
  for (const token of tokens(text)) {
    const slot = crc32(token) % dim;
    result[slot] = (result[slot] ?? 0) + 1;
  }
  return result;
}

function words(text: string): Set<string> {
  return new Set(tokens(text));
}

function shareAWord(query: string, passage: string): number {
  const queryWords = words(query);
  let shared = 0;
  for (const word of words(passage)) {
    if (queryWords.has(word)) shared += 1;
  }
  return shared;
}

/** Deterministic bag-of-words vectors. */
export class FakeEmbedder implements Embedder {
  async embedPassages(texts: readonly string[]): Promise<Float32Array[]> {
    return texts.map((text) => vector(text));
  }

  async embedQuery(text: string): Promise<Float32Array> {
    return vector(text);
  }
}

/** Scores by word overlap and records every passage it was asked to score. */
export class RecordingReranker implements Reranker {
  readonly seen: string[] = [];

  async score(query: string, passages: readonly string[]): Promise<number[]> {
    this.seen.push(...passages);
    return passages.map((passage) => shareAWord(query, passage));
  }
}

/**
 * Gives a clearly high score when the passage shares a word with the query, else clearly low.
 *
 * The high and low values are on the same scale as the real reranker's (about +9 and -9).
 */
export class OverlapReranker implements Reranker {
  async score(query: string, passages: readonly string[]): Promise<number[]> {
    return passages.map((passage) => (shareAWord(query, passage) > 0 ? 9 : -9));
  }
}

/** Returns canned replies in order and records every call. Fails if it runs out of replies. */
export class ScriptedChatModel implements ChatModel {
  readonly calls: [system: string, user: string][] = [];
  readonly #replies: string[];

  constructor(replies: readonly string[]) {
    this.#replies = [...replies];
  }

  async complete(system: string, user: string): Promise<string> {
    this.calls.push([system, user]);
    const reply = this.#replies.shift();
    if (reply === undefined) throw new Error("unexpected LLM call");
    return reply;
  }
}

/** Returns canned hits in order and records each query and team set. */
export class ScriptedSearcher implements Searcher {
  readonly queries: [query: string, teams: ReadonlySet<string>][] = [];
  readonly #responses: SearchHit[][];

  constructor(responses: readonly (readonly SearchHit[])[]) {
    this.#responses = responses.map((hits) => [...hits]);
  }

  async search(query: string, allowedTeams: ReadonlySet<string>, topK = 5): Promise<SearchHit[]> {
    this.queries.push([query, allowedTeams]);
    const hits = this.#responses.shift();
    if (hits === undefined) throw new Error("unexpected search call");
    return hits.slice(0, topK);
  }
}
