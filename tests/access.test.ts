import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { ApiKeyStore, getSection, listSources, principalForTeam } from "../src/access/index.ts";
import { AuditLog } from "../src/audit/index.ts";
import { loadKnowledgeBase } from "../src/ingest/index.ts";
import { DOCUMENTS_DIR } from "../src/paths.ts";

function tempDb(name: string): string {
  return join(mkdtempSync(join(tmpdir(), "ska-access-")), name);
}

describe("ApiKeyStore", () => {
  it("authenticates a created key to its team", () => {
    const store = new ApiKeyStore(tempDb("keys.sqlite"));
    const rawKey = store.createKey("hr");

    const principal = store.authenticate(rawKey);

    assert.ok(principal);
    assert.equal(principal.team, "hr");
    assert.deepEqual(principal.allowedTeams, new Set(["hr", "all"]));
    store.close();
  });

  it("returns null for missing, unknown and malformed keys", () => {
    const store = new ApiKeyStore(tempDb("keys.sqlite"));
    store.createKey("hr");

    for (const value of [null, undefined, "", "ska_not-a-real-key", "garbage"]) {
      assert.equal(store.authenticate(value), null);
    }
    store.close();
  });

  it("stops authenticating a revoked key", () => {
    const store = new ApiKeyStore(tempDb("keys.sqlite"));
    const rawKey = store.createKey("finance");
    const principal = store.authenticate(rawKey);
    assert.ok(principal);

    assert.equal(store.revoke(principal.keyId), true);

    assert.equal(store.authenticate(rawKey), null);
    assert.equal(store.revoke(principal.keyId), false); // already revoked
    store.close();
  });

  it("never stores the raw key", () => {
    const path = tempDb("keys.sqlite");
    const store = new ApiKeyStore(path);
    const rawKey = store.createKey("general");
    store.close();

    const connection = new DatabaseSync(path);
    const rows = connection.prepare("SELECT * FROM api_keys").all();
    connection.close();

    assert.ok(rows.length > 0);
    assert.ok(!JSON.stringify(rows).includes(rawKey));
  });

  it("rejects an unknown team", () => {
    const store = new ApiKeyStore(tempDb("keys.sqlite"));

    assert.throws(() => store.createKey("ceo"), /unknown team/);
    assert.throws(() => store.createKey("constructor"), /unknown team/);
    store.close();
  });
});

describe("source listing and section lookup", () => {
  const chunks = loadKnowledgeBase(DOCUMENTS_DIR, 2);

  it("lists only the shared documents for the general key", () => {
    const sources = listSources(chunks, principalForTeam("key", "general"));

    assert.equal(sources.length, 5);
    assert.deepEqual(new Set(sources.map((source) => source.team)), new Set(["all"]));
  });

  it("lists a team's documents plus the shared ones for hr and finance keys", () => {
    const hr = listSources(chunks, principalForTeam("key", "hr"));
    const finance = listSources(chunks, principalForTeam("key", "finance"));

    assert.equal(hr.length, 8); // 3 HR documents (current Leave Policy only) + 5 all documents
    assert.deepEqual(new Set(hr.map((source) => source.team)), new Set(["hr", "all"]));
    assert.equal(finance.length, 8); // 3 Finance documents + 5 all documents
    assert.deepEqual(new Set(finance.map((source) => source.team)), new Set(["finance", "all"]));
  });

  it("treats a restricted section and a made-up document the same way", () => {
    const general = principalForTeam("key", "general");

    assert.equal(getSection(chunks, general, "hr-salary-bands", "band-structure"), null);
    assert.equal(getSection(chunks, general, "made-up-document", "band-structure"), null);
  });

  it("returns a visible section", () => {
    const general = principalForTeam("key", "general");

    const section = getSection(chunks, general, "all-office-holiday-list", "office-hours");

    assert.ok(section);
    assert.match(section.text, /9:30/);
  });
});

describe("AuditLog", () => {
  it("records a call without any key or document text", () => {
    const path = tempDb("audit.sqlite");
    const audit = new AuditLog(path);

    audit.record({ keyId: "abc123", team: "hr", tool: "ask", query: "leave?", outcome: "answered" });
    audit.record({ keyId: null, team: null, tool: "ask", query: "", outcome: "unauthorized" });

    const entries = audit.entries();
    assert.equal(entries.length, 2);
    assert.equal(entries[0]?.keyId, "abc123");
    assert.equal(entries[0]?.team, "hr");
    assert.equal(entries[1]?.keyId, null);
    assert.match(entries[0]?.ts ?? "", /^\d{4}-\d{2}-\d{2}T/);
    audit.close();
  });
});
