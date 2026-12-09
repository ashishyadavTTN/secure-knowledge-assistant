import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DenseIndex } from "../src/retrieval/dense.ts";
import { reciprocalRankFusion } from "../src/retrieval/fusion.ts";
import { LexicalIndex } from "../src/retrieval/lexical.ts";
import { Retriever } from "../src/retrieval/service.ts";
import { indexedText, keywordMatchQuery } from "../src/retrieval/text.ts";
import { FakeEmbedder, makeChunk, RecordingReranker } from "./fakes.ts";

const ALL: ReadonlySet<string> = new Set(["all"]);
const HR_AND_ALL: ReadonlySet<string> = new Set(["hr", "all"]);
const FINANCE_AND_ALL: ReadonlySet<string> = new Set(["finance", "all"]);

const CORPUS = [
  makeChunk("hr-salary:001", "hr", "Band C pays 90,000 to 130,000 USD.", "Band Structure"),
  makeChunk("all-leave:001", "all", "Annual leave is 24 days per year.", "Annual Leave"),
  makeChunk("finance-meal:001", "finance", "Meal allowance is 60 USD per day.", "Meal"),
  makeChunk("all-hours:001", "all", "Office hours are 9:30 to 18:00.", "Office Hours"),
];

describe("reciprocalRankFusion", () => {
  it("prefers items ranked high in both lists", () => {
    const fused = reciprocalRankFusion([
      ["x", "y"],
      ["z", "x"],
    ]);

    assert.equal(fused[0], "x");
    assert.deepEqual(new Set(fused), new Set(["x", "y", "z"]));
  });
});

describe("keywordMatchQuery", () => {
  it("strips syntax characters and stopwords", () => {
    assert.equal(
      keywordMatchQuery('What\'s the Band C salary?! "AND" (x)'),
      '"s" OR "band" OR "c" OR "salary" OR "x"',
    );
    assert.equal(keywordMatchQuery("   ?!  "), null);
  });
});

describe("LexicalIndex", () => {
  it("filters by team before ranking", () => {
    const index = new LexicalIndex(CORPUS);

    assert.deepEqual(index.search("band c salary", ALL, 10), []);
    assert.deepEqual(index.search("band c salary", HR_AND_ALL, 10), ["hr-salary:001"]);
  });

  it("survives punctuation in the query", () => {
    const index = new LexicalIndex(CORPUS);

    assert.deepEqual(index.search('Band C salary?! "quoted" (AND) OR NOT', HR_AND_ALL, 5), ["hr-salary:001"]);
  });
});

describe("DenseIndex", () => {
  it("filters by team before ranking", async () => {
    const index = await DenseIndex.create(CORPUS, new FakeEmbedder());

    const ids = await index.search("meal allowance", FINANCE_AND_ALL, 10);

    assert.deepEqual(new Set(ids), new Set(["finance-meal:001", "all-leave:001", "all-hours:001"]));
    assert.ok(!ids.includes("hr-salary:001"));
  });
});

describe("Retriever", () => {
  it("never returns or scores restricted chunks", async () => {
    const reranker = new RecordingReranker();
    const retriever = await Retriever.create(CORPUS, new FakeEmbedder(), reranker);

    const hits = await retriever.search("Band C salary", ALL, 10);

    assert.ok(hits.length > 0);
    assert.ok(hits.every((hit) => ALL.has(hit.chunk.team)));
    assert.ok(!reranker.seen.some((passage) => passage.includes("Band C")));
  });

  it("ranks the best match from allowed teams first", async () => {
    const retriever = await Retriever.create(CORPUS, new FakeEmbedder(), new RecordingReranker());

    const hits = await retriever.search("Band C salary", HR_AND_ALL, 3);

    assert.equal(hits[0]?.chunk.chunkId, "hr-salary:001");
  });

  it("returns nothing without allowed teams", async () => {
    const retriever = await Retriever.create(CORPUS, new FakeEmbedder(), new RecordingReranker());

    assert.deepEqual(await retriever.search("Band C salary", new Set(), 5), []);
  });

  it("returns nothing for a blank query", async () => {
    const retriever = await Retriever.create(CORPUS, new FakeEmbedder(), new RecordingReranker());

    assert.deepEqual(await retriever.search("   ", HR_AND_ALL, 5), []);
  });

  it("respects topK", async () => {
    const retriever = await Retriever.create(CORPUS, new FakeEmbedder(), new RecordingReranker());

    const hits = await retriever.search("office hours leave", HR_AND_ALL, 2);

    assert.equal(hits.length, 2);
    assert.ok((hits[0]?.score ?? 0) >= (hits[1]?.score ?? 0));
  });
});

describe("indexedText", () => {
  it("includes the title and section path", () => {
    const chunk = makeChunk("all-leave:001", "all", "Body text.", "Annual Leave");

    assert.equal(indexedText(chunk), "Doc > Annual Leave\nBody text.");
  });
});
