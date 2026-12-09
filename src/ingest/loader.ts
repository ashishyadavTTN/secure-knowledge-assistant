/** Load the knowledge base directory into searchable chunks. */

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { parseDocument, splitSections, type ParsedDocument } from "./parser.ts";
import type { Chunk } from "./types.ts";

/**
 * Return chunks for every current document in `dataDir`.
 *
 * Only the top-level `*.md` files in `dataDir` are read. Subfolders and other file types are
 * ignored, so nothing outside the knowledge base folder (for example an evaluation answer key)
 * can be indexed by accident.
 */
export function loadKnowledgeBase(dataDir: string, splitLevel = 2): Chunk[] {
  const files = readdirSync(dataDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => entry.name)
    .sort(compareText);
  if (files.length === 0) {
    throw new Error(`no .md files found in ${dataDir}`);
  }

  const documents = selectCurrentVersions(files.map((name) => parseDocument(join(dataDir, name))));

  const chunks: Chunk[] = [];
  for (const doc of documents) {
    splitSections(doc.body, splitLevel).forEach((section, position) => {
      chunks.push({
        chunkId: `${doc.docId}:${String(position + 1).padStart(3, "0")}`,
        docId: doc.docId,
        title: doc.title,
        team: doc.team,
        date: doc.date,
        version: doc.version,
        sectionId: section.sectionId,
        sectionPath: section.sectionPath,
        text: section.text,
      });
    });
  }
  return chunks;
}

/** Keep only `status: current` documents, and the highest version of each `docId`. */
export function selectCurrentVersions(documents: readonly ParsedDocument[]): ParsedDocument[] {
  const latest = new Map<string, ParsedDocument>();
  for (const doc of documents) {
    if (doc.status !== "current") continue;
    const existing = latest.get(doc.docId);
    if (existing === undefined) {
      latest.set(doc.docId, doc);
      continue;
    }
    const order = compareVersions(doc.version, existing.version);
    if (order > 0) {
      latest.set(doc.docId, doc);
    } else if (order === 0) {
      throw new Error(`two current documents share doc_id ${doc.docId} v${doc.version}`);
    }
  }
  return [...latest.values()].sort((a, b) => compareText(a.docId, b.docId));
}

function compareVersions(a: string, b: string): number {
  const left = versionKey(a);
  const right = versionKey(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

function versionKey(version: string): number[] {
  return version.split(".").map((part) => {
    const value = Number.parseInt(part, 10);
    if (Number.isNaN(value)) throw new Error(`invalid version '${version}'`);
    return value;
  });
}

/** Plain code-unit ordering, so results do not depend on the machine's locale. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
