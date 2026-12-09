/**
 * Run the API: npm run start:api [-- --host 127.0.0.1 --port 8000]
 *
 * Reads the model settings from SKA_LLM_BASE_URL, SKA_LLM_MODEL and SKA_LLM_API_KEY.
 * Uses the API keys in data/ska.sqlite, created with `npm run create-key`.
 */

import { parseArgs } from "node:util";
import { ApiKeyStore } from "../access/index.ts";
import { AuditLog } from "../audit/index.ts";
import { loadKnowledgeBase } from "../ingest/index.ts";
import { LLMSettings, OpenAICompatibleChatModel } from "../llm/index.ts";
import { DB_PATH, DOCUMENTS_DIR } from "../paths.ts";
import { buildDefaultRetriever } from "../retrieval/index.ts";
import { createApp } from "./app.ts";

const { values } = parseArgs({
  options: {
    host: { type: "string", default: "127.0.0.1" },
    port: { type: "string", default: "8000" },
  },
});

const settings = LLMSettings.fromEnv();
const chunks = loadKnowledgeBase(DOCUMENTS_DIR, 3);
const retriever = await buildDefaultRetriever(chunks);
const app = createApp({
  keyStore: new ApiKeyStore(DB_PATH),
  chunks,
  searcher: retriever,
  llm: new OpenAICompatibleChatModel(settings),
  audit: new AuditLog(DB_PATH),
});

await app.listen({ host: values.host as string, port: Number(values.port) });
console.log(`Secure Knowledge Assistant API listening on http://${values.host}:${values.port}`);
