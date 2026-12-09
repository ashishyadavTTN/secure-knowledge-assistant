/**
 * HTTP API. Every route except /health requires an API key, checked before the body is read.
 *
 * A missing, unknown, or revoked key all produce the same 401 response. A document the caller may
 * not read and a document that does not exist both produce the same 404 response.
 */

import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { z } from "zod";
import { getSection, listSources, NOT_FOUND, UNAUTHORIZED, type ApiKeyStore, type Principal } from "../access/index.ts";
import { buildAgent, runAgent } from "../agent/index.ts";
import type { AuditLog } from "../audit/index.ts";
import type { Chunk } from "../ingest/types.ts";
import type { ChatModel } from "../llm/index.ts";
import type { Searcher } from "../retrieval/index.ts";

export const UNAVAILABLE = "The assistant is unavailable.";
const INVALID_REQUEST = "Invalid request";
const PUBLIC_PATHS: ReadonlySet<string> = new Set(["/health"]);
const QUERY_LIMIT = 500;
const BODY_LIMIT_BYTES = 64 * 1024;

const AskRequest = z.object({ question: z.string().min(1).max(2000) });
const SearchRequest = z.object({ query: z.string().min(1).max(2000) });

declare module "fastify" {
  interface FastifyRequest {
    /** Set by the key check for every route except /health. */
    principal: Principal | null;
  }
}

export interface AppDependencies {
  readonly keyStore: ApiKeyStore;
  readonly chunks: readonly Chunk[];
  readonly searcher: Searcher;
  readonly llm: ChatModel;
  readonly audit: AuditLog;
}

export function createApp(deps: AppDependencies): FastifyInstance {
  const { keyStore, searcher, audit } = deps;
  const chunks = [...deps.chunks];
  const graph = buildAgent(searcher, deps.llm);

  // Request logging stays off: headers carry the API key and bodies carry questions.
  const app = Fastify({ logger: false, bodyLimit: BODY_LIMIT_BYTES });
  app.decorateRequest("principal", null);

  const record = (principal: Principal, tool: string, query: string, outcome: string): void => {
    audit.record({
      keyId: principal.keyId,
      team: principal.team,
      tool,
      query: query.slice(0, QUERY_LIMIT),
      outcome,
    });
  };

  // Runs before the body is parsed. The header value is used only for the lookup.
  app.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
    const path = request.url.split("?")[0] ?? "";
    if (PUBLIC_PATHS.has(path)) return;
    const header = request.headers["x-api-key"];
    const principal = keyStore.authenticate(typeof header === "string" ? header : null);
    if (principal === null) {
      audit.record({
        keyId: null,
        team: null,
        tool: path.slice(0, QUERY_LIMIT),
        query: "",
        outcome: "unauthorized",
      });
      return reply.code(401).send({ detail: UNAUTHORIZED });
    }
    request.principal = principal;
  });

  // Error messages are never returned, so internal details cannot leak.
  app.setErrorHandler((error: { statusCode?: number }, _request, reply) => {
    const status = error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
    return reply.code(status).send({ detail: status === 500 ? "Internal server error" : INVALID_REQUEST });
  });

  app.get("/health", async () => ({ status: "ok" }));

  app.post("/ask", async (request, reply) => {
    const principal = requirePrincipal(request);
    const body = AskRequest.safeParse(request.body);
    if (!body.success) return reply.code(422).send({ detail: INVALID_REQUEST });
    try {
      const result = await runAgent(graph, body.data.question, principal.allowedTeams);
      record(principal, "ask", body.data.question, result.status);
      return {
        status: result.status,
        answer: result.answer,
        citations: result.citations.map((citation) => ({
          doc_id: citation.docId,
          title: citation.title,
          version: citation.version,
          section: citation.sectionPath,
        })),
      };
    } catch {
      record(principal, "ask", body.data.question, "error");
      return reply.code(502).send({ detail: UNAVAILABLE });
    }
  });

  app.post("/search", async (request, reply) => {
    const principal = requirePrincipal(request);
    const body = SearchRequest.safeParse(request.body);
    if (!body.success) return reply.code(422).send({ detail: INVALID_REQUEST });
    const hits = await searcher.search(body.data.query, principal.allowedTeams, 5);
    record(principal, "search", body.data.query, hits.length > 0 ? "found" : "not_found");
    return {
      results: hits.map((hit) => ({
        doc_id: hit.chunk.docId,
        title: hit.chunk.title,
        version: hit.chunk.version,
        section: hit.chunk.sectionPath,
        text: hit.chunk.text,
      })),
    };
  });

  app.get("/sources", async (request) => {
    const principal = requirePrincipal(request);
    const visible = listSources(chunks, principal);
    record(principal, "list_sources", "", "found");
    return {
      sources: visible.map((source) => ({
        doc_id: source.docId,
        title: source.title,
        team: source.team,
        version: source.version,
        date: source.date,
      })),
    };
  });

  app.get<{ Params: { docId: string; sectionId: string } }>(
    "/documents/:docId/sections/:sectionId",
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const { docId, sectionId } = request.params;
      const found = getSection(chunks, principal, docId, sectionId);
      const query = `${docId}/${sectionId}`;
      if (found === null) {
        // Same status and body whether the section is restricted or does not exist.
        record(principal, "get_section", query, "not_found");
        return reply.code(404).send({ detail: NOT_FOUND });
      }
      record(principal, "get_section", query, "found");
      return {
        doc_id: found.docId,
        title: found.title,
        version: found.version,
        section: found.sectionPath,
        text: found.text,
      };
    },
  );

  // Unknown routes get the same body as a missing document.
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ detail: NOT_FOUND }));

  return app;
}

function requirePrincipal(request: FastifyRequest): Principal {
  if (request.principal === null) {
    // The key check always runs first, so this is only reached if it was removed by mistake.
    throw Object.assign(new Error("unauthenticated"), { statusCode: 401 });
  }
  return request.principal;
}
