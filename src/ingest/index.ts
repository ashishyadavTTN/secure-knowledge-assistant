/** Ingestion: parse Markdown knowledge-base files into team-tagged chunks. */

export { ALLOWED_TEAMS, type Chunk } from "./types.ts";
export { parseDocument, splitSections, type ParsedDocument, type Section } from "./parser.ts";
export { loadKnowledgeBase, selectCurrentVersions } from "./loader.ts";
