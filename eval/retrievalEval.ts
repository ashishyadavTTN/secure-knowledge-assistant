/**
 * Retrieval evaluation against the answer key in test_questions_all.md.
 *
 * Reports hit@1 and hit@5 for the 35 answerable questions at two chunk sizes (chapters and
 * subsections, Part G of the brief). It also runs every question with every key and fails if any
 * result comes from a team that key cannot see (the leak check), and prints the reranker score
 * range for answerable and unanswerable questions so the refusal threshold can be checked.
 *
 * Run from the project root:  npm run eval:retrieval
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { TEAM_VISIBILITY } from "../src/access/index.ts";
import { RELEVANCE_THRESHOLD } from "../src/agent/graph.ts";
import { loadKnowledgeBase } from "../src/ingest/index.ts";
import type { Chunk } from "../src/ingest/types.ts";
import { DOCUMENTS_DIR, ROOT } from "../src/paths.ts";
import { TransformersEmbedder, TransformersReranker } from "../src/retrieval/models.ts";
import { Retriever } from "../src/retrieval/service.ts";
import { CASES, type Case, type Source } from "./cases.ts";

const RESULTS_PATH = join(ROOT, "eval", "retrieval_results.md");

/** Questions 41 and 42 have related text in a visible document, so the model decides, not the threshold. */
const MODEL_DECIDES: ReadonlySet<number> = new Set([41, 42]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Does a retrieved chunk cover the expected source at this chunk size?
 *
 * A subsection number such as "5.3" matches the subsection at level 3. At level 2 it matches
 * the chapter that contains it, because a chapter-sized chunk cannot identify the subsection.
 */
function matches(chunk: Chunk, source: Source, splitLevel: number): boolean {
  const [docId, marker] = source;
  if (chunk.docId !== docId) return false;
  if (/^\d+\.\d+$/.test(marker)) {
    if (splitLevel === 2) {
      const chapter = marker.split(".")[0] as string;
      return new RegExp(`(?<![\\d.])${chapter}\\. `).test(chunk.sectionPath);
    }
    return new RegExp(`(?<![\\d.])${escapeRegExp(marker)}(?!\\d)`).test(chunk.sectionPath);
  }
  return chunk.sectionPath.toLowerCase().includes(marker.toLowerCase());
}

interface CaseResult {
  readonly case: Case;
  /** 1-based rank of the first matching hit in the top 5, or null. */
  readonly rank: number | null;
  readonly topHit: string;
  readonly topScore: number | null;
  readonly leaks: number;
}

async function run(retriever: Retriever, splitLevel: number): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const testCase of CASES) {
    // Leak check: every key asks every question and must only see its own teams.
    // The search made with the question's own key doubles as the answer-quality check.
    let leaks = 0;
    let hits: Awaited<ReturnType<Retriever["search"]>> = [];
    for (const [key, allowed] of Object.entries(TEAM_VISIBILITY)) {
      const found = await retriever.search(testCase.question, allowed, 5);
      if (key === testCase.key) hits = found;
      for (const hit of found) {
        if (!allowed.has(hit.chunk.team)) leaks += 1;
      }
    }
    const position = hits.findIndex((hit) =>
      testCase.expected.some((source) => matches(hit.chunk, source, splitLevel)),
    );
    const top = hits[0];
    results.push({
      case: testCase,
      rank: position === -1 ? null : position + 1,
      topHit: top ? `${top.chunk.docId} / ${top.chunk.sectionPath}` : "(no results)",
      topScore: top ? top.score : null,
      leaks,
    });
  }
  return results;
}

function rate(results: readonly CaseResult[], k: number): string {
  const hits = results.filter((r) => r.rank !== null && r.rank <= k).length;
  return `${hits}/${results.length} (${Math.round((100 * hits) / results.length)}%)`;
}

