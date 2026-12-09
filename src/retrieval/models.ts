/** Model wrappers: local ONNX embedding and cross-encoder reranking through transformers.js. */

import { join } from "node:path";
import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
  pipeline,
  type PreTrainedModel,
  type PreTrainedTokenizer,
} from "@huggingface/transformers";
import { ROOT } from "../paths.ts";
import type { Embedder } from "./dense.ts";
import type { Reranker } from "./service.ts";

export const DEFAULT_EMBEDDING_MODEL = "Xenova/bge-small-en-v1.5";
export const DEFAULT_RERANKER_MODEL = "Xenova/ms-marco-MiniLM-L-6-v2";
export const DEFAULT_CACHE_DIR = join(ROOT, "data", "model_cache");

const EMBED_BATCH = 16;
const RERANK_BATCH = 8;

type Extractor = (
  texts: string[],
  options: { pooling: "cls"; normalize: boolean },
) => Promise<{ data: Float32Array; dims: number[] }>;

export class TransformersEmbedder implements Embedder {
  readonly #extract: Extractor;

  private constructor(extract: Extractor) {
    this.#extract = extract;
  }

  static async create(modelName = DEFAULT_EMBEDDING_MODEL, cacheDir = DEFAULT_CACHE_DIR): Promise<TransformersEmbedder> {
    // The 8-bit quantized BGE model, with CLS pooling, matches the model used in the Python build.
    const extractor = await pipeline("feature-extraction", modelName, { dtype: "q8", cache_dir: cacheDir });
    return new TransformersEmbedder(extractor as unknown as Extractor);
  }

  async embedPassages(texts: readonly string[]): Promise<Float32Array[]> {
    const vectors: Float32Array[] = [];
    for (let start = 0; start < texts.length; start += EMBED_BATCH) {
      vectors.push(...(await this.#embedBatch(texts.slice(start, start + EMBED_BATCH))));
    }
    return vectors;
  }

  async embedQuery(text: string): Promise<Float32Array> {
    const [vector] = await this.#embedBatch([text]);
    if (vector === undefined) throw new Error("embedding model returned no vector");
    return vector;
  }

  async #embedBatch(texts: string[]): Promise<Float32Array[]> {
    const output = await this.#extract(texts, { pooling: "cls", normalize: true });
    const width = output.dims[output.dims.length - 1] ?? 0;
    return texts.map((_, row) => output.data.slice(row * width, (row + 1) * width));
  }
}

export class TransformersReranker implements Reranker {
  readonly #tokenizer: PreTrainedTokenizer;
  readonly #model: PreTrainedModel;

  private constructor(tokenizer: PreTrainedTokenizer, model: PreTrainedModel) {
    this.#tokenizer = tokenizer;
    this.#model = model;
  }

  static async create(modelName = DEFAULT_RERANKER_MODEL, cacheDir = DEFAULT_CACHE_DIR): Promise<TransformersReranker> {
    const tokenizer = await AutoTokenizer.from_pretrained(modelName, { cache_dir: cacheDir });
    // Full-precision weights, so scores sit on the scale the refusal threshold was calibrated on.
    const model = await AutoModelForSequenceClassification.from_pretrained(modelName, {
      dtype: "fp32",
      cache_dir: cacheDir,
    });
    return new TransformersReranker(tokenizer, model);
  }

  async score(query: string, passages: readonly string[]): Promise<number[]> {
    const scores: number[] = [];
    for (let start = 0; start < passages.length; start += RERANK_BATCH) {
      const batch = passages.slice(start, start + RERANK_BATCH);
      const inputs = this.#tokenizer(new Array<string>(batch.length).fill(query), {
        text_pair: [...batch],
        padding: true,
        truncation: true,
      });
      const output = (await this.#model(inputs)) as { logits: { data: Float32Array } };
      scores.push(...Array.from(output.logits.data).slice(0, batch.length));
    }
    return scores;
  }
}
