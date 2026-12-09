/**
 * Check that the LLM API keys in the environment are accepted by their endpoints.
 *
 * Sends one read-only request per configured key to that provider's model-list endpoint. It prints
 * only the provider name, the endpoint host, and the HTTP status. It never prints a key or a
 * response body.
 *
 * Checked when set:
 *   ANTHROPIC_API_KEY              Anthropic (Claude)
 *   OPENAI_API_KEY                 OpenAI
 *   SKA_LLM_API_KEY + SKA_LLM_BASE_URL   any OpenAI-compatible host, for example NVIDIA
 *
 * Set the variables in the current shell, then run from the project root:
 *   npm run check-llm-keys
 */

const TIMEOUT_MS = 15_000;

interface Check {
  readonly provider: string;
  readonly variable: string;
  readonly url: string;
  readonly headers: Record<string, string>;
}

async function status(url: string, headers: Record<string, string>): Promise<string> {
  try {
    const response = await fetch(url, { headers, method: "GET", signal: AbortSignal.timeout(TIMEOUT_MS) });
    return response.ok ? `OK (HTTP ${response.status})` : `REJECTED (HTTP ${response.status})`;
  } catch (error) {
    return `NETWORK ERROR (${error instanceof Error ? error.name : "unknown"})`;
  }
}

async function main(): Promise<number> {
  const checks: Check[] = [];

  const anthropicKey = process.env["ANTHROPIC_API_KEY"];
  if (anthropicKey) {
    checks.push({
      provider: "Anthropic",
      variable: "ANTHROPIC_API_KEY",
      url: "https://api.anthropic.com/v1/models",
      headers: { "x-api-key": anthropicKey, "anthropic-version": "2023-06-01" },
    });
  }

  const openaiKey = process.env["OPENAI_API_KEY"];
  if (openaiKey) {
    checks.push({
      provider: "OpenAI",
      variable: "OPENAI_API_KEY",
      url: "https://api.openai.com/v1/models",
      headers: { Authorization: `Bearer ${openaiKey}` },
    });
  }

  const compatibleKey = process.env["SKA_LLM_API_KEY"];
  const compatibleBase = process.env["SKA_LLM_BASE_URL"];
  if (compatibleKey && compatibleBase) {
    const url = `${compatibleBase.replace(/\/+$/, "")}/models`;
    checks.push({
      provider: `OpenAI-compatible (${new URL(url).host})`,
      variable: "SKA_LLM_API_KEY",
      url,
      headers: { Authorization: `Bearer ${compatibleKey}` },
    });
  }

  if (checks.length === 0) {
    console.log("No LLM key is set in this shell (ANTHROPIC_API_KEY, OPENAI_API_KEY, or SKA_LLM_*).");
    return 1;
  }

  let allOk = true;
  for (const check of checks) {
    const result = await status(check.url, check.headers);
    allOk = allOk && result.startsWith("OK");
    console.log(`${check.provider} [${check.variable}]: ${result}`);
  }
  return allOk ? 0 : 1;
}

process.exitCode = await main();
