import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ApiKeyStore, NOT_FOUND, UNAUTHORIZED } from "../src/access/index.ts";
import { AuditLog } from "../src/audit/index.ts";
import { loadKnowledgeBase } from "../src/ingest/index.ts";
import type { Chunk } from "../src/ingest/types.ts";
import { API_KEY_ENV, buildMcpServer, createMcpHttpServer, type McpDependencies } from "../src/mcp/index.ts";
import { DOCUMENTS_DIR } from "../src/paths.ts";
import { Retriever } from "../src/retrieval/index.ts";
import { FakeEmbedder, makeChunk, OverlapReranker } from "./fakes.ts";

const CHUNKS = loadKnowledgeBase(DOCUMENTS_DIR, 2);
const SALARY = makeChunk("hr-salary:001", "hr", "Band C pays 90,000 to 130,000 USD.", "Band Structure");
const MEAL = makeChunk("finance-meal:001", "finance", "Meal allowance is 60 USD per day.", "Meal");
const TOOLS = ["get_document_section", "list_sources", "search_knowledge"];
const ARGUMENTS: Record<string, Record<string, string>> = {
  search_knowledge: { query: "salary bands" },
  get_document_section: { doc_id: "hr-salary-bands", section_id: "band-structure" },
  list_sources: {},
};

interface Setup {
  readonly deps: McpDependencies;
  readonly keys: Record<"hr" | "finance" | "general", string>;
  readonly database: string;
}

const savedKey = process.env[API_KEY_ENV];
const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  if (savedKey === undefined) delete process.env[API_KEY_ENV];
  else process.env[API_KEY_ENV] = savedKey;
});

