/**
 * Create or revoke API keys for the knowledge assistant.
 *
 * A new key is printed once. Only its hash is stored, so the key cannot be shown again. Save it
 * when it appears, and keep it out of chat messages, screenshots, and git.
 *
 * Run from the project root:
 *   npm run create-key -- --team hr
 *   npm run create-key -- --revoke <key_id>
 */

import { parseArgs } from "node:util";
import { ApiKeyStore, keyIdFor, TEAM_VISIBILITY } from "../src/access/index.ts";
import { DB_PATH } from "../src/paths.ts";

function main(): number {
  const teams = Object.keys(TEAM_VISIBILITY).sort();
  const { values } = parseArgs({
    options: {
      db: { type: "string", default: DB_PATH },
      team: { type: "string" },
      revoke: { type: "string" },
    },
  });
  if ((values.team === undefined) === (values.revoke === undefined)) {
    console.error("Give exactly one of --team <team> or --revoke <key_id>.");
    return 2;
  }
  if (values.team !== undefined && !teams.includes(values.team)) {
    console.error(`--team must be one of: ${teams.join(", ")}`);
    return 2;
  }

  const store = new ApiKeyStore(values.db as string);
  try {
    if (values.team !== undefined) {
      const rawKey = store.createKey(values.team);
      console.log(`Created a ${values.team} key. It will not be shown again. Key ID: ${keyIdFor(rawKey)}`);
      console.log(rawKey);
      return 0;
    }
    const keyId = values.revoke as string;
    if (store.revoke(keyId)) {
      console.log(`Revoked key ${keyId}.`);
      return 0;
    }
    console.error(`No active key with ID ${keyId}.`);
    return 1;
  } finally {
    store.close();
  }
}

process.exitCode = main();
