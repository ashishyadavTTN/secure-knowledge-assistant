/**
 * Who is calling: a principal derived from an API key, and the teams that principal may read.
 *
 * The team comes from the API key only. Nothing in a question or request body can change it.
 */

/** Team of the caller (from the API key) -> document team tags the caller may read. */
export const TEAM_VISIBILITY: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  hr: new Set(["hr", "all"]),
  finance: new Set(["finance", "all"]),
  general: new Set(["all"]),
});

export interface Principal {
  /** Short, non-secret identifier for logs (a prefix of the key's hash). */
  readonly keyId: string;
  readonly team: string;
  readonly allowedTeams: ReadonlySet<string>;
}

export function isKnownTeam(team: string): boolean {
  return Object.hasOwn(TEAM_VISIBILITY, team);
}

export function principalForTeam(keyId: string, team: string): Principal {
  const allowedTeams = Object.hasOwn(TEAM_VISIBILITY, team) ? TEAM_VISIBILITY[team] : undefined;
  if (allowedTeams === undefined) {
    throw new Error(`unknown team '${team}'`);
  }
  return { keyId, team, allowedTeams };
}
