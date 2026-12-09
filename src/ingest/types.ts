/** Data types for the ingestion pipeline. */

/** Team tags that a document may carry. "all" documents are visible to every key. */
export const ALLOWED_TEAMS: ReadonlySet<string> = new Set(["hr", "finance", "all"]);

/** A section of a document, with the metadata needed for access control and citation. */
export interface Chunk {
  readonly chunkId: string;
  readonly docId: string;
  readonly title: string;
  readonly team: string;
  readonly date: string;
  readonly version: string;
  readonly sectionId: string;
  readonly sectionPath: string;
  readonly text: string;
}
