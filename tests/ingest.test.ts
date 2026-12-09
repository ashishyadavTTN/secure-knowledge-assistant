import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { loadKnowledgeBase } from "../src/ingest/index.ts";
import { parseDocument, splitSections } from "../src/ingest/parser.ts";
import { DOCUMENTS_DIR } from "../src/paths.ts";

function makeFront(docId: string, team = "hr", version = "1.0", status = "current"): string {
  return [
    "---",
    "title: Test Document",
    `doc_id: ${docId}`,
    `team: ${team}`,
    "date: 2026-01-01",
    `version: ${version}`,
    `status: ${status}`,
    "---",
    "",
    "",
  ].join("\n");
}

function tempFolder(): string {
  return mkdtempSync(join(tmpdir(), "ska-ingest-"));
}

function writeDoc(folder: string, name: string, front: string, body: string): string {
  const path = join(folder, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, front + body, "utf-8");
  return path;
}

const BODY =
  "# Title\n\n## 1. Alpha\n\nIntro.\n\n### 1.1 Beta\n\nBeta text.\n\n## 2. Gamma\n\nGamma text.\n";

describe("parseDocument", () => {
  it("reads front matter and keeps versions and dates as text", () => {
    const path = writeDoc(tempFolder(), "a.md", makeFront("hr-x", "hr", "2.0"), "# X\n\n## One\n\nText.\n");

    const doc = parseDocument(path);

    assert.equal(doc.docId, "hr-x");
    assert.equal(doc.team, "hr");
    assert.equal(doc.date, "2026-01-01");
    assert.equal(doc.version, "2.0");
  });

  it("rejects an unknown team", () => {
    const path = writeDoc(tempFolder(), "a.md", makeFront("x", "general"), "## One\n\nText.\n");

    assert.throws(() => parseDocument(path), /unknown team/);
  });

  it("requires front matter", () => {
    const path = writeDoc(tempFolder(), "a.md", "", "# No front matter here\n");

    assert.throws(() => parseDocument(path), /missing YAML front matter/);
  });
});

describe("splitSections", () => {
  it("level 2 keeps subsections inside their chapter", () => {
    const sections = splitSections(BODY, 2);

    assert.deepEqual(
      sections.map((s) => s.sectionPath),
      ["1. Alpha", "2. Gamma"],
    );
    assert.match(sections[0]?.text ?? "", /Beta text\./);
  });

  it("level 3 keeps the parent chapter in the section path", () => {
    const sections = splitSections(BODY, 3);

    assert.deepEqual(
      sections.map((s) => s.sectionPath),
      ["1. Alpha", "1. Alpha > 1.1 Beta", "2. Gamma"],
    );
    assert.equal(sections[1]?.sectionId, "1-1-beta");
  });
});

describe("loadKnowledgeBase", () => {
  it("does not load a superseded version", () => {
    const folder = tempFolder();
    writeDoc(
      folder,
      "leave_v1.md",
      makeFront("hr-leave", "hr", "1.0", "superseded"),
      "## Annual Leave\n\n20 days.\n",
    );
    writeDoc(folder, "leave_v2.md", makeFront("hr-leave", "hr", "2.0"), "## Annual Leave\n\n24 days.\n");

    const chunks = loadKnowledgeBase(folder);

    assert.deepEqual(new Set(chunks.map((c) => c.version)), new Set(["2.0"]));
    assert.match(chunks[0]?.text ?? "", /24 days\./);
  });

  it("only loads top-level markdown files", () => {
    const folder = tempFolder();
    writeDoc(folder, "a.md", makeFront("hr-a"), "## One\n\nText.\n");
    writeDoc(join(folder, "nested"), "b.md", makeFront("hr-b"), "## Two\n\nText.\n");
    writeFileSync(join(folder, "notes.txt"), "not a document", "utf-8");

    const chunks = loadKnowledgeBase(folder);

    assert.deepEqual(new Set(chunks.map((c) => c.docId)), new Set(["hr-a"]));
  });

  it("raises on an empty folder", () => {
    assert.throws(() => loadKnowledgeBase(tempFolder()), /no \.md files/);
  });

  it("loads only current documents from the sample dataset", () => {
    const chunks = loadKnowledgeBase(DOCUMENTS_DIR, 2);

    assert.equal(new Set(chunks.map((c) => c.docId)).size, 11);
    const leave = chunks.filter((c) => c.docId === "hr-leave-policy");
    assert.ok(leave.length > 0);
    assert.deepEqual(new Set(leave.map((c) => c.version)), new Set(["2.0"]));
    assert.deepEqual(new Set(chunks.map((c) => c.team)), new Set(["hr", "finance", "all"]));
    assert.ok(chunks.every((c) => c.text.trim() !== ""));
    assert.equal(new Set(chunks.map((c) => c.chunkId)).size, chunks.length);
  });
});
