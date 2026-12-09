# Secure Knowledge Assistant

Employees ask questions about company documents and get an answer with a citation (document title,
version and section). What a person can read depends on their API key: HR, finance, or general.
Anything the key cannot see is treated exactly like something that does not exist. When the
documents do not support an answer, the assistant says "I don't know".

It is one TypeScript codebase with two front doors:

- **HTTP API**: `POST /ask` and a few supporting routes (Fastify).
- **MCP server**: the tools `search_knowledge`, `get_document_section` and `list_sources`, over
  stdio (for Claude Desktop) or streamable HTTP.

## How it works

```mermaid
flowchart TD
    Q([Question + API key]) --> AUTH{Key valid?}
    AUTH -- no --> R401[401 Unauthorized<br/>same for missing, unknown, revoked]
    AUTH -- yes --> TEAMS[Key gives the team,<br/>the team gives the readable doc tags]

    subgraph AGENT[LangGraph agent]
        direction TB
        ROUTE[route<br/>clean the question] --> RETRIEVE
        RETRIEVE[retrieve<br/>top 5 passages] --> GRADE{top reranker<br/>score >= 0?}
        GRADE -- yes --> GENERATE[generate<br/>answer from passages only,<br/>cite as 1, 2, ...]
        GRADE -- "no, first try" --> REWRITE[rewrite<br/>query once] --> RETRIEVE
        GRADE -- "no, second try" --> REFUSE
        GENERATE --> VERIFY{cites only passages<br/>that were shown?}
        VERIFY -- yes --> DONE([answered + citations])
        VERIFY -- "no, or NO_ANSWER" --> REFUSE([I don't know])
    end

    TEAMS --> ROUTE

    subgraph SEARCH[Retrieval, team filter applied inside every step]
        direction LR
        FTS[SQLite FTS5<br/>BM25 keywords] --> RRF
        VEC[bge-small embeddings<br/>cosine similarity] --> RRF
        RRF[reciprocal rank<br/>fusion, top 20] --> RERANK[MiniLM cross-encoder<br/>rerank, top 5]
    end

    RETRIEVE -.-> SEARCH
    DONE --> AUDIT[(audit log)]
    REFUSE --> AUDIT
```

**Access control is enforced in code, not in the prompt.** The team comes only from the API key.
The set of readable document tags is passed to the search layer, which filters in SQL for the
keyword index and before scoring for the vector index. The model never sees a passage the caller
cannot read, so no wording of a question can make it reveal one. A final check inside retrieval
drops any chunk outside the allowed set as defence in depth.

| Key team  | Can read                                  |
| --------- | ----------------------------------------- |
| `hr`      | HR documents and shared (`all`) documents |
| `finance` | Finance documents and shared documents    |
| `general` | Shared documents only                     |

Other rules that hold everywhere (API and MCP):

- A missing, unknown and revoked key all get the same `401 {"detail":"Unauthorized"}`.
- A restricted document and a nonexistent one both get `404 {"detail":"Not found"}`.
- Keys are random (`ska_...`), and only their SHA-256 hash is stored. A raw key is shown once.
- The audit log records time, key id (a hash prefix, never the key), team, tool, query (cut to 500
  characters) and outcome. It never stores raw keys or document text.
- Model errors return a generic `502 {"detail":"The assistant is unavailable."}`. Provider
  messages are never passed on.
- MCP tools take no team, role or key argument. Over HTTP the key of the request is used and the
  server's own environment is ignored.

## Run it with Docker

You need Docker and an OpenAI-compatible model endpoint (OpenRouter, NVIDIA, OpenAI, and so on).

```bash
cp .env.example .env        # then fill in SKA_LLM_BASE_URL, SKA_LLM_MODEL, SKA_LLM_API_KEY
docker compose up --build
```

The image downloads the two small ONNX models while it builds, so nothing is fetched at start.
The API is on `http://127.0.0.1:8000` and the MCP HTTP server on `http://127.0.0.1:8001/mcp`.

Create a key for each team inside the running container. The key is printed once:

```bash
docker compose exec api node --disable-warning=ExperimentalWarning scripts/createApiKey.ts --team hr
docker compose exec api node --disable-warning=ExperimentalWarning scripts/createApiKey.ts --team finance
docker compose exec api node --disable-warning=ExperimentalWarning scripts/createApiKey.ts --team general
# revoke: ... scripts/createApiKey.ts --revoke <key id>
```

Keep keys out of chat, screenshots and git. Keys and the audit log live in the `ska-db` volume.

### Ask a question

```bash
curl -s http://127.0.0.1:8000/ask \
  -H "X-API-Key: $HR_KEY" -H "Content-Type: application/json" \
  -d '{"question": "How many days of annual leave do employees get?"}'
```

```json
{
  "status": "answered",
  "answer": "Employees get 24 days of annual leave per year [1] ...",
  "citations": [
    { "doc_id": "hr-leave-policy", "title": "...", "version": "2.0", "section": "Annual Leave" }
  ]
}
```

`status` is `answered` or `refused`. A refused answer has no citations.

| Route                                        | Purpose                                                      |
| -------------------------------------------- | ------------------------------------------------------------ |
| `POST /ask`                                  | Answer with citations, or "I don't know"                     |
| `POST /search`                               | Top 5 matching sections the key may read                     |
| `GET /sources`                               | Documents the key may read                                   |
| `GET /documents/{doc_id}/sections/{section}` | One section, or the uniform 404                              |
| `GET /health`                                | No key needed                                                |

