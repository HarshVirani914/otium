// A whole copy of the database in one file of its own, when the user asks for one and before an
// update. Owns the copy and where it goes, and deletes only old ones made for an update; it restores none.

import { chmodSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { settingsDb } from "../settings/store.ts";
import { errorMessage } from "../util/error.ts";
import { Refusal } from "./refusal.ts";

/** Writes the copy, readable by the user alone; refuses, leaving no half of one, when it cannot. */
export function backUp(dataDir: string, at: string, name = "otium"): { file: string; bytes: number } {
  const folder = join(dataDir, "backup");
  const file = join(folder, `${name}-${at.replaceAll(":", "-")}.db`);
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

const BEFORE_UPDATE = "before-update";
const KEPT = 3;

/** The copy an update makes first, as the new version may change the database when it starts. Keeps the last three; throws when there can be none. */
export function backUpBeforeUpdate(dataDir: string, at: string): void {
  if (!existsSync(settingsDb(dataDir))) return;
  const { file } = backUp(dataDir, at, BEFORE_UPDATE);
  const folder = join(file, "..");
  const old = readdirSync(folder).filter((f) => f.startsWith(`${BEFORE_UPDATE}-`) && f.endsWith(".db")).sort().slice(0, -KEPT);
  for (const f of old) rmSync(join(folder, f));
}
