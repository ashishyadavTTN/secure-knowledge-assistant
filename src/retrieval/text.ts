/** Shared text helpers for retrieval. */

import type { Chunk } from "../ingest/types.ts";

const TOKEN = /[a-z0-9]+/g;
const STOPWORDS: ReadonlySet<string> = new Set([
  "a",
  "about",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "can",
  "do",
  "does",
  "for",
  "from",
  "how",
  "i",
  "in",
  "is",
  "it",
  "me",
  "my",
  "of",
  "on",
  "or",
  "our",
  "the",
  "to",
  "what",
  "when",
  "which",
  "who",
  "with",
  "you",
  "your",
]);

/**
 * The text that is embedded, reranked and keyword-indexed for a chunk.
 *
 * The document title and section path are included so that a query such as "leave policy"
 * can match a section that does not repeat those words in its body.
 */
export function indexedText(chunk: Chunk): string {
  return `${chunk.title} > ${chunk.sectionPath}\n${chunk.text}`;
}

/**
 * Turn free text into a safe FTS5 MATCH expression (OR of quoted terms).
 *
 * Punctuation is dropped, so user input can never break the query syntax. Common stopwords
 * are removed unless the query contains nothing else.
 */
export function keywordMatchQuery(query: string): string | null {
  const tokens = query.toLowerCase().match(TOKEN) ?? [];
  if (tokens.length === 0) return null;
  const content = tokens.filter((token) => !STOPWORDS.has(token));
  const terms = [...new Set(content.length > 0 ? content : tokens)];
  return terms.map((term) => `"${term}"`).join(" OR ");
}
