// The backup the user asks for: a whole copy of the database in one file of its own. Owns the copy
// and where it goes; it neither restores one nor deletes old ones.

import { chmodSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { settingsDb } from "../settings/store.ts";
import { errorMessage } from "../util/error.ts";
import { Refusal } from "./refusal.ts";

/** Writes the copy, readable by the user alone; refuses, leaving no half of one, when it cannot. */
export function backUp(dataDir: string, at: string): { file: string; bytes: number } {
  const folder = join(dataDir, "backup");
  const file = join(folder, `otium-${at.replaceAll(":", "-")}.db`);
  let db: DatabaseSync | undefined;
  try {
    mkdirSync(folder, { recursive: true });
    // A copy of the file alone would miss what is still in the write-ahead log.
    db = new DatabaseSync(settingsDb(dataDir), { readOnly: true });
    db.prepare("VACUUM INTO ?").run(file);
    chmodSync(file, 0o600);
    return { file, bytes: statSync(file).size };
  } catch (error) {
    if (existsSync(file)) rmSync(file);
    throw new Refusal(`No backup was made: ${errorMessage(error)}`);
  } finally {
    db?.close();
  }
}