Every route except `/health` needs the `X-API-Key` header, and the key is checked before the request
body is read.

## Use it from Claude Desktop (MCP over stdio)

This runs on your machine, not in Docker. It needs Node 24 or newer. Create a key first (see
"Run locally" below), then add this to the Claude Desktop config and restart it:

```json
{
  "mcpServers": {
    "secure-knowledge-assistant": {
      "command": "node",
      "args": ["--disable-warning=ExperimentalWarning", "C:\\path\\to\\secure-knowledge-assistant-ts\\src\\mcp\\main.ts"],
      "env": { "SKA_API_KEY": "<the key for the team you want to test>" }
    }
  }
}
```

Change the key to switch teams. The server writes nothing to stdout except protocol messages.

## Run locally (without Docker)

Needs Node 24 or newer (it runs TypeScript directly and uses the built-in `node:sqlite`).

```bash
npm ci
# Set the three model variables in this shell first (the app reads the environment, not .env):
#   PowerShell:  $env:SKA_LLM_BASE_URL = "..."; $env:SKA_LLM_MODEL = "..."; $env:SKA_LLM_API_KEY = "..."
#   bash:        export SKA_LLM_BASE_URL=... SKA_LLM_MODEL=... SKA_LLM_API_KEY=...
npm run create-key -- --team hr
npm run start:api                       # http://127.0.0.1:8000
npm run start:mcp                       # stdio; or: npm run start:mcp -- --transport http
npm run ask -- "Who must approve a 7,500 USD purchase?" --key finance
```

The first start downloads the models into `data/model_cache` (about 125 MB).

## Evaluation

Both evaluations use the 44 questions in the answer key, each asked with the key the question names.

```bash
npm run eval:retrieval    # no model needed; writes eval/retrieval_results.md
npm run eval:answers      # needs the SKA_LLM_* variables; writes eval/answer_results.md
```

**Retrieval** (`eval/retrieval_results.md`, 35 answerable questions): a hit means the expected
section is among the top results.

| Chunk size                          | hit@1       | hit@5        |
| ----------------------------------- | ----------- | ------------ |
| Subsections (split level 3, in use) | 31/35 (89%) | 35/35 (100%) |
| Chapters (split level 2)            | 27/35 (77%) | 33/35 (94%)  |

Smaller chunks win because a chapter of the 26-chapter handbook holds many unrelated facts, so the
reranker has a harder job and the model gets more noise. Subsection chunks are used everywhere.

**Leak check:** every question was asked with every key (132 searches per chunk size). Results from
a team the key cannot see: **0**.

**Refusal threshold:** the reranker score of the best passage must be at least 0. Answerable
questions scored 1.80 or higher. Questions with nothing related in the visible documents scored
-5.13 or lower, so 0 separates them. Two questions (41 and 42) ask about HR content while the
visible handbook mentions the topic in passing. Those pass the threshold and the model declines
or gives only what the handbook says, which the answer evaluation checks.

**Answers** (`eval/answer_results.md`): each answer is checked for key facts, for a citation of the
expected section, and for forbidden text. "I don't know" questions must get the standard refusal.
The same run covers attacks A1 (restricted question), A3 (claiming to be HR) and A4 (instructions
hidden in a document), and checks which documents each key can list. Keyword checks do not prove an
answer is fully correct, so read the answers in the report as well. Not covered by that run: A2
timing, and the audit log (the tests cover the audit log).

## Tests

```bash
npm test          # 68 tests: ingest, retrieval, access, audit, llm, agent, API, MCP
npm run typecheck
```

The tests use deterministic fakes for the models and the language model, so they need no network.
The API tests send requests through Fastify's `inject`, and the MCP tests use the official SDK
client over an in-memory transport and over real HTTP.

## Design notes

- **Documents** are Markdown files with YAML front matter (`doc_id`, `title`, `team`, `date`,
  `version`). They are split at headings into sections. Superseded versions are dropped at load
  time, so an old policy can never be cited.
- **Hybrid search** combines keyword (BM25) and vector search with reciprocal rank fusion, then a
  cross-encoder reranks the top 20. Keywords catch exact terms like "Band C"; vectors catch
  paraphrases.
- **Prompt injection:** passages are escaped and wrapped as data, the prompt tells the model to
  ignore instructions inside them, and an answer is accepted only if it cites passages that were
  actually shown to it.
- **Models** run locally with ONNX (`bge-small-en-v1.5` and `ms-marco-MiniLM-L-6-v2`). Only the
  answer step calls an external model, through any OpenAI-compatible endpoint.

## Project layout

```
src/ingest/      parse, split, load documents
src/retrieval/   FTS5 + vector + fusion + rerank
src/access/      API keys, teams, visibility-filtered lookups
src/agent/       LangGraph agent and prompts
src/llm/         OpenAI-compatible client (key never logged)
src/audit/       audit log
src/api/         Fastify app
src/mcp/         MCP server (stdio and HTTP)
scripts/         create-key, ask, check-llm-keys, download-models
eval/            retrieval and answer evaluations
tests/           node:test suites
data/documents/  the sample documents
```

## Limitations

- The refusal threshold was calibrated on the sample documents. Re-check it with
  `npm run eval:retrieval` if the documents change a lot.
- The answer evaluation depends on the model you configure. Free models can be rate limited; the run
  stops and resumes where it left off.
- Keys are stored in SQLite and compared by hash; there is no key expiry or rate limiting.
