/**
 * Run the MCP server: npm run start:mcp [-- --transport http --host 127.0.0.1 --port 8001]
 *
 * Stdio is the default, which is what Claude uses. The API key is read from SKA_API_KEY.
 * HTTP mode is for calling the tools directly, with an X-API-Key or Bearer header.
 *
 * Nothing is written to stdout in stdio mode, because stdout is the MCP channel.
 */

import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ApiKeyStore } from "../access/index.ts";
import { AuditLog } from "../audit/index.ts";
import { loadKnowledgeBase } from "../ingest/index.ts";
import { DB_PATH, DOCUMENTS_DIR } from "../paths.ts";
import { buildDefaultRetriever } from "../retrieval/index.ts";
import { buildMcpServer, createMcpHttpServer } from "./server.ts";

const { values } = parseArgs({
  options: {
    transport: { type: "string", default: "stdio" },
    host: { type: "string", default: "127.0.0.1" },
    port: { type: "string", default: "8001" },
  },
});
if (values.transport !== "stdio" && values.transport !== "http") {
  console.error("--transport must be stdio or http");
  process.exit(2);
}

const chunks = loadKnowledgeBase(DOCUMENTS_DIR, 3);
const deps = {
  keyStore: new ApiKeyStore(DB_PATH),
  chunks,
  searcher: await buildDefaultRetriever(chunks),
  audit: new AuditLog(DB_PATH),
};

if (values.transport === "stdio") {
  await buildMcpServer(deps, { useEnvKey: true }).connect(new StdioServerTransport());
} else {
  const port = Number(values.port);
  createMcpHttpServer(deps).listen(port, values.host as string, () => {
    console.error(`MCP server on http://${values.host}:${port}/mcp`);
  });
}
