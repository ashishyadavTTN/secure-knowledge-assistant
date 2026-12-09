/**
 * Ask one question through the full agent and print the result.
 *
 * Uses the LLM settings from the environment (SKA_LLM_BASE_URL, SKA_LLM_MODEL, SKA_LLM_API_KEY).
 * Prints the status, answer, and citations. It never prints the key.
 *
 * Run from the project root, for example:
 *   npm run ask -- "How many days of annual leave do employees get?" --key hr
 */

import { parseArgs } from "node:util";
import OpenAI from "openai";
import { TEAM_VISIBILITY } from "../src/access/index.ts";
import { buildAgent, runAgent } from "../src/agent/index.ts";
import { loadKnowledgeBase } from "../src/ingest/index.ts";
import { LLMSettings, OpenAICompatibleChatModel } from "../src/llm/index.ts";
import { DOCUMENTS_DIR } from "../src/paths.ts";
import { buildDefaultRetriever } from "../src/retrieval/index.ts";

async function main(): Promise<number> {
  const teams = Object.keys(TEAM_VISIBILITY).sort();
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { key: { type: "string", default: "general" } },
  });
  const question = positionals[0];
  if (question === undefined) {
    console.error('Usage: npm run ask -- "<question>" [--key hr|finance|general]');
    return 2;
  }
  const allowedTeams = Object.hasOwn(TEAM_VISIBILITY, values.key as string)
    ? TEAM_VISIBILITY[values.key as string]
    : undefined;
  if (allowedTeams === undefined) {
    console.error(`--key must be one of: ${teams.join(", ")}`);
    return 2;
  }

  let settings: LLMSettings;
  try {
    settings = LLMSettings.fromEnv();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "invalid LLM settings");
    return 1;
  }

  const chunks = loadKnowledgeBase(DOCUMENTS_DIR, 3);
  const graph = buildAgent(await buildDefaultRetriever(chunks), new OpenAICompatibleChatModel(settings));

  try {
    const result = await runAgent(graph, question, allowedTeams);
    console.log(`status: ${result.status}`);
    console.log(result.answer);
    for (const citation of result.citations) {
      console.log(`  - ${citation.title} / ${citation.sectionPath} (v${citation.version})`);
    }
    return 0;
  } catch (error) {
    if (error instanceof OpenAI.APIError) {
      // Print the error type and status only. The message can echo request details.
      console.error(`LLM request failed: ${error.name} (HTTP ${error.status})`);
      return 1;
    }
    throw error;
  }
}

process.exitCode = await main();
