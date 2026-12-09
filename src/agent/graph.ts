/**
 * LangGraph agent: route, retrieve, grade, rewrite once, answer with citations, verify, refuse.
 *
 * Access control is not part of the prompt. The team set is passed to the searcher directly, so the
 * model only ever sees passages the caller is allowed to read.
 */

import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { ChatModel } from "../llm/client.ts";
import type { SearchHit, Searcher } from "../retrieval/service.ts";
import { ANSWER_SYSTEM, buildAnswerPrompt, REWRITE_SYSTEM } from "./prompts.ts";

export const REFUSAL_MESSAGE =
  "I don't know. The documents available to you do not contain an answer to this question.";
export const NO_ANSWER = "NO_ANSWER";
export const TOP_K = 5;
// Calibrated on the sample documents (see the eval notes): answerable questions score well above
// zero, and unanswerable or restricted questions score well below it. 0.0 sits in the gap.
export const RELEVANCE_THRESHOLD = 0.0;
const CITATION = /\[(\d+)\]/g;

export interface Citation {
  readonly chunkId: string;
  readonly docId: string;
  readonly title: string;
  readonly version: string;
  readonly sectionPath: string;
}

export interface AgentResult {
  readonly status: "answered" | "refused";
  readonly answer: string;
  readonly citations: readonly Citation[];
}

const AgentState = Annotation.Root({
  question: Annotation<string>(),
  allowedTeams: Annotation<ReadonlySet<string>>(),
  query: Annotation<string>(),
  rewritten: Annotation<boolean>(),
  hits: Annotation<SearchHit[]>(),
  answer: Annotation<string>(),
  cited: Annotation<SearchHit[]>(),
  status: Annotation<string>(),
});
type State = typeof AgentState.State;

/** Compile the agent graph. The returned object is a LangGraph compiled graph. */
export function buildAgent(searcher: Searcher, llm: ChatModel, relevanceThreshold = RELEVANCE_THRESHOLD) {
  const route = (state: State) => ({ query: state.question.trim() });

  const routeNext = (state: State): "retrieve" | "refuse" => (state.query !== "" ? "retrieve" : "refuse");

  const retrieve = async (state: State) => ({
    hits: await searcher.search(state.query, state.allowedTeams, TOP_K),
  });

  const gradeNext = (state: State): "generate" | "rewrite" | "refuse" => {
    const top = state.hits[0];
    if (top !== undefined && top.score >= relevanceThreshold) return "generate";
    if (!state.rewritten) return "rewrite";
    return "refuse";
  };

  const rewrite = async (state: State) => {
    const rewritten = (await llm.complete(REWRITE_SYSTEM, state.question)).trim().slice(0, 200);
    return { query: rewritten !== "" ? rewritten : state.question, rewritten: true };
  };

  // The node is called "generate" because LangGraph does not allow a node to share a state field's name.
  const generate = async (state: State) => ({
    answer: await llm.complete(ANSWER_SYSTEM, buildAnswerPrompt(state.question, state.hits)),
  });

  /** Accept the answer only if it cites passages that were actually shown to the model. */
  const verify = (state: State) => {
    const text = state.answer;
    const shown = state.hits;
    if (text === "" || text.includes(NO_ANSWER)) return { status: "refused", cited: [] as SearchHit[] };
    const numbers = [...text.matchAll(CITATION)].map((match) => Number.parseInt(match[1] ?? "0", 10));
    if (numbers.length === 0 || numbers.some((n) => n < 1 || n > shown.length)) {
      return { status: "refused", cited: [] as SearchHit[] };
    }
    const cited = [...new Set(numbers)].map((n) => shown[n - 1] as SearchHit);
    return { status: "answered", cited };
  };

  const verifyNext = (state: State): "done" | "refuse" => (state.status === "answered" ? "done" : "refuse");

  const refuse = () => ({ status: "refused", answer: REFUSAL_MESSAGE, cited: [] as SearchHit[] });

  return new StateGraph(AgentState)
    .addNode("route", route)
    .addNode("retrieve", retrieve)
    .addNode("rewrite", rewrite)
    .addNode("generate", generate)
    .addNode("verify", verify)
    .addNode("refuse", refuse)
    .addEdge(START, "route")
    .addConditionalEdges("route", routeNext, { retrieve: "retrieve", refuse: "refuse" })
    .addConditionalEdges("retrieve", gradeNext, { generate: "generate", rewrite: "rewrite", refuse: "refuse" })
    .addEdge("rewrite", "retrieve")
    .addEdge("generate", "verify")
    .addConditionalEdges("verify", verifyNext, { done: END, refuse: "refuse" })
    .addEdge("refuse", END)
    .compile();
}

export type AgentGraph = ReturnType<typeof buildAgent>;

export async function runAgent(
  graph: AgentGraph,
  question: string,
  allowedTeams: ReadonlySet<string>,
): Promise<AgentResult> {
  const state = await graph.invoke({
    question,
    allowedTeams,
    query: "",
    rewritten: false,
    hits: [],
    answer: "",
    cited: [],
    status: "",
  });
  const citations = state.cited.map((hit) => ({
    chunkId: hit.chunk.chunkId,
    docId: hit.chunk.docId,
    title: hit.chunk.title,
    version: hit.chunk.version,
    sectionPath: hit.chunk.sectionPath,
  }));
  return {
    status: state.status === "answered" ? "answered" : "refused",
    answer: state.answer,
    citations,
  };
}
