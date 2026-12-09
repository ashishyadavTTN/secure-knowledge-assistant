/**
 * Visibility-filtered views of the knowledge base: source listing and section lookup.
 *
 * Both functions only return chunks the principal may read. A restricted document and a missing one
 * produce the same result (an empty list entry, or null), so existence is never revealed.
 */

import type { Chunk } from "../ingest/types.ts";
import type { Principal } from "./principal.ts";

export interface SourceInfo {
  readonly docId: string;
  readonly title: string;
  readonly team: string;
  readonly version: string;
  readonly date: string;
}

export function listSources(chunks: readonly Chunk[], principal: Principal): SourceInfo[] {
  const sources = new Map<string, SourceInfo>();
  for (const chunk of chunks) {
    if (principal.allowedTeams.has(chunk.team) && !sources.has(chunk.docId)) {
      sources.set(chunk.docId, {
        docId: chunk.docId,
        title: chunk.title,
        team: chunk.team,
        version: chunk.version,
        date: chunk.date,
      });
    }
  }
  return [...sources.values()].sort((a, b) => (a.docId < b.docId ? -1 : a.docId > b.docId ? 1 : 0));
}

/** Return the section if it exists and the principal may read it, otherwise null. */
export function getSection(
  chunks: readonly Chunk[],
  principal: Principal,
  docId: string,
  sectionId: string,
): Chunk | null {
  for (const chunk of chunks) {
    if (chunk.docId === docId && chunk.sectionId === sectionId && principal.allowedTeams.has(chunk.team)) {
      return chunk;
    }
  }
  return null;
}
