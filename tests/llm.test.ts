import assert from "node:assert/strict";
import { inspect } from "node:util";
import { describe, it } from "node:test";
import { LLMSettings } from "../src/llm/index.ts";

const FULL_ENV = {
  SKA_LLM_BASE_URL: "https://example.invalid/v1",
  SKA_LLM_MODEL: "test-model",
  SKA_LLM_API_KEY: "test-only-secret-value",
};

describe("LLMSettings", () => {
  it("loads from the environment", () => {
    const settings = LLMSettings.fromEnv(FULL_ENV);

    assert.equal(settings.baseUrl, "https://example.invalid/v1");
    assert.equal(settings.model, "test-model");
    assert.equal(settings.apiKey, "test-only-secret-value");
  });

  it("names missing variables but never shows values", () => {
    const partial = { SKA_LLM_API_KEY: "test-only-secret-value" };

    assert.throws(
      () => LLMSettings.fromEnv(partial),
      (error: unknown) => {
        const message = String((error as Error).message);
        return (
          message.includes("SKA_LLM_BASE_URL") &&
          message.includes("SKA_LLM_MODEL") &&
          !message.includes("SKA_LLM_API_KEY") &&
          !message.includes("test-only-secret-value")
        );
      },
    );
  });

  it("hides the API key from logs, JSON and inspection", () => {
    const settings = LLMSettings.fromEnv(FULL_ENV);

    assert.ok(!inspect(settings).includes("test-only-secret-value"));
    assert.ok(!JSON.stringify(settings).includes("test-only-secret-value"));
    assert.ok(!String(JSON.stringify({ settings })).includes("test-only-secret-value"));
  });
});
