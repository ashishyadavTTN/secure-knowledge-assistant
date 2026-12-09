/** Locations shared by the API and the command-line scripts. */

import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The project root, found from this file so it works from any working directory. */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DOCUMENTS_DIR = join(ROOT, "data", "documents");
/** The key and audit database. SKA_DB_PATH moves it, for example onto a Docker volume. */
export const DB_PATH = process.env["SKA_DB_PATH"] ?? join(ROOT, "data", "ska.sqlite");
