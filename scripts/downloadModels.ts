/**
 * Download the embedding and reranking models into data/model_cache.
 *
 * The Docker build runs this once so the container starts without a download. It is also safe to
 * run by hand: models already in the cache are not fetched again.
 */

import { TransformersEmbedder, TransformersReranker } from "../src/retrieval/models.ts";

await TransformersEmbedder.create();
await TransformersReranker.create();
console.log("Models are in data/model_cache.");
