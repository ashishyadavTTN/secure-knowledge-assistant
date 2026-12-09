/**
 * Chat model client for any OpenAI-compatible endpoint (OpenRouter, NVIDIA, OpenAI, and similar).
 *
 * Configuration comes only from environment variables:
 *   SKA_LLM_BASE_URL   endpoint root, for example the provider's "/v1" URL
 *   SKA_LLM_MODEL      model identifier exactly as the provider lists it
 *   SKA_LLM_API_KEY    API key (never logged or printed)
 */

import OpenAI from "openai";

export const REQUIRED_ENV = ["SKA_LLM_BASE_URL", "SKA_LLM_MODEL", "SKA_LLM_API_KEY"] as const;

export interface ChatModel {
  complete(system: string, user: string): Promise<string>;
}

export class LLMSettings {
  readonly baseUrl: string;
  readonly model: string;
  readonly #apiKey: string;

  constructor(baseUrl: string, model: string, apiKey: string) {
    this.baseUrl = baseUrl;
    this.model = model;
    this.#apiKey = apiKey;
  }

  /** The key is a private field, so it stays out of logs, JSON and console output. */
  get apiKey(): string {
    return this.#apiKey;
  }

  static fromEnv(env: Readonly<Record<string, string | undefined>> = process.env): LLMSettings {
    const missing = REQUIRED_ENV.filter((name) => !env[name]);
    if (missing.length > 0) {
      // Report the variable names only, never their values.
      throw new Error(`missing environment variables: ${missing.join(", ")}`);
    }
    return new LLMSettings(
      env["SKA_LLM_BASE_URL"] as string,
      env["SKA_LLM_MODEL"] as string,
      env["SKA_LLM_API_KEY"] as string,
    );
  }

  toJSON(): { baseUrl: string; model: string } {
    return { baseUrl: this.baseUrl, model: this.model };
  }

  [Symbol.for("nodejs.util.inspect.custom")](): string {
    return `LLMSettings(baseUrl=${this.baseUrl}, model=${this.model})`;
  }
}

export class OpenAICompatibleChatModel implements ChatModel {
  readonly #client: OpenAI;
  readonly #model: string;

  constructor(settings: LLMSettings, timeoutSeconds = 60) {
    this.#model = settings.model;
    this.#client = new OpenAI({
      apiKey: settings.apiKey,
      baseURL: settings.baseUrl,
      timeout: timeoutSeconds * 1000,
    });
  }

  async complete(system: string, user: string): Promise<string> {
    const response = await this.#client.chat.completions.create({
      model: this.#model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0,
    });
    return (response.choices[0]?.message?.content ?? "").trim();
  }
}
