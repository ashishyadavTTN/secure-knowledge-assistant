/**
 * Where an MCP call's API key comes from.
 *
 * Stdio (Claude) reads SKA_API_KEY from the environment. The HTTP transport attaches the key to the
 * request after it has been accepted. A tool never takes a key or a team as an argument.
 */

import type { IncomingHttpHeaders } from "node:http";
import type { ApiKeyStore, Principal } from "../access/index.ts";

export const API_KEY_ENV = "SKA_API_KEY";

/** The part of the SDK's per-request context that carries the HTTP key. */
export interface CallContext {
  readonly authInfo?: { readonly token: string } | undefined;
}

/**
 * The raw key for this call. Over HTTP it is the key the request was accepted with. With stdio it
 * is read from the environment. An HTTP server never falls back to its own environment.
 */
export function currentApiKey(context: CallContext, useEnvKey: boolean): string | undefined {
  if (context.authInfo !== undefined) return context.authInfo.token;
  return useEnvKey ? process.env[API_KEY_ENV] : undefined;
}

/** The caller, or null when the key is missing, unknown, or revoked. */
export function currentPrincipal(keyStore: ApiKeyStore, context: CallContext, useEnvKey: boolean): Principal | null {
  return keyStore.authenticate(currentApiKey(context, useEnvKey));
}

/** Key from `X-API-Key` or `Authorization: Bearer ...`, or null when neither is usable. */
export function headerKey(headers: IncomingHttpHeaders): string | null {
  const direct = headers["x-api-key"];
  if (typeof direct === "string" && direct.trim() !== "") return direct.trim();
  const authorization = headers["authorization"];
  if (typeof authorization === "string" && authorization.toLowerCase().startsWith("bearer ")) {
    const token = authorization.slice(7).trim();
    return token === "" ? null : token;
  }
  return null;
}