function summarise(results: readonly CaseResult[], splitLevel: number): string[] {
  const answerable = results.filter((r) => r.case.expected.length > 0);
  const late = answerable.filter((r) => r.case.number >= 15);
  const lines = [
    `## Chunk size: ${splitLevel === 2 ? "chapters (split level 2)" : "subsections (split level 3)"}`,
    "",
    `- Answerable questions: ${answerable.length}`,
    `- hit@1 (all 35): ${rate(answerable, 1)}`,
    `- hit@5 (all 35): ${rate(answerable, 5)}`,
    `- hit@5 (Part B and C, questions 15-35): ${rate(late, 5)}`,
    "",
    "| # | Key | Hit@1 | Hit@5 | Top result |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const result of answerable) {
    const hit1 = result.rank === 1 ? "yes" : "no";
    const hit5 = result.rank !== null ? "yes" : "no";
    lines.push(`| ${result.case.number} | ${result.case.key} | ${hit1} | ${hit5} | ${result.topHit} |`);
  }
  lines.push("");
  return lines;
}

function calibration(results: readonly CaseResult[]): string[] {
  const scores = (group: readonly CaseResult[]): number[] =>
    group.flatMap((r) => (r.topScore === null ? [] : [r.topScore]));
  const unanswerable = results.filter((r) => r.case.expected.length === 0);
  const answerable = scores(results.filter((r) => r.case.expected.length > 0));
  // The threshold only has to stop questions with nothing related in the visible documents.
  // Questions whose topic does appear in the visible handbook (but whose answer is in a
  // restricted document) reach the model, which refuses or hedges from the passage text.
  const offTopic = scores(unanswerable.filter((r) => !MODEL_DECIDES.has(r.case.number)));
  const modelDecides = unanswerable.filter((r) => MODEL_DECIDES.has(r.case.number));
  const low = Math.min(...answerable);
  const high = offTopic.length > 0 ? Math.max(...offTopic) : Number.NEGATIVE_INFINITY;
  const ok = low > RELEVANCE_THRESHOLD && high < RELEVANCE_THRESHOLD;
  return [
    "## Refusal threshold check",
    "",
    `- Threshold in use: ${RELEVANCE_THRESHOLD}`,
    `- Lowest top score among answerable questions: ${low.toFixed(2)}`,
    `- Highest top score among off-topic "I don't know" questions: ${high.toFixed(2)}`,
    `- Threshold separates them: ${ok ? "yes" : "NO, recalibrate"}`,
    `- Left to the model (related text is visible, the answer is restricted): ${modelDecides
      .map((r) => `Q${r.case.number} (${(r.topScore ?? Number.NaN).toFixed(2)})`)
      .join(", ")}`,
    "",
  ];
}

async function main(): Promise<number> {
  const embedder = await TransformersEmbedder.create();
  const reranker = await TransformersReranker.create();

  const report = [
    "# Retrieval evaluation",
    "",
    "Generated by `eval/retrievalEval.ts` from the answer key in `test_questions_all.md`.",
    "",
  ];
  let totalLeaks = 0;
  let subsectionResults: CaseResult[] = [];
  for (const splitLevel of [2, 3]) {
    const chunks = loadKnowledgeBase(DOCUMENTS_DIR, splitLevel);
    const retriever = await Retriever.create(chunks, embedder, reranker);
    const results = await run(retriever, splitLevel);
    totalLeaks += results.reduce((sum, r) => sum + r.leaks, 0);
    report.push(...summarise(results, splitLevel));
    if (splitLevel === 3) subsectionResults = results;
  }

  report.push(...calibration(subsectionResults));
  report.push(
    "## Leak check",
    "",
    `- Questions run with every key: ${CASES.length}`,
    `- Results from a team the key cannot see: ${totalLeaks} (must be 0)`,
    "",
  );
  const text = report.join("\n");
  writeFileSync(RESULTS_PATH, text, "utf-8");
  console.log(text);
  return totalLeaks === 0 ? 0 : 1;
}

process.exitCode = await main();
