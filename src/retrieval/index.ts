/** Retrieval: hybrid keyword and vector search with team pre-filtering and reranking. */

import type { Chunk } from "../ingest/types.ts";
import { TransformersEmbedder, TransformersReranker, DEFAULT_CACHE_DIR } from "./models.ts";
import { Retriever } from "./service.ts";

export { DenseIndex, type Embedder } from "./dense.ts";
export { reciprocalRankFusion } from "./fusion.ts";
export { LexicalIndex } from "./lexical.ts";
export { Retriever, type Reranker, type SearchHit, type Searcher } from "./service.ts";
export { indexedText, keywordMatchQuery } from "./text.ts";

/** Retriever backed by the local embedding and reranking models. */
export async function buildDefaultRetriever(
  chunks: readonly Chunk[],
  cacheDir: string = DEFAULT_CACHE_DIR,
): Promise<Retriever> {
  const embedder = await TransformersEmbedder.create(undefined, cacheDir);
  const reranker = await TransformersReranker.create(undefined, cacheDir);
  return Retriever.create(chunks, embedder, reranker);
}