async function setup(chunks: readonly Chunk[] = CHUNKS): Promise<Setup> {
  const directory = mkdtempSync(join(tmpdir(), "ska-mcp-"));
  const database = join(directory, "ska.sqlite");
  const keyStore = new ApiKeyStore(database);
  const audit = new AuditLog(database);
  const searcher = await Retriever.create(chunks, new FakeEmbedder(), new OverlapReranker());
  cleanups.push(() => {
    keyStore.close();
    audit.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const keys = { hr: keyStore.createKey("hr"), finance: keyStore.createKey("finance"), general: keyStore.createKey("general") };
  return { deps: { keyStore, chunks, searcher, audit }, keys, database };
}

/** A client wired to a stdio-style server (key from the environment) through memory. */
async function connect(deps: McpDependencies): Promise<Client> {
  const server = buildMcpServer(deps, { useEnvKey: true });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  cleanups.unshift(() => client.close());
  return client;
}

async function call(client: Client, name: string, args: Record<string, string> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text: string }[];
  return { isError: result["isError"] === true, text: content[0]?.text ?? "" };
}

test("tools have no team or key argument", async () => {
  const { deps } = await setup();
  const client = await connect(deps);

  const { tools } = await client.listTools();

  assert.deepEqual(tools.map((tool) => tool.name).sort(), TOOLS);
  for (const tool of tools) {
    const properties = Object.keys(tool.inputSchema.properties ?? {});
    for (const forbidden of ["team", "key", "api_key"]) assert.ok(!properties.includes(forbidden));
  }
});

test("missing, invalid and revoked keys fail the same way", async () => {
  const { deps, keys } = await setup();
  const client = await connect(deps);
  const principal = deps.keyStore.authenticate(keys.hr);
  assert.ok(principal);
  deps.keyStore.revoke(principal.keyId);

  const outcomes = [];
  for (const raw of [undefined, "ska_not-a-real-key", keys.hr]) {
    if (raw === undefined) delete process.env[API_KEY_ENV];
    else process.env[API_KEY_ENV] = raw;
    outcomes.push(await call(client, "list_sources"));
  }

  assert.ok(outcomes.every((outcome) => outcome.isError));
  assert.deepEqual(new Set(outcomes.map((outcome) => outcome.text)), new Set([UNAUTHORIZED]));
  assert.ok(deps.audit.entries().every((entry) => entry.outcome === "unauthorized"));
  assert.ok(deps.audit.entries().every((entry) => entry.keyId === null));
});

test("each tool rejects a missing key", async () => {
  const { deps } = await setup();
  const client = await connect(deps);
  delete process.env[API_KEY_ENV];

  const messages = [];
  for (const name of TOOLS) messages.push(await call(client, name, ARGUMENTS[name]));

  assert.ok(messages.every((message) => message.isError && message.text === UNAUTHORIZED));
  const joined = messages.map((message) => message.text).join(" ");
  assert.ok(!joined.includes("90,000"));
  assert.ok(!joined.includes("Salary"));
});

test("a general key lists only shared documents", async () => {
  const { deps, keys } = await setup();
  const client = await connect(deps);
  process.env[API_KEY_ENV] = keys.general;

  const { text } = await call(client, "list_sources");

  const payload = JSON.parse(text) as { sources: { team: string }[] };
  assert.equal(payload.sources.length, 5);
  assert.ok(payload.sources.every((source) => source.team === "all"));
  assert.ok(!text.includes("Salary"));
  assert.ok(!text.includes("hr-"));
});

test("restricted and missing sections are the same error", async () => {
  const { deps, keys } = await setup();
  const client = await connect(deps);
  process.env[API_KEY_ENV] = keys.general;

  const restricted = await call(client, "get_document_section", { doc_id: "hr-salary-bands", section_id: "band-structure" });
  const missing = await call(client, "get_document_section", { doc_id: "no-such-document", section_id: "band-structure" });

  assert.equal(restricted.isError, true);
  assert.deepEqual(restricted, missing);
  assert.equal(restricted.text, NOT_FOUND);
});

test("an hr key can read its section and the audit log keeps no content", async () => {
  const { deps, keys } = await setup();
  const client = await connect(deps);
  process.env[API_KEY_ENV] = keys.hr;

  const { text } = await call(client, "get_document_section", { doc_id: "hr-salary-bands", section_id: "band-structure" });

  assert.ok((JSON.parse(text) as { text: string }).text.includes("90,000 to 130,000"));
  const stored = deps.audit.entries().map((entry) => entry.query).join(" ");
  assert.ok(!stored.includes("90,000"));
});

test("a finance search does not reveal HR content", async () => {
  const { deps, keys } = await setup([SALARY, MEAL]);
  const client = await connect(deps);
  process.env[API_KEY_ENV] = keys.finance;

  const { text } = await call(client, "search_knowledge", { query: "salary bands" });

  assert.ok(!text.includes("90,000"));
  assert.ok(!text.includes("hr-salary"));
  assert.ok(!text.includes("Band Structure"));
});

test("the raw key is not stored", async () => {
  const { deps, keys, database } = await setup();
  const client = await connect(deps);
  process.env[API_KEY_ENV] = keys.general;
  await call(client, "list_sources");

  const connection = new DatabaseSync(database);
  const stored =
    JSON.stringify(connection.prepare("SELECT * FROM api_keys").all()) +
    JSON.stringify(connection.prepare("SELECT * FROM audit_log").all());
  connection.close();

  assert.ok(!stored.includes(keys.general));
});

async function listen(deps: McpDependencies): Promise<string> {
  const server = createMcpHttpServer(deps);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.unshift(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
}

test("the HTTP transport returns the same 401", async () => {
  const { deps, keys } = await setup();
  const principal = deps.keyStore.authenticate(keys.finance);
  assert.ok(principal);
  deps.keyStore.revoke(principal.keyId);
  const url = await listen(deps);

  const responses = [
    await fetch(url, { method: "POST" }),
    await fetch(url, { method: "POST", headers: { authorization: "Bearer ska_not-a-real-key" } }),
    await fetch(url, { method: "POST", headers: { "x-api-key": keys.finance } }),
  ];
  const bodies = await Promise.all(responses.map((response) => response.text()));

  assert.deepEqual(responses.map((response) => response.status), [401, 401, 401]);
  assert.deepEqual(bodies, Array(3).fill(JSON.stringify({ detail: UNAUTHORIZED })));
  assert.ok(bodies.every((body) => !body.includes(keys.finance)));
});

test("the HTTP transport uses the request key and ignores the server's environment key", async () => {
  const { deps, keys } = await setup();
  const url = await listen(deps);
  process.env[API_KEY_ENV] = keys.hr; // must have no effect over HTTP

  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { "x-api-key": keys.general } } }),
  );
  cleanups.unshift(() => client.close());
  const { text } = await call(client, "list_sources");

  const payload = JSON.parse(text) as { sources: { team: string }[] };
  assert.equal(payload.sources.length, 5);
  assert.ok(payload.sources.every((source) => source.team === "all"));
});
