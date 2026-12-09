/**
 * Response text shared by the HTTP API and the MCP server.
 *
 * The same words are used for every failure of a kind, so a caller cannot tell a missing key from a
 * revoked one, or a restricted document from one that does not exist.
 */

export const UNAUTHORIZED = "Unauthorized";
export const NOT_FOUND = "Not found";
