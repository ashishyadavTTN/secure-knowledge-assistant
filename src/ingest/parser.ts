/** Parse a knowledge-base Markdown file: YAML front matter and section splitting. */

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { parse as parseYaml } from "yaml";
import { ALLOWED_TEAMS } from "./types.ts";

const REQUIRED_FIELDS = ["doc_id", "title", "team", "date", "version", "status"] as const;

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/;
const HEADING = /^(#{1,6})\s+(.+?)\s*$/;

export interface ParsedDocument {
  readonly docId: string;
  readonly title: string;
  readonly team: string;
  readonly date: string;
  readonly version: string;
  readonly status: string;
  readonly sourceFile: string;
  readonly body: string;
}

export interface Section {
  readonly sectionId: string;
  readonly sectionPath: string;
  readonly text: string;
}

/** Read one Markdown file and validate its front matter. */
export function parseDocument(path: string): ParsedDocument {
  const name = basename(path);
  const text = readFileSync(path, "utf-8");
  const match = FRONT_MATTER.exec(text);
  if (match === null) {
    throw new Error(`${name}: missing YAML front matter`);
  }

  // The failsafe schema keeps every value a string, so "2.0" stays "2.0" and dates stay text.
  const front: unknown = parseYaml(match[1] ?? "", { schema: "failsafe" }) ?? {};
  if (typeof front !== "object" || front === null || Array.isArray(front)) {
    throw new Error(`${name}: front matter must be a mapping`);
  }
  const fields = front as Record<string, unknown>;

  const missing = REQUIRED_FIELDS.filter((field) => !(field in fields));
  if (missing.length > 0) {
    throw new Error(`${name}: missing front matter fields: ${missing.join(", ")}`);
  }

  const team = String(fields["team"]);
  if (!ALLOWED_TEAMS.has(team)) {
    throw new Error(`${name}: unknown team '${team}'`);
  }

  return {
    docId: String(fields["doc_id"]),
    title: String(fields["title"]),
    team,
    date: String(fields["date"]),
    version: String(fields["version"]),
    status: String(fields["status"]),
    sourceFile: name,
    body: text.slice(match[0].length),
  };
}

interface Block {
  level: number;
  title: string;
  rawLine: string;
  lines: string[];
}

/**
 * Split a document body into sections at headings up to `splitLevel`.
 *
 * With splitLevel 2, each `##` chapter is one section and its `###` subsections stay inside it.
 * With splitLevel 3, each `###` subsection becomes its own section, and its `##` parent is kept
 * in `sectionPath` (for example "1. Welcome > 1.1 A Message to New Colleagues").
 * Sections with no body text (a heading followed directly by its children) are skipped.
 */
export function splitSections(body: string, splitLevel: number): Section[] {
  if (splitLevel !== 2 && splitLevel !== 3) {
    throw new Error("splitLevel must be 2 or 3");
  }

  // Level 0 is the text before the first heading.
  const blocks: Block[] = [{ level: 0, title: "", rawLine: "", lines: [] }];
  for (const line of body.split(/\r\n|\r|\n/)) {
    const match = HEADING.exec(line);
    const marks = match?.[1];
    if (match !== null && marks !== undefined && marks.length <= splitLevel) {
      blocks.push({ level: marks.length, title: match[2] ?? "", rawLine: line, lines: [] });
    } else {
      blocks[blocks.length - 1]?.lines.push(line);
    }
  }

  const headings = new Map<number, string>();
  const sections: Section[] = [];
  for (const { level, title, rawLine, lines } of blocks) {
    if (level > 0) {
      for (const existing of [...headings.keys()]) {
        if (existing >= level) headings.delete(existing);
      }
      headings.set(level, title);
    }

    const bodyText = lines.join("\n").trim();
    if (bodyText === "") continue;

    const ancestors = [...headings.keys()]
      .sort((a, b) => a - b)
      .filter((lvl) => lvl >= 2)
      .map((lvl) => headings.get(lvl) as string);
    const sectionPath = ancestors.length > 0 ? ancestors.join(" > ") : (headings.get(1) ?? "Introduction");
    const sectionTitle = title !== "" ? title : (headings.get(1) ?? "Introduction");
    const text = [...(rawLine !== "" ? [rawLine] : []), ...lines].join("\n").trim();
    sections.push({ sectionId: slugify(sectionTitle), sectionPath, text });
  }
  return sections;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
